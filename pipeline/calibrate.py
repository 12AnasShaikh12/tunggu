"""Make "30%" mean 30 out of 100, and check it on rescuers the calibrator never saw."""
import numpy as np
from sklearn.isotonic import IsotonicRegression

from .model import logistic

FLOOR, CEILING = 0.01, 0.99     # a finite sample never justifies "never" or "always"


def fit_calibrator(margin, y, kind):
    """Both kinds are small enough to ship as JSON and repeat in a few lines of JavaScript."""
    if kind == "platt":
        line = logistic(1e6).fit(margin.reshape(-1, 1), y)
        return {"kind": "platt", "slope": float(line.coef_[0, 0]), "intercept": float(line.intercept_[0])}
    curve = IsotonicRegression(y_min=FLOOR, y_max=CEILING, out_of_bounds="clip").fit(margin, y)
    return {"kind": "isotonic", "x": [float(v) for v in curve.X_thresholds_],
            "y": [float(v) for v in curve.y_thresholds_]}


def apply_calibrator(calibrator, margin):
    margin = np.asarray(margin, dtype=float)
    if calibrator["kind"] == "platt":
        p = 1 / (1 + np.exp(-(calibrator["slope"] * margin + calibrator["intercept"])))
    else:
        p = np.interp(margin, calibrator["x"], calibrator["y"])
    return np.clip(p, FLOOR, CEILING)


def cross_fit(margin, y, fold_of, kind):
    """Calibrate each fold with a map learned on the other folds, so the check is not circular."""
    p = np.zeros(len(y))
    for k in np.unique(fold_of):
        held = fold_of == k
        p[held] = apply_calibrator(fit_calibrator(margin[~held], y[~held], kind), margin[held])
    return p


def reliability(p, y, bins=10):
    """Ten equal-sized groups by predicted risk: what we said against what happened."""
    order = np.argsort(p, kind="stable")
    rows = []
    for part in np.array_split(order, bins):
        rows.append({"n": len(part), "predicted": float(p[part].mean()), "observed": float(y[part].mean())})
    return rows


def calibration_gaps(p, y):
    rows = reliability(p, y)
    gaps = np.array([abs(r["predicted"] - r["observed"]) for r in rows])
    weight = np.array([r["n"] for r in rows]) / len(y)
    return {"largest_decile_gap": float(gaps.max()), "expected_calibration_error": float(weight @ gaps)}


def choose_calibrator(margin, y, fold_of):
    """Lower cross-fitted Brier score wins; a near tie goes to Platt, which has two numbers, not dozens."""
    scores = {kind: float(np.mean((cross_fit(margin, y, fold_of, kind) - y) ** 2)) for kind in ("platt", "isotonic")}
    kind = "isotonic" if scores["isotonic"] < scores["platt"] - 1e-4 else "platt"
    return kind, scores
