"""Find the PetFinder.my Adoption Prediction tables, or build a synthetic stand-in.

Real listings never leave Kaggle: nothing here copies, prints or exports a row.
The synthetic stand-in exists so the code can be tested anywhere. Its patterns are
made up, so a score measured on it says nothing about real animals.
"""
import os
from dataclasses import dataclass
from pathlib import Path

import numpy as np
import pandas as pd

REQUIRED = {
    "Type", "Name", "Age", "Breed1", "Breed2", "Gender", "Color1", "Color2", "Color3",
    "MaturitySize", "FurLength", "Vaccinated", "Dewormed", "Sterilized", "Health",
    "Quantity", "Fee", "State", "RescuerID", "VideoAmt", "Description", "PetID",
    "PhotoAmt", "AdoptionSpeed",
}

# What the real table must look like. A file that differs is not reported as the real one.
KNOWN = {"rows": 14_993, "rescuers": 5_595, "long_stay": 4_197}

REAL, UNVERIFIED, SYNTHETIC = "adoption_prediction", "unverified_csv", "synthetic"

# Used only if the label tables are missing from the attached data.
FALLBACK_BREEDS = {307: "Mixed Breed", 266: "Domestic Short Hair",
                   265: "Domestic Medium Hair", 264: "Domestic Long Hair"}
FALLBACK_STATES = {41326: "Selangor", 41401: "Kuala Lumpur", 41327: "Pulau Pinang",
                   41336: "Johor", 41330: "Perak"}


@dataclass
class Listings:
    frame: pd.DataFrame
    breeds: dict
    states: dict
    source: str


def _csv_files(root):
    """Every CSV under root, skipping the image and metadata folders (over 100,000 files)."""
    for folder, subdirs, files in os.walk(root, followlinks=True):
        subdirs[:] = sorted(d for d in subdirs if not d.endswith(("_images", "_metadata", "_sentiment")))
        for name in sorted(files):
            if name.lower().endswith(".csv"):
                yield Path(folder) / name


def load_listings(roots=None):
    """Look for the tables by their columns, so any Kaggle mount path works."""
    roots = roots or [os.environ.get("TUNGGU_DATA"), "/kaggle/input"]
    train, breeds, states = None, None, None
    for root in roots:
        if not root or not os.path.isdir(root):
            continue
        for path in _csv_files(root):
            columns = set(pd.read_csv(path, nrows=0).columns)
            if train is None and REQUIRED <= columns:
                train = pd.read_csv(path)
            elif breeds is None and {"BreedID", "BreedName"} <= columns:
                table = pd.read_csv(path)
                breeds = dict(zip(table["BreedID"], table["BreedName"].astype(str)))
            elif states is None and {"StateID", "StateName"} <= columns:
                table = pd.read_csv(path)
                states = dict(zip(table["StateID"], table["StateName"].astype(str)))
    if train is None:
        return make_synthetic()
    if breeds is None or states is None:
        print("Note: a label table was not found, so the IDs written in data.py are used instead.")
    return Listings(train, breeds or FALLBACK_BREEDS, states or FALLBACK_STATES, identify(train))


def identify(frame):
    """Call a table the real one only if its three headline counts match."""
    found = {"rows": len(frame), "rescuers": frame["RescuerID"].nunique(),
             "long_stay": int((frame["AdoptionSpeed"] == 4).sum())}
    for key, expected in KNOWN.items():
        print(f"{key:>10}: found {found[key]:>6,}  expected {expected:>6,}  "
              f"{'ok' if found[key] == expected else 'DIFFERENT'}")
    return REAL if found == KNOWN else UNVERIFIED


