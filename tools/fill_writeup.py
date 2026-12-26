"""Puts the real-data results into the writeup:  python tools/fill_writeup.py

Reads web/model/model_card.json, writes docs/WRITEUP.filled.md, and refuses to run on a model
that was not trained on the real listings.
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def values(m):
    model, week, gaming = m["models"], m["week"]["hits"], m["neglect"]
    out = {f"auc_{k}": f"{model[k]['auc']:.3f}" for k in ("age_only", "logistic", "trees")}
    out |= {f"brier_{k}": f"{model[k]['brier']:.3f}" for k in ("base_rate", "age_only", "logistic", "trees")}
    frozen = model["trees_frozen"]
    single = next(g for g in m["groups"] if g["group"] == "rescuer with one listing")
    return out | {
        "auc_frozen": f"{frozen['auc']:.3f}", "brier_frozen": f"{frozen['brier']:.3f}",
        "interval_frozen": "95% interval {:.3f} to {:.3f}".format(*frozen["auc_interval"]),
        "gap_frozen": f"{frozen['largest_decile_gap']:.3f}",
        "hits_frozen": f"{week['trees, advert frozen']['hits']:.1f}", "hits_oldest": f"{week['oldest first']['hits']:.1f}",
        "hits_random": f"{week['random']['hits']:.1f}", "places_plain": f"{gaming['plain score']['places_gained']:.1f}",
        "hits_logistic": f"{week['logistic regression']['hits']:.1f}", "hits_no_advert": f"{week['trees without adverts']['hits']:.1f}",
        "single_said": f"{single['predicted']:.0%}", "single_happened": f"{single['observed']:.0%}",
        "price": f"{week['trees, advert included']['hits'] - week['trees, advert frozen']['hits']:.1f}",
    }


def fill(text, card):
    if card["trained_on"] != "adoption_prediction" or not card["metrics"]:
        sys.exit("This model was not trained on the real listings, so there are no results to write.\n"
                 "Run the notebook on Kaggle, copy its files into web/model, then try again.")
    known = values(card["metrics"])
    text = re.sub(r"<!--.*?-->\n*", "", text, flags=re.S)              # notes to ourselves stay out of the entry
    return re.sub(r"\{\{(\w+)\}\}", lambda match: known[match.group(1)], text)


if __name__ == "__main__":
    card = json.loads((ROOT / "web/model/model_card.json").read_text())
    target = ROOT / "docs/WRITEUP.filled.md"
    target.write_text(fill((ROOT / "docs/WRITEUP.md").read_text(), card))
    known = values(card["metrics"])
    if float(known["hits_frozen"]) <= float(known["hits_oldest"]) + 0.5:
        print("WARNING: the queue does not clearly beat picking the oldest first. Say so in the writeup.")
    print(f"wrote {target.relative_to(ROOT)}. Still to do by hand: the four [add] links.")
