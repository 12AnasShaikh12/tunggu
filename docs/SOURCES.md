# Sources

Every figure in the blueprint comes from the first four tables. `tools/check_blueprint.py` reads them and fails if the blueprint uses a number that is not here.
The last section lists what is still missing, with a candidate source for each gap. Nothing from that section is in the blueprint: move a line up once you have checked it yourself.

## KB: the knowledge base

| Fact | Where it was seen |
|---|---|
| Adoption Prediction: 14,993 labelled profiles, 5,595 rescuers, 4,197 long stays (27.99%), 84.5% with no fee, target 0 to 4 | Rows and rescuers also appear in the READMEs of [TwinPaws](https://github.com/jimmy-sambin/twinpaws-ai-fur-good) and [FurFund](https://github.com/lucyleeswiss-lab/petfinder-ai-fur-good). The notebook checks all three counts |
| Pawpularity: 9,912 labelled photos, 12 composition flags, target 0 to 100, metadata-only RMSE about 20.6 | 9,912 also appears in TwinPaws |
| Grouped AUC 0.772 against 0.832 with a random split, a gap of 0.061. After calibration AUC 0.777, Brier 0.162, decile gap at most 0.03 | **TwinPaws**, another team’s entry |
| Photo appeal: RMSE 20.03 against 20.93 for the mean, R² 0.084 | Not found in the READMEs read |
| Bot filters: 8 features, ROC-AUC 0.9922, 91.8% recall at 1% false positives. Image hash plus timing: 0.9992, 97.75% recall below 0.5% | Not found in the READMEs read |
| Cost per 1,000 users: $0, $0.056, under $1, and about $2.15 for a server | Under $1 is TwinPaws. The others were not found in the READMEs read |
| Funds per 1,000 users: $115–$184 | TwinPaws |
| Funds per 1,000 users: RM 505–2,021 at 0.25% to 1% conversion | Not found in the READMEs read |
| Rubric: Data Science 30%, Impact 30%, UX 20%, Operating Cost 10%, Writeup 10%, each graded 0 to 4 | Competition overview |

Two things to know before leaning on these:

- **TwinPaws’ 0.772 is not what its website runs.** Its README gives 0.714 for the form-only model that scores a new listing in the browser. A browser model without text features is the fair comparison for ours.
- **Public revenue guesses differ about tenfold.** At 1% conversion the figure above is RM 2,021 per 1,000 users. [FurFund](https://github.com/lucyleeswiss-lab/petfinder-ai-fur-good) assumes gifts of RM 15–25 and gets RM 200.

## OV: the competition overview

| Fact |
|---|
| 100-point rubric. Reviewers screen on demo videos first, to shortlist the Top 100 |
| Final submission February 28, 2027, 11:59 PM UTC. Winners expected April 30, 2027 |
| Writeup of up to 1,500 words, video of 3 minutes or less, cost per 1,000 active users |
| A team can win a main prize and a category award |

## RU: the competition rules

| Fact |
|---|
| Teams of at most 5. One (1) submission. One Kaggle account per person |
| Winners reply within 1 week and return documents within 2 weeks |
| Competition data is for non-commercial use and may not be made available to anyone who is not taking part |
| Winning code under an OSI-approved licence. Data and models with an incompatible licence are exempt |

## RUN: our own notebook run on the real listings

Kaggle, 25 December 2026, model `fbe2bc9f1f4f`. All of it is out of fold, on rescuers the model had not seen. The full tables are in `web/model/model_card.json`.

| Fact |
|---|
| Score that ranks the money: AUC 0.736, Brier 0.173, largest decile gap 0.026 |
| True long stays in 20 seats: 12.1, against 7.5 for oldest first and 11.4 for logistic regression |
| Mean score by class, 0 to 4: 0.22, 0.21, 0.24, 0.27, 0.38 |
| Rescuers with one listing: predicted 0.316, observed 0.437 |

## Gaps, and a candidate source for each

Looked up on 25 December 2026. Check each one before you quote it.

| Gap in the blueprint | Candidate | What it says |
|---|---|---|
| Payment fee | [Stripe Malaysia, pricing](https://stripe.com/en-my/pricing) | 3% + RM 1.00 for a domestic card and for FPX. A RM 10 gift loses RM 1.30, a RM 50 gift RM 2.50. The website’s sandbox uses this figure |
| Payment reference | [Stripe, URL parameters](https://docs.stripe.com/payment-links/url-parameters) | A payment link accepts `client_reference_id`: letters, digits, dashes and underscores, up to 200 characters. Our tickets fit |
| Settlement and chargebacks | [Stripe, FPX](https://docs.stripe.com/payments/fpx) | Settles in up to 5 business days. FPX has no chargebacks. Refunds are possible for 180 days, so the hold does not have to cover disputes on bank payments |
| Ringgit per dollar | [Bank Negara Malaysia](https://data.bnm.gov.my/dashboards/exchange-rates?view=table_builder) | 4.1515 on 24 December 2026. The website’s cost calculator uses it |
| Does a match raise giving? | [Karlan and List, summarised by J-PAL](https://www.povertyactionlab.org/evaluation/effect-matching-ratios-charitable-giving-united-states) | In a US mailing to over 50,000 past donors, a match raised revenue per letter by 19% and the chance of giving by 22%. Ratios above 1:1 added nothing, which is why ours is 1:1. American past donors are not Malaysian first-time ones |
| Meaning of class 4 | [Adoption Prediction, data page](https://www.kaggle.com/c/petfinder-adoption-prediction/data) | Secondary sources quote it as no adoption after 100 days. The page itself was not opened for this list |
| Free hosting limits | [GitHub Pages limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits) | A soft limit of 100 GB a month, and 1 GB per site |
| Cost of care per day | None yet | Ask a partner shelter. SPCA Selangor’s general manager is a judge, so ask PetFinder.my or another shelter |
| Typical online gift in Malaysia | None yet | PetFinder.my’s own donation records would settle it |
| Payer details in the settlement export | None yet | Test payments on day 4. FPX may share little about who paid |
| Permission to collect and pass on donations | None yet | PetFinder.my’s finance or legal team |
