"""Train, validate, calibrate and export in one command:  python -m pipeline.run --out web/model"""
import argparse
import json
import time
from pathlib import Path

import numpy as np
from sklearn.metrics import roc_auc_score

from .calibrate import (apply_calibrator, calibration_gaps, choose_calibrator, cross_fit, fit_calibrator,
                        reliability)
from .data import REAL, load_listings, make_synthetic
from .evaluate import (BOARD, RESCUER_CAP, SLOTS, brier, by_group, neglect_test, rescuer_bootstrap,
                       weekly_rounds, weighted_auc, what_matters, where_it_fails)
from .export import write_model
from .features import (CHOICES, FEATURES, REASONS, TRAITS, build_matrix, freeze, neglect, normalise,
                       one_listing, typical_advert, typical_traits)
from .model import grouped_folds, out_of_fold, train


def study(listings, draws=1000):
    """Everything the notebook reports. Every score comes from a model that never saw the rescuer."""
    X = build_matrix(normalise(listings))
    speed = listings.frame["AdoptionSpeed"].to_numpy()
    y = (speed == 4).astype(int)
    rescuers = listings.frame["RescuerID"].astype(str).to_numpy()
    margin, fold_of, rounds, boosters = out_of_fold(X, y, rescuers)
    folds = np.unique(fold_of)

    report, chance = {}, {}
    for name, m in margin.items():
        if name == "base_rate":
            kind, by_kind, p = "none", None, 1 / (1 + np.exp(-m))
        else:
            kind, by_kind = choose_calibrator(m, y, fold_of)
            p = cross_fit(m, y, fold_of, kind)
        chance[name] = p
        by_fold = [float(roc_auc_score(y[fold_of == k], m[fold_of == k])) for k in folds]
        # Each fold has its own model, so raw margins are never pooled across folds to get an AUC.
        report[name] = {"auc": float(np.mean(by_fold)), "auc_by_fold": by_fold,
                        "auc_pooled_after_calibration": float(roc_auc_score(y, p)), "brier": brier(p, y),
                        "calibrator": kind, "brier_by_calibrator": by_kind, **calibration_gaps(p, y)}
    for name in ("logistic", "trees", "trees_frozen"):
        p = chance[name]
        report[name]["auc_interval"] = rescuer_bootstrap(rescuers, lambda w: weighted_auc(p, y, w), draws)
        report[name]["brier_interval"] = rescuer_bootstrap(
            rescuers, lambda w: float((w * (p - y) ** 2).sum() / w.sum()), draws)

    weeks, _ = weekly_rounds({
        "oldest first": X[:, FEATURES.index("age_months")], "logistic regression": chance["logistic"],
        "trees without adverts": chance["trees_traits_only"], "trees, advert frozen": chance["trees_frozen"],
        "trees, advert included": chance["trees"]}, y, rescuers)
    stripped = freeze(neglect(X), typical_advert(X))
    assert np.array_equal(stripped, freeze(X, typical_advert(X))), "the frozen score must ignore the advert"
    results = {
        "source": listings.source, "rows": len(y), "rescuers": int(len(np.unique(rescuers))),
        "long_stay": int(y.sum()), "base_rate": float(y.mean()), "rounds_by_fold": rounds, "models": report,
        "reliability": {k: reliability(chance[k], y) for k in ("trees", "trees_frozen")},
        "week": {"board": BOARD, "slots": SLOTS, "rescuer_cap": RESCUER_CAP, "hits": weeks},
        "neglect": {"plain score": neglect_test(chance["trees"], chance["trees_neglected"], rescuers),
                    "frozen score": neglect_test(chance["trees_frozen"], chance["trees_frozen"], rescuers)},
        "groups": by_group(chance["trees_frozen"], y, X, rescuers),
        "mistakes": where_it_fails(chance["trees_frozen"], y, X),
        "what_matters": what_matters(boosters, grouped_folds(rescuers), X, y),
        "mean_score_by_speed": [float(chance["trees_frozen"][speed == s].mean()) for s in range(5)],
    }
    # The calibrators that ship are fitted on all out-of-fold margins, the final trees on all rows.
    calibrators = {"actual": fit_calibrator(margin["trees"], y, report["trees"]["calibrator"]),
                   "frozen": fit_calibrator(margin["trees_frozen"], y, report["trees_frozen"]["calibrator"])}
    return results, train(X, y, int(np.median(rounds))), calibrators, X


