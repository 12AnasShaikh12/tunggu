"""Checks docs/BLUEPRINT.md against the quality gate, and the writeup and script against their limits.

    python tools/check_blueprint.py

A number passes only if it is in the table of docs/SOURCES.md that its tag names, if it is a sum
this script can repeat, or if it is marked as our own setting.
"""
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BLUEPRINT = (ROOT / "docs/BLUEPRINT.md").read_text()
SOURCES = (ROOT / "docs/SOURCES.md").read_text()
SECTIONS = ["Executive summary", "Product decision and money flow", "Primary ML decision and target", "Validation protocol",
            "Model and export architecture", "Cost model", "Edge cases and failure modes", "Rubric self-assessment",
            "Compliance checklist", "What to build first"]
NUMBER = re.compile(r"(?<![\w.])\d[\d,]*(?:\.\d+)?(?![\w]|\.\d)")
low, high, fee, donors = 115, 184, 0.056, (1000 * 0.0025, 1000 * 0.01)

# Every sum in the document, repeated here from the knowledge base alone.
SUMS = [
    1 - fee / low, 1 - fee / high, 1 - 1 / low, 1 - 1 / high, 1 - 2.15 / low, 1 - 2.15 / high,         # margins
    low - fee, high - fee, low - 1, high - 1, low - 2.15, high - 2.15,                                 # what is left
    *donors, 505 / donors[0], 2021 / donors[1], 505 / 10, 2021 / 10, 0.01 * 50.5 / fee,                # gifts and the stress test
    20 * 0.2799, 0.2799 * (1 - 0.2799), 0.832 - 0.772, 2 * 150,                                        # base rate, leakage gap, limit
    3 / 4 * 30, 4 / 4 * 20, 4 / 4 * 10, 3 / 4 * 10, 22.5 + 22.5 + 20 + 10 + 7.5, 22.5 + 15 + 15 + 7.5 + 2.5, 1.0,   # rubric
]


def numbers(text):
    return [n.replace(",", "") for n in NUMBER.findall(text)]


def table(name):
    body = re.search(rf"^## {name}: .*?\n(.*?)(?=^## )", SOURCES, re.S | re.M).group(1)
    return set(numbers(re.split(r"^Two things to know", body, flags=re.M)[0]))


def is_sum(text):
    """True if some sum above rounds to this figure at the precision it is written with."""
    places = len(text.split(".")[1]) if "." in text else 0
    return any(round(v * scale, places) == float(text) or abs(v * scale - float(text)) < 0.5001 * 10 ** -places
               for v in SUMS for scale in (1, 100))


def untraced():
    allowed, found, bad = {tag: table(tag) for tag in ("KB", "OV", "RU", "RUN")}, 0, []
    body = re.sub(r"```.*?```", "", BLUEPRINT, flags=re.S)
    for line in body.splitlines():
        if line.startswith("#"):
            continue
        tags = set(re.findall(r"\[(KB|OV|RUN|RU|SET|CALC|NEEDS SOURCE)", line))
        plain = re.sub(r"\[CALC:[^\]]*\]|\[NEEDS SOURCE:[^\]]*\]|`[^`]*`|“[^”]*”", " ", line)
        plain = re.sub(r"\b(?:[Dd]ay|[Ss]ection) \d+|Apache 2\.0|CC BY 4\.0|\b1:1\b|of 100\b|^\d+\. ", " ", plain)
        for n in numbers(plain):
            found += 1
            sourced = any(tag in tags and n in allowed[tag] for tag in allowed)
            if not (sourced or ("CALC" in tags and is_sum(n)) or "SET" in tags):
                bad.append(f"{n!r} in: {line[:110]}")
    return found, bad


def section(i):
    return re.search(rf"^## {i}\. .*?\n(.*?)(?=^## |\Z)", BLUEPRINT, re.S | re.M).group(1)


def rows(text):
    return [r for r in re.findall(r"^\|(?!\s*-)(.+)\|$", text, re.M)][1:]


def words(text):
    text = re.sub(r"\[(?:KB|OV|RUN|RU|SET|CALC|NEEDS SOURCE)[^\]]*\]", " ", text)
    return len(re.findall(r"[\w$%’'.,/\-–]*\w[\w$%’'.,/\-–]*", text))


def main():
    checks, headings = [], re.findall(r"^## (\d+)\. (.+)$", BLUEPRINT, re.M)
    say = lambda name, ok, detail="": checks.append((name, bool(ok), detail))
    found, bad = untraced()
    say("Every number is sourced, a repeatable sum, or marked as our setting", not bad, f"{found} numbers checked" if not bad else "\n    ".join(["", *bad]))
    gaps = re.findall(r"\[NEEDS SOURCE([^\]]*)\]", BLUEPRINT.split("## 1.")[1])
    say("Every gap says what source would fill it", all(g.startswith(": ") and len(g) > 12 for g in gaps), f"{len(gaps)} gaps")
    say("Ten sections, in the order asked for", [h[1] for h in headings] == SECTIONS and [int(h[0]) for h in headings] == list(range(1, 11)))
    say("Executive summary within 150 words", words(section(1)) <= 150, f"{words(section(1))} words")
    say("Validation names RescuerID and GroupKFold", "RescuerID" in section(4) and "GroupKFold" in section(4))
    say("Cost table has a per-1,000-users figure and a margin", "Per 1,000" in section(6) and "Margin" in section(6) and "99.95%" in section(6))
    say("At least five edge cases", len(rows(section(7))) >= 5, f"{len(rows(section(7)))} rows")
    paid = re.findall(r"[^.|\n]*\b(?:paid API|GPU server|LLM)\b[^.|\n]*", BLUEPRINT)
    say("No paid API or GPU as the default path", not paid, "; ".join(paid))
    fours = [r for r in rows(section(8)) if "**4**" in r]
    say("No 4 without concrete evidence", fours and all("Concrete evidence:" in r for r in fours), f"{len(fours)} categories at 4")
    writeup = ROOT / "docs/WRITEUP.md"
    if writeup.exists():
        n = words(re.sub(r"<!--.*?-->", "", writeup.read_text(), flags=re.S))
        say("Writeup within 1,500 words", n <= 1500, f"{n} words")
    script = ROOT / "docs/VIDEO_SCRIPT.md"
    if script.exists():
        spoken = " ".join(r.split("|")[2] for r in rows(script.read_text()))
        seconds = words(spoken) / 140 * 60
        say("Video script within 3 minutes at 140 words a minute", seconds <= 180, f"{words(spoken)} words, about {seconds:.0f} s")
    for name, ok, detail in checks:
        print(f"{'pass' if ok else 'FAIL'}  {name}{': ' + detail if detail else ''}")
    sys.exit(not all(ok for _, ok, _ in checks))


if __name__ == "__main__":
    main()
