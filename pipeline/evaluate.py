"""Score the decision, not only the probability."""
import numpy as np
from sklearn.metrics import roc_auc_score

from .features import FEATURES, REASONS

# One week's match round. These are settings we chose, not facts about PetFinder.my.
BOARD, SLOTS, RESCUER_CAP = 200, 20, 2


def brier(p, y):
    return float(np.mean((p - y) ** 2))


def weighted_auc(score, y, weight):
    """AUC with row weights and half credit for ties. Fast enough to repeat a thousand times."""
    order = np.argsort(score, kind="stable")
    s, y, w = score[order], y[order], weight[order]
    ends = np.flatnonzero(np.r_[s[1:] != s[:-1], True])
    pos, neg = np.cumsum(w * y)[ends], np.cumsum(w * (1 - y))[ends]
    pos_step, neg_before = np.diff(np.r_[0, pos]), np.r_[0, neg[:-1]]
    return float((pos_step * (neg_before + 0.5 * np.diff(np.r_[0, neg]))).sum() / (pos[-1] * neg[-1]))


def rescuer_bootstrap(rescuers, metric, draws=1000, seed=7):
    """95% interval from resampling rescuers, not rows.

    Animals from one rescuer rise and fall together, so rows are not independent and a
    row-level interval would look far too certain.
    """
    rng = np.random.default_rng(seed)
    _, member = np.unique(rescuers, return_inverse=True)
    size = member.max() + 1
    values = [metric(np.bincount(rng.integers(0, size, size), minlength=size)[member].astype(float))
              for _ in range(draws)]
    return [float(v) for v in np.percentile(values, [2.5, 97.5])]


def pick_slots(score, rescuers, slots=SLOTS, cap=RESCUER_CAP):
    """Highest score first, at most `cap` animals per rescuer. The website uses the same rule."""
    chosen, used = [], {}
    for i in np.argsort(-score, kind="stable"):
        if used.get(rescuers[i], 0) < cap:
            chosen.append(i)
            used[rescuers[i]] = used.get(rescuers[i], 0) + 1
            if len(chosen) == slots:
                break
    return np.array(chosen)


def weekly_rounds(policies, y, rescuers, draws=200, rounds=20, seed=7):
    """How many matched slots go to animals that really were in the slowest class?

    Every draw resamples rescuers, then plays `rounds` weeks on boards of BOARD listings.
    Returns hits per SLOTS slots for each way of choosing.
    """
    rng = np.random.default_rng(seed)
    _, member = np.unique(rescuers, return_inverse=True)
    rows_of = np.split(np.argsort(member, kind="stable"), np.cumsum(np.bincount(member))[:-1])
    hits = {name: np.zeros(draws) for name in [*policies, "random"]}
    for d in range(draws):
        pool = np.concatenate([rows_of[r] for r in rng.integers(0, len(rows_of), len(rows_of))])
        for _ in range(rounds):
            board = rng.choice(pool, BOARD, replace=False)
            for name in hits:
                score = rng.random(BOARD) if name == "random" else policies[name][board]
                hits[name][d] += y[board][pick_slots(score, member[board])].sum() / rounds
    table = {name: {"hits": float(h.mean()), "low": float(np.percentile(h, 2.5)),
                    "high": float(np.percentile(h, 97.5))} for name, h in hits.items()}
    return table, hits


def neglect_test(plain, neglected, rescuers, rounds=400, seed=7):
    """If a rescuer strips an advert on purpose, how far does the animal climb the queue?

    Tries ten animals outside the slots on each board. Reports the places gained and how
    often the animal ends up with a slot it did not have.
    """
    rng = np.random.default_rng(seed)
    _, member = np.unique(rescuers, return_inverse=True)
    places, slots = [], []
    for _ in range(rounds):
        board = rng.choice(len(plain), BOARD, replace=False)
        outside = np.setdiff1d(np.arange(BOARD), pick_slots(plain[board], member[board]))
        for i in rng.choice(outside, 10, replace=False):
            score = plain[board].copy()
            before = int((score > score[i]).sum())
            score[i] = neglected[board][i]
            places.append(before - int((score > score[i]).sum()))
            slots.append(i in pick_slots(score, member[board]))
    return {"places_gained": float(np.mean(places)), "gains_a_slot": float(np.mean(slots))}


def by_group(p, y, X, rescuers):
    """Where the model is weaker, and where its percentages drift."""
    age, column = X[:, FEATURES.index("age_months")], lambda name: X[:, FEATURES.index(name)]
    _, member, listings = np.unique(rescuers, return_inverse=True, return_counts=True)
    listings = listings[member]
    groups = {
        "dogs": column("is_cat") == 0, "cats": column("is_cat") == 1,
        "under 6 months": age < 6, "6 to 23 months": (age >= 6) & (age < 24), "2 years and over": age >= 24,
        "minor or serious injury": column("health") > 1, "more than one animal": column("quantity") > 1,
        "asks a fee": column("fee_rm") > 0, "no photo": column("photos") == 0,
        "rescuer with one listing": listings == 1, "rescuer with over 10": listings > 10,
        "outside the five named states": X[:, [FEATURES.index(n) for n in REASONS["place"]]].sum(1) == 0,
    }
    rows = []
    for name, mask in groups.items():
        both = 0 < y[mask].sum() < mask.sum() if mask.any() else False
        rows.append({"group": name, "n": int(mask.sum()),
                     "observed": float(y[mask].mean()) if mask.any() else None,
                     "predicted": float(p[mask].mean()) if mask.any() else None,
                     "auc": float(roc_auc_score(y[mask], p[mask])) if both and mask.sum() >= 100 else None})
    return rows


def where_it_fails(p, y, X, share=0.05):
    """Traits that are over-represented among the most confident mistakes, as ratios to everyone."""
    n = max(20, int(share * len(y)))
    quiet, loud = np.argsort(np.where(y == 1, p, 9))[:n], np.argsort(np.where(y == 0, -p, 9))[:n]
    checks = {"cat": X[:, 0] == 1, "under 6 months": X[:, 1] < 6, "2 years and over": X[:, 1] >= 24,
              "injured": X[:, FEATURES.index("health")] > 1, "large or extra large": X[:, FEATURES.index("size")] >= 3,
              "named breed": X[:, FEATURES.index("breed_named")] == 1,
              "more than one animal": X[:, FEATURES.index("quantity")] > 1,
              "no photo": X[:, FEATURES.index("photos")] == 0}
    return [{"trait": name, "everyone": float(mask.mean()), "missed_long_stays": float(mask[quiet].mean()),
             "false_alarms": float(mask[loud].mean())} for name, mask in checks.items()]


def what_matters(boosters, folds, X, y, seed=7):
    """AUC lost when one trait group is shuffled among held-out rows. Bigger means relied on more."""
    rng = np.random.default_rng(seed)
    advert = [n for n in FEATURES if n not in sum(REASONS.values(), []) and n != "is_cat"]
    blocks = {"species": ["is_cat"], **REASONS, "advert (photos, text, fee, name)": advert}
    lost = {name: 0.0 for name in blocks}
    for booster, (_, held) in zip(boosters, folds):
        base = roc_auc_score(y[held], booster.predict(X[held], raw_score=True))
        for name, columns in blocks.items():
            at, mixed = [FEATURES.index(c) for c in columns], X[held].copy()
            mixed[:, at] = mixed[rng.permutation(len(held))][:, at]
            lost[name] += (base - roc_auc_score(y[held], booster.predict(mixed, raw_score=True))) / len(folds)
    return dict(sorted(lost.items(), key=lambda kv: -kv[1]))
