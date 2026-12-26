# Tunggu: the longest wait goes first

Matched giving for the shelter animals likely to wait longest. An entry for Kaggle’s [PetFinder.my – AI Fur Good](https://www.kaggle.com/competitions/petfinder-ai-fur-good) hackathon. Not run or endorsed by PetFinder.my.

![Six illustrated animals on a row of numbered chairs](media/cover.png)

Each week a sponsor doubles gifts to a few animals. A model picks them: those most likely to end in the slowest adoption class. The score that moves money ignores the advert, so nobody gains by posting a worse one.

> **State of this copy.** **The model is trained on the real listings** (model `fbe2bc9f1f4f`), and its results are on the Method page. In a simulated week, 12.1 of 20 matched seats go to true long stays, against 7.5 for picking the oldest first. Animals, shelters, sponsor and payments are made up. No listing or photo from the competition is in this repository.

## Train it again

You only need this if you change the model.

1. On Kaggle, import `notebook/tunggu_long_stay.ipynb`. Add the PetFinder.my Adoption Prediction data with **Add Input**, turn **Internet** on, and choose **Run All**.
2. The notebook checks for 14,993 rows, 5,595 rescuers and 4,197 long stays. If they match, its scores are marked as real.
3. Download `model.zip` from the notebook’s output and unzip it over `web/model/`.
4. Rebuild the line, test, and fill the writeup:

```bash
npm run queue && npm test
python tools/fill_writeup.py
```

## Run it here

```bash
npm install
npm run serve            # http://localhost:8080
```

There is no build step. `web/` is the whole site, and any static host can serve it. For GitHub Pages, push to `main` and choose **Settings → Pages → Source: GitHub Actions** once.

## Check it

```bash
pip install -r requirements.txt
python -m pytest                    # split, frozen advert, calibration, export
npm test                            # money rules, queue, Python and JavaScript parity, nightly tool
npx playwright install chromium
npm run test:browser                # the site: gifts, cheats, failures, phones, accessibility
python tools/check_blueprint.py     # the blueprint's quality gate, and the word and time limits
```

Results and measured sizes are in [docs/BUILD_REPORT.md](docs/BUILD_REPORT.md).

## Find your way around

| Folder | What is in it |
|---|---|
| `pipeline/` | Training code: data, features, model, calibration, evaluation, ONNX export |
| `notebook/` | The Kaggle notebook. Built from `pipeline/`, so edit that and run `python tools/build_notebook.py` |
| `web/` | The site. `js/ledger.js` holds every money rule, `js/model.js` runs the model, `embed.js` is the card for other websites |
| `web/data/` | Sample animals, rescuers, payments and the round’s settings |
| `tools/` | Weekly queue, nightly settlement, build report, screenshots, demo video |
| `docs/` | [Blueprint](docs/BLUEPRINT.md), [writeup draft](docs/WRITEUP.md), [video script](docs/VIDEO_SCRIPT.md), [sources and gaps](docs/SOURCES.md), [going live](docs/GOING_LIVE.md) |
| `media/` | Cover and screenshots for the Media Gallery |

## Rules this repository keeps

- No request is ever made to PetFinder.my’s site or app.
- No competition row or photo is in the repository, and `/data/` is ignored by Git in case you download some.
- The payment page is simulated and never asks for card or bank details.

## Licence

Code: [Apache 2.0](LICENSE). Text and drawings: [CC BY 4.0](LICENSE-docs). Fonts and ONNX Runtime Web keep their own licences, listed in [THIRD_PARTY.md](THIRD_PARTY.md).
