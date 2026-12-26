"""Checks on the training code: the split, the frozen advert, calibration, export, and what may be published."""
import json
import re
import subprocess
import sys
from pathlib import Path

import numpy as np
import pytest
from sklearn.metrics import roc_auc_score

from pipeline.calibrate import apply_calibrator, cross_fit, fit_calibrator, reliability
from pipeline.data import KNOWN, REAL, SYNTHETIC, UNVERIFIED, identify, load_listings, make_synthetic
from pipeline.evaluate import pick_slots, weighted_auc
from pipeline.export import flatten, round_down, to_onnx, write_model
from pipeline.features import (CHOICES, FEATURES, TRAITS, build_matrix, freeze, neglect, normalise, one_listing,
                               text_counts, typical_advert)
from pipeline.model import grouped_folds, train
from pipeline.run import save, study

ROOT = Path(__file__).resolve().parent.parent


@pytest.fixture(scope="module")
def small():
    listings = make_synthetic(2500, seed=3)
    return listings, build_matrix(normalise(listings)), (listings.frame["AdoptionSpeed"] == 4).to_numpy().astype(int)


def test_every_rescuer_sits_in_one_fold(small):
    rescuers = small[0].frame["RescuerID"].to_numpy()
    folds = grouped_folds(rescuers)
    held = np.concatenate([h for _, h in folds])
    assert sorted(held) == list(range(len(rescuers)))
    for fit, h in folds:
        assert not set(rescuers[fit]) & set(rescuers[h])


def test_only_the_grouped_split_is_used():
    code = "\n".join(p.read_text() for p in (ROOT / "pipeline").glob("*.py"))
    imported = " ".join(re.findall(r"from sklearn\.model_selection import (.+)", code))
    assert imported == "GroupKFold"
    assert "train_test_split" not in code and "cross_val" not in code


def test_no_feature_comes_from_the_rescuer(small):
    listings, X, _ = small
    other = make_synthetic(2500, seed=3)
    other.frame["RescuerID"] = "same"
    other.frame["PetID"] = "same"
    assert np.array_equal(build_matrix(normalise(other)), X)
    assert not any("rescuer" in name for name in FEATURES)


def test_the_money_score_cannot_see_the_advert(small):
    _, X, _ = small
    advert = typical_advert(X)
    assert np.array_equal(freeze(neglect(X), advert), freeze(X, advert))
    assert np.array_equal(freeze(X, advert)[:, :len(TRAITS)], X[:, :len(TRAITS)])
    assert FEATURES[len(TRAITS):] == CHOICES


def test_text_is_counted_by_character_not_by_byte():
    assert text_counts("") == [0, 0, 0, 0, 0.0]
    assert text_counts("🐶🐶 ok") == [2, 5, 0, 0, 2 / 5]
    assert text_counts("很乖\u3000会握手！12") == [2, 9, 1, 2, 7 / 9]


def test_missing_values_in_the_table_are_handled():
    listings = make_synthetic(50, seed=1)
    listings.frame = listings.frame.astype(object)
    for column in ("Name", "Description", "Color2", "Breed2", "VideoAmt", "PhotoAmt", "Vaccinated", "State"):
        listings.frame.loc[listings.frame.index[:10], column] = None
    assert np.isfinite(build_matrix(normalise(listings))).all()


def test_weighted_auc_matches_scikit_learn():
    rng = np.random.default_rng(0)
    for _ in range(50):
        y, w, s = rng.integers(0, 2, 200), rng.integers(0, 4, 200).astype(float), rng.integers(0, 30, 200) / 30
        assert weighted_auc(s, y, w) == pytest.approx(roc_auc_score(y, s, sample_weight=w), abs=1e-12)


def test_slots_respect_the_limit_per_rescuer():
    score, owner = np.array([.9, .8, .7, .6, .5]), np.array([1, 1, 1, 2, 3])
    assert pick_slots(score, owner, slots=3, cap=2).tolist() == [0, 1, 3]
    assert len(pick_slots(score, owner, slots=9, cap=1)) == 3


def test_calibration_is_judged_on_other_folds():
    rng = np.random.default_rng(0)
    margin, fold = rng.normal(size=4000), np.arange(4000) % 5
    y = (rng.random(4000) < 1 / (1 + np.exp(-0.5 * margin + 1))).astype(int)
    for kind in ("platt", "isotonic"):
        p = cross_fit(margin, y, fold, kind)
        assert max(abs(r["predicted"] - r["observed"]) for r in reliability(p, y)) < 0.08
        flipped = y.copy()
        flipped[fold == 0] = 1 - flipped[fold == 0]                  # changing a fold's labels must not
        assert np.array_equal(cross_fit(margin, flipped, fold, kind)[fold == 0], p[fold == 0])    # change its own scores
        curve = apply_calibrator(fit_calibrator(margin, y, kind), np.linspace(-9, 9, 500))
        assert (np.diff(curve) >= -1e-12).all() and curve.min() >= 0.01 and curve.max() <= 0.99