TRICKY = [      # Made-up listings that would expose a difference between Python and JavaScript.
    {"name": " No Name yet", "description": ""},
    {"name": "Kopi ☕", "description": "Sangat manja!!! Call 012-3456789\u00a0now 🐶🐶"},
    {"name": "小黑", "description": "很乖\u3000会握手！ 三个月大\r\n已打针"},
    {"name": "", "description": "x " * 5000, "age": 999, "photos": 99, "fee": 99999, "quantity": 0, "videos": 50},
]


def parity_cases(booster, calibrators, advert, n=36):
    """Made-up listings with Python's answers. The browser has to give the same ones."""
    pets = normalise(make_synthetic(n, seed=11)).to_dict("records")
    for pet, change in zip(pets, TRICKY):
        pet.update(change)
    X = np.asarray([one_listing(pet) for pet in pets], dtype=np.float32)
    actual, frozen = (booster.predict(m, raw_score=True) for m in (X, freeze(X, advert)))
    return [{"listing": {k: (v.item() if hasattr(v, "item") else v) for k, v in pet.items()},
             "features": [float(v) for v in row], "margin": [float(a), float(f)],
             "chance": [float(apply_calibrator(calibrators["actual"], a)), float(apply_calibrator(calibrators["frozen"], f))]}
            for pet, row, a, f in zip(pets, X, actual, frozen)]


def save(results, booster, calibrators, X, folder):
    """Files the website reads. Scores are kept only when they come from the real table."""
    size, _ = write_model(booster, X, folder)
    advert = typical_advert(X)
    real = results["source"] == REAL
    card = {"model_id": size["model_id"], "trained_on": results["source"], "rows": results["rows"],
            "rescuers": results["rescuers"], "base_rate": results["base_rate"], "features": FEATURES,
            "traits": len(TRAITS), "typical_advert": dict(zip(CHOICES, map(float, advert))),
            "reasons": REASONS, "typical_traits": typical_traits(X), "calibrators": calibrators, "size": size,
            "metrics": results if real else None,
            "note": "Out-of-fold results from GroupKFold on RescuerID." if real else
                    "Not trained on the real listings, so no result is reported."}
    Path(folder, "model_card.json").write_text(json.dumps(card, indent=1))
    Path(folder, "parity.json").write_text(json.dumps(parity_cases(booster, calibrators, advert), ensure_ascii=False))
    return card


def summary(results):
    lines = [f"{'':>18}  AUC    Brier   largest decile gap"]
    for name, r in results["models"].items():
        lines.append(f"{name:>18}  {r['auc']:.3f}  {r['brier']:.4f}  {r['largest_decile_gap']:.3f}")
    lines.append(f"long stays in {SLOTS} slots: " + ", ".join(f"{k} {v['hits']:.1f}" for k, v in results["week"]["hits"].items()))
    if results["source"] != REAL:
        lines.append("NOT THE REAL LISTINGS: these numbers test the code and say nothing about real animals.")
    return "\n".join(lines)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", default="web/model")
    parser.add_argument("--data", default=None, help="folder that holds the Adoption Prediction CSV files")
    args = parser.parse_args()
    start = time.time()
    results, booster, calibrators, X = study(load_listings([args.data] if args.data else None))
    card = save(results, booster, calibrators, X, args.out)
    print(summary(results))
    print(f"model {card['model_id']}: {card['size']['trees']} trees, {card['size']['onnx_bytes']:,} bytes, "
          f"{time.time() - start:.0f} s")


if __name__ == "__main__":
    main()
