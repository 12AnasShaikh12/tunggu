"""Turn a listing into numbers. web/js/features.js repeats this file line for line.

Two kinds of input, kept apart on purpose:

* TRAITS describe the animal. Changing one means lying about a fact.
* CHOICES describe the advert: photos, video, text, fee, name. A rescuer can make these
  worse in a minute. If they moved match money, a bad advert would earn more of it.

So money is ranked with CHOICES held at one typical advert (see `freeze`).
RescuerID is never a feature, and neither is anything counted per rescuer.
"""
import re

import numpy as np
import pandas as pd

TRAITS = [
    "is_cat", "age_months", "is_female", "is_mixed_group", "breed_mixed", "breed_short_hair",
    "breed_medium_hair", "breed_long_hair", "breed_named", "has_second_breed", "size", "fur",
    "color_count", "black", "brown", "golden", "yellow", "cream", "gray", "white",
    "vaccinated", "dewormed", "sterilized", "health", "quantity",
    "in_selangor", "in_kuala_lumpur", "in_penang", "in_johor", "in_perak",
]
CHOICES = ["fee_rm", "photos", "videos", "words", "characters", "exclamations", "digits",
           "non_ascii_share", "has_name"]
FEATURES = TRAITS + CHOICES
CHOICE_AT = [FEATURES.index(name) for name in CHOICES]

COLORS = {1: "black", 2: "brown", 3: "golden", 4: "yellow", 5: "cream", 6: "gray", 7: "white"}
GENDERS = {1: "male", 2: "female", 3: "mixed"}
ANSWERS = {1: "yes", 2: "no", 3: "unsure"}
ANSWER_VALUE = {"no": 0, "unsure": 1, "yes": 2}
BREED_GROUPS = ["mixed", "short_hair", "medium_hair", "long_hair", "named"]
STATES = {"selangor": "in_selangor", "kuala lumpur": "in_kuala_lumpur", "pulau pinang": "in_penang",
          "johor": "in_johor", "perak": "in_perak"}

# Spelled out so Python and JavaScript split words in the same places.
WORD = re.compile("[^ \t\n\r\f\v\u00a0\u3000]+")


def breed_group(name):
    name = name.lower()
    if not name or "mixed" in name:
        return "mixed"
    for prefix, group in (("domestic short", "short_hair"), ("domestic medium", "medium_hair"),
                          ("domestic long", "long_hair")):
        if name.startswith(prefix):
            return group
    return "named"


def whole(column):
    """Whole numbers, with blanks read as 0. In this table 0 already means "not given"."""
    return pd.to_numeric(column, errors="coerce").fillna(0).astype(int)


def normalise(data):
    """Kaggle's codes to plain words: the same record the web form produces."""
    raw = data.frame
    text = raw["Description"].astype(object).where(raw["Description"].notna(), "")
    name = raw["Name"].astype(object).where(raw["Name"].notna(), "")
    colors = [[COLORS[c] for c in dict.fromkeys(row) if c in COLORS]
              for row in raw[["Color1", "Color2", "Color3"]].apply(whole).to_numpy().tolist()]
    return pd.DataFrame({
        "species": np.where(raw["Type"] == 2, "cat", "dog"),
        "name": name, "age": whole(raw["Age"]),
        "breed": [breed_group(data.breeds.get(b, "")) for b in whole(raw["Breed1"])],
        "second_breed": ((whole(raw["Breed2"]) > 0) & (whole(raw["Breed2"]) != whole(raw["Breed1"]))).to_numpy(),
        "gender": raw["Gender"].map(GENDERS).fillna("male"), "colors": colors,
        "size": whole(raw["MaturitySize"]), "fur": whole(raw["FurLength"]),
        "vaccinated": raw["Vaccinated"].map(ANSWERS).fillna("unsure"), "dewormed": raw["Dewormed"].map(ANSWERS).fillna("unsure"),
        "sterilized": raw["Sterilized"].map(ANSWERS).fillna("unsure"),
        "health": whole(raw["Health"]), "quantity": whole(raw["Quantity"]),
        "state": [data.states.get(s, "").lower() for s in whole(raw["State"])],
        "fee": whole(raw["Fee"]), "photos": whole(raw["PhotoAmt"]),
        "videos": whole(raw["VideoAmt"]), "description": text,
    })