def test_rounding_a_threshold_never_moves_a_value_across_it():
    rng = np.random.default_rng(0)
    for t in np.r_[rng.normal(0, 100, 3000), 1.0000000180025095e-35, 0.1, 1 / 3]:
        low = round_down(t)
        for x in np.array([t, np.nextafter(np.float32(t), np.float32(9e9)), np.nextafter(np.float32(t), np.float32(-9e9))], np.float32):
            assert (float(x) <= t) == (float(x) <= low)


def test_onnx_equals_lightgbm_even_exactly_on_the_thresholds(small, tmp_path):
    import onnxruntime
    _, X, y = small
    booster = train(X, y, 60)
    write_model(booster, X, tmp_path)
    nodes, roots, tree_of = flatten(booster)
    cuts = [[n[1] for n in nodes if n[0] == f] or [0.0] for f in range(len(FEATURES))]
    rng = np.random.default_rng(0)
    tricky = np.array([[rng.choice(c) for c in cuts] for _ in range(4000)], np.float32)
    session = onnxruntime.InferenceSession(to_onnx(nodes, roots, tree_of).SerializeToString(), providers=["CPUExecutionProvider"])
    assert np.abs(session.run(None, {"listing": tricky})[0][:, 0] - booster.predict(tricky, raw_score=True)).max() < 1e-5


def test_scores_are_published_only_for_the_real_table(small, tmp_path, capsys):
    listings = small[0]
    assert listings.source == SYNTHETIC
    results, booster, calibrators, X = study(listings, draws=20)
    card = save(results, booster, calibrators, X, tmp_path)
    assert card["metrics"] is None and "Not trained on the real listings" in card["note"]
    assert identify(listings.frame) == UNVERIFIED
    exact = make_synthetic()
    slow = exact.frame.index[exact.frame["AdoptionSpeed"] == 4]
    exact.frame.loc[slow[:len(slow) - KNOWN["long_stay"]], "AdoptionSpeed"] = 3
    assert identify(exact.frame) == REAL
    text = json.dumps(json.loads((tmp_path / "parity.json").read_text()))
    assert not any(pid in text for pid in listings.frame["PetID"].head(200)), "no listing leaves in the test cases"


def test_writeup_takes_real_results_only(small):
    sys.path.insert(0, str(ROOT / "tools"))
    from fill_writeup import fill
    text = (ROOT / "docs" / "WRITEUP.md").read_text()
    results = study(small[0], draws=20)[0]
    with pytest.raises(SystemExit):
        fill(text, {"trained_on": SYNTHETIC, "metrics": None})
    done = fill(text, {"trained_on": REAL, "metrics": results})
    assert "{{" not in done and "<!--" not in done and "95% interval 0." in done


def test_loader_finds_the_tables_wherever_they_are(tmp_path):
    made = make_synthetic(60, seed=5)
    deep = tmp_path / "competitions" / "something" / "train"
    deep.mkdir(parents=True)
    (tmp_path / "competitions" / "train_images").mkdir()
    made.frame.to_csv(deep / "train.csv", index=False)
    (tmp_path / "competitions" / "other.csv").write_text("Id,Pawpularity\na,1\n")
    (tmp_path / "competitions" / "breed_labels.csv").write_text("BreedID,Type,BreedName\n307,1,Mixed Breed\n266,2,Domestic Short Hair\n")
    (tmp_path / "competitions" / "state_labels.csv").write_text("StateID,StateName\n41326,Selangor\n")
    found = load_listings([str(tmp_path)])
    assert found.source == UNVERIFIED and len(found.frame) == 60 and found.breeds[266] == "Domestic Short Hair"
    assert load_listings([str(tmp_path / "empty")]).source == SYNTHETIC


def test_absurd_listings_do_not_break_the_features():
    pet = {"species": "cat", "name": "x" * 9999, "age": -5, "breed": "?", "second_breed": True, "gender": "?", "colors": [], "size": 0, "fur": 0,
           "vaccinated": "no", "dewormed": "no", "sterilized": "no", "health": 0, "quantity": 10**9, "state": "", "fee": -1, "photos": 10**9,
           "videos": -3, "description": "!" * 10**5}
    row = dict(zip(FEATURES, one_listing(pet)))
    assert (row["age_months"], row["quantity"], row["photos"], row["videos"], row["exclamations"], row["characters"]) == (0, 20, 30, 0, 50, 8000)


def test_the_notebook_is_built_from_this_code():
    subprocess.run([sys.executable, ROOT / "tools" / "build_notebook.py", "--check"], check=True)