def make_synthetic(n=KNOWN["rows"], seed=7):
    """Made-up listings with the real column names. Every pattern below is invented.

    Each rescuer gets a hidden quality level that shifts all of their animals. That plants
    the kind of leak a split by row would exploit, so the tests can prove ours does not.
    """
    rng = np.random.default_rng(seed)
    n_rescuers = max(10, round(n * KNOWN["rescuers"] / KNOWN["rows"]))
    popularity = rng.pareto(1.6, n_rescuers) + 0.35
    rescuer = np.concatenate([np.arange(n_rescuers),
                              rng.choice(n_rescuers, n - n_rescuers, p=popularity / popularity.sum())])
    rng.shuffle(rescuer)
    hexes = np.array([rng.bytes(16).hex() for _ in range(n_rescuers)])
    home_state = rng.choice(list(FALLBACK_STATES), n_rescuers, p=[.55, .24, .08, .08, .05])
    care = rng.normal(0, 0.8, n_rescuers)

    cat = rng.random(n) < 0.46
    age = np.minimum(rng.gamma(0.75, 14, n).round(), 255).astype(int)
    breed = np.where(cat, rng.choice([266, 265, 264, 292], n, p=[.62, .19, .08, .11]),
                     rng.choice([307, 141, 218], n, p=[.72, .16, .12]))
    health = rng.choice([1, 2, 3], n, p=[.963, .034, .003])
    quantity = np.minimum(rng.geometric(0.72, n), 20)
    photos = np.minimum(rng.poisson(np.exp(1.05 + 0.35 * care[rescuer])), 30)
    words = np.maximum(0, rng.normal(48 + 22 * care[rescuer], 30, n)).astype(int)
    fee = np.where(rng.random(n) < 0.845, 0, rng.choice([20, 50, 100, 150, 300], n))
    size = rng.choice([1, 2, 3, 4], n, p=[.23, .68, .085, .005])
    colors = np.sort(np.where(rng.random((n, 3)) < [1, .7, .29], rng.integers(1, 8, (n, 3)), 0))[:, ::-1]

    pull = (0.028 * np.minimum(age, 60) + 0.35 * np.isin(breed, [307, 266]) + 0.5 * (health > 1)
            + 0.10 * (quantity - 1) + 0.22 * (size == 3) - 0.10 * np.minimum(photos, 6)
            - 0.004 * np.minimum(words, 120) + 0.15 * (fee > 0) - 0.55 * care[rescuer]
            + 0.18 * (colors[:, 0] == 1) + rng.logistic(0, 0.75, n))
    speed = np.searchsorted(np.quantile(pull, [.03, .24, .50, .72]), pull)

    bank = np.array("friendly playful gentle rescued healthy please adopt home indoor manja comel "
                    "sihat jinak sayang 可爱 健康 vaccinated 3 months! call".split())
    text = [" ".join(rng.choice(bank, w)) if w else None for w in words]
    frame = pd.DataFrame({
        "Type": np.where(cat, 2, 1), "Name": rng.choice(["Milo", "Kopi", "Tompok", "No Name", None], n),
        "Age": age, "Breed1": breed, "Breed2": np.where(rng.random(n) < .25, 307, 0),
        "Gender": rng.choice([1, 2, 3], n, p=[.37, .485, .145]),
        "Color1": colors[:, 0], "Color2": colors[:, 1], "Color3": colors[:, 2],
        "MaturitySize": size, "FurLength": rng.choice([1, 2, 3], n, p=[.59, .35, .06]),
        "Vaccinated": rng.choice([1, 2, 3], n, p=[.39, .48, .13]),
        "Dewormed": rng.choice([1, 2, 3], n, p=[.56, .31, .13]),
        "Sterilized": rng.choice([1, 2, 3], n, p=[.21, .67, .12]),
        "Health": health, "Quantity": quantity, "Fee": fee, "State": home_state[rescuer],
        "RescuerID": hexes[rescuer], "VideoAmt": rng.choice([0, 1, 2], n, p=[.96, .03, .01]),
        "Description": text, "PetID": [rng.bytes(5).hex()[:9] for _ in range(n)],
        "PhotoAmt": photos.astype(float), "AdoptionSpeed": speed,
    })
    return Listings(frame, dict(FALLBACK_BREEDS) | {292: "Siamese", 141: "Labrador Retriever", 218: "Shih Tzu"},
                    dict(FALLBACK_STATES), SYNTHETIC)