def text_counts(text):
    """Counts by code point, so an emoji or a Chinese character is one, in both languages."""
    length = len(text)
    return [min(len(WORD.findall(text)), 1000), min(length, 8000),
            min(text.count("!") + text.count("！"), 50),
            min(sum(c in "0123456789" for c in text), 200),
            sum(ord(c) > 127 for c in text) / max(length, 1)]


def one_listing(pet):
    """One normalised record to one row of FEATURES."""
    has = set(pet["colors"])
    name = pet["name"].strip().lower()
    traits = [
        pet["species"] == "cat", min(max(pet["age"], 0), 255),
        pet["gender"] == "female", pet["gender"] == "mixed",
        *(pet["breed"] == group for group in BREED_GROUPS), pet["second_breed"],
        pet["size"], pet["fur"], len(has), *(c in has for c in COLORS.values()),
        ANSWER_VALUE[pet["vaccinated"]], ANSWER_VALUE[pet["dewormed"]], ANSWER_VALUE[pet["sterilized"]],
        pet["health"], min(max(pet["quantity"], 1), 20),
        *(pet["state"] == state for state in STATES),
    ]
    choices = [min(max(pet["fee"], 0), 1000), min(max(pet["photos"], 0), 30), min(max(pet["videos"], 0), 8),
               *text_counts(pet["description"]), bool(name) and not name.startswith("no name")]
    return [float(v) for v in traits + choices]


def build_matrix(normalised):
    rows = [one_listing(pet) for pet in normalised.to_dict("records")]
    matrix = np.asarray(rows, dtype=np.float32)
    assert matrix.shape[1] == len(FEATURES) and np.isfinite(matrix).all()
    return matrix


def typical_advert(X):
    """The median advert. No labels are used, so nothing about the outcome can leak in here."""
    middle = np.median(X[:, CHOICE_AT], axis=0)
    middle[:-2] = np.round(middle[:-2])     # counts stay whole; the last two are a share and a flag
    return middle.astype(np.float32)


def freeze(X, advert):
    """Every animal as if it had the same typical advert. This is what ranks the match queue."""
    held = X.copy()
    held[:, CHOICE_AT] = advert
    return held


def neglect(X):
    """The worst advert a rescuer could post on purpose: no photo, video, text or name."""
    spoiled = X.copy()
    spoiled[:, CHOICE_AT[1:]] = 0       # the fee is left alone
    return spoiled


# Traits that only make sense together are swapped together when a score is explained.
REASONS = {
    "age": ["age_months"],
    "breed": ["breed_mixed", "breed_short_hair", "breed_medium_hair", "breed_long_hair",
              "breed_named", "has_second_breed"],
    "sex": ["is_female", "is_mixed_group"],
    "size": ["size"], "fur": ["fur"],
    "color": ["color_count", *COLORS.values()],
    "vet_care": ["vaccinated", "dewormed", "sterilized"],
    "health": ["health"], "group": ["quantity"],
    "place": list(STATES.values()),
}


def typical_traits(X):
    """The most common value of each trait group, per species.

    A score is explained by swapping one group at a time for these values. That shows what
    the model leans on. It is not a cause, and the app says so.
    """
    table = {}
    for species, is_cat in (("dog", 0), ("cat", 1)):
        rows = X[X[:, 0] == is_cat]
        table[species] = {}
        for reason, names in REASONS.items():
            block = rows[:, [FEATURES.index(n) for n in names]]
            if reason == "age":
                table[species][reason] = [float(np.median(block))]
            else:
                values, counts = np.unique(block, axis=0, return_counts=True)
                table[species][reason] = [float(v) for v in values[counts.argmax()]]
    return table
