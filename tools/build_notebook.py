"""Builds notebook/tunggu_long_stay.ipynb from the pipeline modules, so there is one copy of the code.

    python tools/build_notebook.py            write the notebook
    python tools/build_notebook.py --check    fail if the notebook is out of date
    python tools/build_notebook.py --run      also execute it here, to prove that it runs end to end
"""
import ast
import re
import sys
from pathlib import Path

import nbformat
from nbformat.v4 import new_code_cell, new_markdown_cell, new_notebook

ROOT = Path(__file__).resolve().parent.parent
TARGET = ROOT / "notebook" / "tunggu_long_stay.ipynb"


def module(name, only=None, skip=()):
    """A module's source without its relative imports, or just the named functions from it."""
    source = (ROOT / "pipeline" / f"{name}.py").read_text()
    lines, tree, drop = source.splitlines(), ast.parse(source), set()
    for node in tree.body:
        start = min([node.lineno, *(d.lineno for d in getattr(node, "decorator_list", []))])
        span = range(start - 1, node.end_lineno)
        named = getattr(node, "name", None)
        relative = isinstance(node, ast.ImportFrom) and node.level > 0
        guard = isinstance(node, ast.If) and "__name__" in ast.dump(node.test)
        docstring = node is tree.body[0] and isinstance(node, ast.Expr)
        if relative or guard or docstring or named in skip or (only and named not in only and not isinstance(node, (ast.Import, ast.ImportFrom))):
            drop.update(span)
    kept = "\n".join(line for i, line in enumerate(lines) if i not in drop)
    return re.sub(r"\n{4,}", "\n\n\n", kept).strip()


text, code = new_markdown_cell, new_code_cell

