"""Baselines and the boosted trees, scored only on rescuers they never saw."""
import lightgbm as lgb
import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import GroupKFold
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

from .features import FEATURES, TRAITS, freeze, neglect, typical_advert

SEED, N_FOLDS, MAX_ROUNDS = 7, 5, 1500

# Small trees, heavy leaves: the model has to download quickly and stay calibrated.
PARAMS = dict(objective="binary", metric="binary_logloss", learning_rate=0.03, num_leaves=15,
              min_data_in_leaf=60, feature_fraction=0.6, bagging_fraction=0.8, bagging_freq=1,
              lambda_l2=5.0, use_missing=False, verbosity=-1, seed=SEED, deterministic=True,
              force_row_wise=True, num_threads=2)


def logistic(c):
    """scikit-learn 1.10 renamed C to alpha = 1 / C. Kaggle may have either version."""
    renamed = "alpha" in LogisticRegression().get_params()
    return LogisticRegression(**({"alpha": 1 / c} if renamed else {"C": c}), max_iter=2000)


def grouped_folds(rescuers, n_splits=N_FOLDS):
    """GroupKFold on RescuerID: all of a rescuer's animals sit in one fold.

    A rescuer's adverts share photo style, wording, town and follow-up. Split by row and the
    model recognises the rescuer instead of learning about animals.
    """
    rescuers = np.asarray(rescuers)
    folds = list(GroupKFold(n_splits=n_splits).split(np.zeros((len(rescuers), 1)), groups=rescuers))
    for fit, held in folds:
        assert not set(rescuers[fit]) & set(rescuers[held]), "a rescuer is on both sides of a split"
    return folds


def train(X, y, rounds, stop_on=None):
    callbacks = [lgb.early_stopping(80, verbose=False)] if stop_on else None
    valid = [lgb.Dataset(*stop_on)] if stop_on else None
    return lgb.train(PARAMS, lgb.Dataset(X, y), num_boost_round=rounds, valid_sets=valid, callbacks=callbacks)


def choose_rounds(X, y, rescuers):
    """Pick the number of trees on a second grouped split, inside the training rescuers.

    Stopping on the outer fold would tune the model to the very rows that grade it.
    """
    fit, stop = grouped_folds(rescuers)[0]
    return max(20, train(X[fit], y[fit], MAX_ROUNDS, (X[stop], y[stop])).best_iteration)


def out_of_fold(X, y, rescuers):
    """Score every listing with a model that never saw its rescuer. Margins, not probabilities."""
    folds = grouped_folds(rescuers)
    names = ("base_rate", "age_only", "logistic", "trees", "trees_frozen", "trees_neglected", "trees_traits_only")
    margin = {name: np.zeros(len(y)) for name in names}
    fold_of, rounds, boosters = np.zeros(len(y), int), [], []
    for k, (fit, held) in enumerate(folds):
        fold_of[held] = k
        share = y[fit].mean()
        margin["base_rate"][held] = np.log(share / (1 - share))
        age = [FEATURES.index("age_months")]
        for name, columns in (("age_only", age), ("logistic", slice(None))):
            line = make_pipeline(StandardScaler(), logistic(0.1))
            margin[name][held] = line.fit(X[fit][:, columns], y[fit]).decision_function(X[held][:, columns])
        rounds.append(choose_rounds(X[fit], y[fit], np.asarray(rescuers)[fit]))
        booster = train(X[fit], y[fit], rounds[-1])
        boosters.append(booster)
        margin["trees"][held] = booster.predict(X[held], raw_score=True)
        margin["trees_frozen"][held] = booster.predict(freeze(X[held], typical_advert(X[fit])), raw_score=True)
        margin["trees_neglected"][held] = booster.predict(neglect(X[held]), raw_score=True)
        # The simpler rival to freezing: never show the model an advert at all.
        bare = train(X[fit][:, :len(TRAITS)], y[fit], rounds[-1])
        margin["trees_traits_only"][held] = bare.predict(X[held][:, :len(TRAITS)], raw_score=True)
    return margin, fold_of, rounds, boosters