CELLS = [
    text("""# Tunggu: which animals should hold a matched-giving slot this week?

A sponsor doubles gifts to a few animals each week. This notebook builds and tests the model that picks them: the chance that a listing ends in the slowest adoption group (`AdoptionSpeed == 4`).

**What to look for**

1. Every score comes from rescuers the model never saw (`GroupKFold` on `RescuerID`).
2. The score that moves money ignores the advert, because a rescuer can spoil an advert on purpose. The cost of that choice is measured below.
3. The last question is not “how good is the AUC” but “how many of the 20 matched slots go to animals that really waited longest, against picking the oldest first”.

*Tunggu* is Malay for “wait”. The website reads the files that this notebook writes at the end."""),
    code("""# Kaggle has LightGBM and scikit-learn. ONNX is added only if it is missing (needs Internet: On).
import importlib.util, subprocess, sys
missing = [p for p in ("onnx", "onnxruntime", "lightgbm") if importlib.util.find_spec(p) is None]
if missing:
    subprocess.check_call([sys.executable, "-m", "pip", "install", "-q", *missing])"""),
    text("""## 1. Data

Add the **PetFinder.my Adoption Prediction** data with *Add Input*. The loader finds the table by its columns, so the mount path does not matter, and checks its three headline counts.

Without that data the notebook still runs, on made-up listings. It then says so in every result, and the website shows no scores."""),
    code(module("data")),
    code("""listings = load_listings()
train_table = listings.frame
IS_REAL = listings.source == REAL
STAMP = "" if IS_REAL else "MADE-UP DATA: tests the code only"
print("source:", listings.source, STAMP)
train_table[["Type", "Age", "Quantity", "Fee", "PhotoAmt", "AdoptionSpeed"]].describe().round(2)"""),
    code("""import matplotlib.pyplot as plt

INK, SOFT, BLUE, PINK, GRID = "#1b1440", "#564f78", "#2238bd", "#ef9ab0", "#ddd8ec"
plt.rcParams.update({"figure.dpi": 110, "font.size": 11, "text.color": INK, "axes.labelcolor": SOFT, "axes.edgecolor": GRID,
                     "xtick.color": SOFT, "ytick.color": INK, "axes.spines.top": False, "axes.spines.right": False,
                     "axes.titlelocation": "left", "axes.titleweight": "bold", "axes.titlepad": 14})


def finish(ax, title, note=""):
    ax.set_title(title)
    footer = "  ".join(t for t in (note, STAMP) if t)
    if footer:
        ax.figure.text(0.01, -0.05, footer, color="#a3123a" if STAMP else SOFT, fontsize=9)
    plt.show()


share = train_table["AdoptionSpeed"].value_counts(normalize=True).sort_index()
fig, ax = plt.subplots(figsize=(7.5, 2.9))
bars = ax.barh([f"class {k}" for k in share.index], share, height=0.62, color=[BLUE if k == 4 else PINK for k in share.index])
ax.bar_label(bars, [f"{v:.1%}" for v in share], padding=5, color=INK)
ax.invert_yaxis(); ax.set_xticks([]); ax.spines["bottom"].set_visible(False)
finish(ax, f"{share[4]:.1%} of listings end in the slowest class")"""),
    text("""### Why the split has to follow rescuers

A few rescuers post many animals, with the same photo style, wording and town. Put half of them in training and half in the test, and the model can recognise the rescuer. That looks like skill and disappears with the next new rescuer."""),
    code("""per_rescuer = train_table["RescuerID"].value_counts()
several = per_rescuer[per_rescuer > 1].sum() / len(train_table)
print(f"{len(per_rescuer):,} rescuers. The busiest ten posted {per_rescuer.head(10).sum() / len(train_table):.1%} of all listings.")
print(f"{several:.1%} of listings come from a rescuer with more than one, so a split by row would leak for most of the table.")
rates = train_table.assign(slow=train_table["AdoptionSpeed"] == 4).groupby("RescuerID")["slow"].agg(["mean", "size"])
busy = rates[rates["size"] >= 10]
print(f"Among the {len(busy)} rescuers with 10 or more listings, the share of long stays runs from {busy['mean'].quantile(.1):.0%} to {busy['mean'].quantile(.9):.0%} (10th to 90th percentile).")"""),
    text("""## 2. Features

Only what is known when a listing is posted. No labels are used to build any feature, so there is no second path for a leak. The browser repeats this code in JavaScript, and a test compares the two.

`TRAITS` are facts about the animal. `CHOICES` are the advert. They stay apart because of the next section."""),
    code(module("features")),
    code("""pets = normalise(listings)
X = build_matrix(pets)
y = (train_table["AdoptionSpeed"].to_numpy() == 4).astype(int)
rescuers = train_table["RescuerID"].astype(str).to_numpy()
print(X.shape, f"{len(TRAITS)} traits, {len(CHOICES)} advert features, base rate {y.mean():.2%}")
print("typical advert:", dict(zip(CHOICES, typical_advert(X).round(2).tolist())))"""),
    text("""### The advert is frozen before money is ranked

Bare adverts go with longer waits. If the plain score handed out match money, the way to earn more would be to post a worse advert. So each animal is scored as if it had the same typical advert (`freeze`). The plain score is still shown to the rescuer in private, because adopters do read adverts."""),
    text("""## 3. Models and the split

`GroupKFold(5)` on `RescuerID`. Inside each training part, a second grouped split picks the number of trees, so the graded fold is never used for tuning. Settings are fixed in advance.

Baselines: the same guess for everyone, age alone, and logistic regression on the same features."""),
    code(module("model")),
    code("""folds = grouped_folds(rescuers)
for k, (fit, held) in enumerate(folds):
    print(f"fold {k}: {len(held):,} listings from {len(set(rescuers[held])):,} rescuers, {y[held].mean():.1%} long stays, "
          f"{len(set(rescuers[fit]) & set(rescuers[held]))} rescuers in common with training")

# A weaker leak that grouping cannot see: the same text posted under two rescuer accounts.
long_text = pets["description"].where(pets["description"].str.len() > 60)
owners = pd.Series(rescuers).groupby(long_text.to_numpy()).nunique()
shared = long_text.isin(owners[owners > 1].index).sum()
print(f"{shared:,} listings ({shared / len(pets):.1%}) use a description of over 60 characters that also appears under another rescuer.")"""),
    text("""## 4. Calibration

The website says “about 38 in 100”, so 38 has to mean 38. A calibrator is learned on four folds and checked on the fifth, in turn. Platt (two numbers) and isotonic (a staircase) compete on Brier score."""),
    code(module("calibrate")),
    text("""## 5. What gets measured

The decision is a short list, so the main test is a pretend week: a board of 200 listings, 20 slots, at most 2 per rescuer. Intervals resample rescuers, not rows, because one rescuer’s animals rise and fall together."""),
    code(module("evaluate")),
    code(module("export")),
    code(module("run", skip=("main",))),
    code("""results, booster, calibrators, X = study(listings)
print(summary(results))"""),
    text("""## 6. Results"""),
    code("""LABELS = {"base_rate": "Same guess for everyone", "age_only": "Age alone", "logistic": "Logistic regression",
          "trees": "Trees, advert included", "trees_traits_only": "Trees that never saw an advert", "trees_frozen": "Trees, advert frozen (ranks the money)"}
rows = []
for key, label in LABELS.items():
    r = results["models"][key]
    rows.append({"model": label, "AUC (mean of folds)": round(r["auc"], 3),
                 "95% interval": " to ".join(f"{v:.3f}" for v in r["auc_interval"]) if "auc_interval" in r else "",
                 "lowest and highest fold": f"{min(r['auc_by_fold']):.3f} to {max(r['auc_by_fold']):.3f}",
                 "Brier": round(r["brier"], 4), "largest decile gap": round(r["largest_decile_gap"], 3), "calibrator": r["calibrator"]})
print(STAMP)
pd.DataFrame(rows).set_index("model")"""),
    code("""skill = 1 - results["models"]["trees_frozen"]["brier"] / results["models"]["base_rate"]["brier"]
print(f"The money score removes {skill:.1%} of the squared error that a base-rate guess makes. {STAMP}")
print("Average money score by true class, 0 to 4:", " ".join(f"{v:.2f}" for v in results["mean_score_by_speed"]))

hits = sorted(results["week"]["hits"].items(), key=lambda kv: kv[1]["hits"])
fig, ax = plt.subplots(figsize=(8, 3.4))
values = [v["hits"] for _, v in hits]
bars = ax.barh([k for k, _ in hits], values, height=0.62, color=[BLUE if k == "trees, advert frozen" else PINK for k, _ in hits],
               xerr=[[v["hits"] - v["low"] for _, v in hits], [v["high"] - v["hits"] for _, v in hits]], ecolor=SOFT, error_kw={"lw": 1.2})
for bar, (_, v) in zip(bars, hits):
    ax.text(v["high"] + 0.25, bar.get_y() + bar.get_height() / 2, f"{v['hits']:.1f}", va="center", color=INK, fontweight="bold")
ax.set_xticks([]); ax.spines["bottom"].set_visible(False)
finish(ax, f"Of {SLOTS} matched slots, how many reach a true long stay", f"Bars are averages over resampled rescuers, lines are 95% intervals. Board of {BOARD}.")"""),
    code("""fig, ax = plt.subplots(figsize=(4.8, 4.6))
table = results["reliability"]["trees_frozen"]
said, seen = [r["predicted"] for r in table], [r["observed"] for r in table]
top = max(said + seen) * 1.1
ax.plot([0, top], [0, top], color=GRID, lw=1.5, zorder=1)
ax.plot(said, seen, color=BLUE, lw=2, marker="o", ms=8, mec="white", mew=1.5, zorder=2)
ax.set(xlim=(0, top), ylim=(0, top), xlabel="what the model said", ylabel="what happened")
ax.xaxis.set_major_formatter(lambda v, _: f"{v:.0%}"); ax.yaxis.set_major_formatter(lambda v, _: f"{v:.0%}")
finish(ax, "Ten equal groups against the diagonal", f"Largest gap {results['models']['trees_frozen']['largest_decile_gap']:.3f}")"""),
    text("""## 7. Can a rescuer cheat the queue?

Take animals that just missed a slot, strip their adverts bare, and score them again."""),
    code("""print(STAMP)
for name, r in results["neglect"].items():
    print(f"{name:>13}: a stripped advert climbs {r['places_gained']:+.1f} places on average and wins a slot {r['gains_a_slot']:.1%} of the time")
cost = results["week"]["hits"]["trees, advert included"]["hits"] - results["week"]["hits"]["trees, advert frozen"]["hits"]
print(f"Price of closing that door: {cost:.1f} fewer true long stays among {SLOTS} slots.")"""),
    text("""## 8. Where it is wrong

Measured on the score that ranks the money. It ignores the advert on purpose, so expect it to be too low for listings with no photo: those animals wait longer, and the remedy is a photo, not sponsor money."""),
    code("""print(STAMP)
groups = pd.DataFrame(results["groups"]).set_index("group")
groups["gap"] = groups["predicted"] - groups["observed"]
groups.round(3)"""),
    code("""print("Share of each trait among everyone, among long stays the model missed most confidently, and among its most confident false alarms.", STAMP)
pd.DataFrame(results["mistakes"]).set_index("trait").map("{:.1%}".format)"""),
    code("""lost = dict(list(results["what_matters"].items())[::-1])
fig, ax = plt.subplots(figsize=(7.5, 4))
ax.barh(list(lost), [max(v, 0) for v in lost.values()], height=0.62, color=BLUE)
for row, v in enumerate(lost.values()):
    ax.text(max(v, 0) + 0.02 * max(lost.values()), row, f"{v:.3f}", va="center", color=INK)
ax.set_xticks([]); ax.spines["bottom"].set_visible(False)
finish(ax, "AUC lost when one kind of detail is shuffled")"""),
    text("""## 9. Files for the website

The final trees are trained on every listing. The ONNX copy is checked against LightGBM before it is saved. `parity.json` holds made-up listings with Python’s answers, so the browser can prove it gives the same ones. No real listing is written to any file."""),
    code("""import os, shutil
folder = Path("/kaggle/working/model" if os.path.isdir("/kaggle/working") else os.environ.get("TUNGGU_OUT", "model"))
card = save(results, booster, calibrators, X, folder)
archive = shutil.make_archive(str(folder), "zip", folder)
for path in sorted(folder.iterdir()):
    print(f"{path.stat().st_size:>9,} bytes  {path.name}")
print("model", card["model_id"], "| largest gap to LightGBM", f"{card['size']['largest_margin_gap']:.1e}")
print("Next: unzip", Path(archive).name, "over web/model in the repository, then run  npm run queue && npm test")"""),
    text("""## 10. Limits

* A high score means “animals like this tended to wait”, not “this animal is unwanted” and not “this rescuer is poor”.
* The listings carry no date. Whether habits have changed since they were collected cannot be tested here, so the calibrator should be refitted once new outcomes exist.
* “Waiting longest so far” would be a natural rival to the model, but the data has no listing date to test it with.
* Nothing in this notebook predicts donations. The link from a matched slot to money raised needs a pilot with real donors."""),
]


def build():
    book = new_notebook(cells=CELLS, metadata={
        "kernelspec": {"display_name": "Python 3", "language": "python", "name": "python3"},
        "language_info": {"name": "python"}})
    for i, cell in enumerate(book.cells):
        cell["id"] = f"cell-{i:02d}"
    nbformat.validate(book)
    return book


if __name__ == "__main__":
    book = build()
    fresh = nbformat.writes(book) + "\n"
    if "--check" in sys.argv:
        if TARGET.read_text() != fresh:
            sys.exit("The notebook is out of date. Run: python tools/build_notebook.py")
        print("notebook matches the pipeline")
    else:
        TARGET.parent.mkdir(exist_ok=True)
        TARGET.write_text(fresh)
        print(f"wrote {TARGET.relative_to(ROOT)} with {len(book.cells)} cells")
    if "--run" in sys.argv:
        from nbclient import NotebookClient
        done = NotebookClient(book, timeout=1800, kernel_name="python3").execute()
        out = ROOT / "out" / "executed.ipynb"
        out.parent.mkdir(exist_ok=True)
        nbformat.write(done, out)
        print(f"ran end to end; the executed copy is {out.relative_to(ROOT)}")
