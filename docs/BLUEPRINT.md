# Tunggu: implementation blueprint

**Where each number comes from.** [KB] is the knowledge base, [OV] the competition overview, [RU] the competition rules. [CALC] is arithmetic on those, with the sum shown. [RUN] is our own result on the real listings, from the notebook run of December 25, 2026. [SET] is a dial we choose, and it claims nothing about the world. [NEEDS SOURCE] means the figure is not available in sources, and says what would supply it. The repository’s `docs/SOURCES.md` lists a candidate for most of these gaps, for you to check.

**Rubric codes.** DS is Data Science, IV is Impact and Viability, UX is Functionality and User Experience, CM is Operating Cost, WD is Writeup and Demo.

## 1. Executive summary

Tunggu (Malay for “wait”) is a matched-giving queue. Each week a sponsor doubles gifts to a few animals, and a model picks them: those most likely to land in the slowest adoption class, which holds 27.99% of listings [KB]. The score that moves money ignores the advert, so posting a worse one earns nothing. Validation is GroupKFold by RescuerID, with calibrated probabilities. The model runs in the visitor’s browser on a static site, at a reported $0.056 per 1,000 monthly users against at least $115 raised [KB]. That is a 99.95% margin [CALC: 1 − 0.056 / 115] before payment fees [NEEDS SOURCE: the gateway’s tariff]. Money moves only once the gateway reports a gift as settled. Still simulated: the payment page, the sponsor and the payouts. On the real listings, 12.1 of 20 matched seats go to true long stays, against 7.5 for picking the oldest [RUN]. Expected score at submission: 82.5 of 100 [CALC: section 8].

## 2. Product decision and money flow

**Build matched giving for the animals likely to wait longest, as a website plus a card that PetFinder.my can embed in a listing page.** (IV, UX)

| Option | Evidence we have | Weak point | Verdict |
|---|---|---|---|
| Matched giving ranked by need | 14,993 labelled profiles; a public submission reports AUC 0.772 under GroupKFold [KB] | The idea is already common in the public field | **Build** (DS, IV) |
| Paid photo tool | 9,912 labelled photos [KB] | The best reported R² is 0.084 [KB], too weak to charge for | Cut |
| Sponsor-paid clicks, quizzes or shares | Bot filters with reported AUCs of 0.9922 and 0.9992 [KB] | The starter data holds no visitor sessions, and sponsors would pay for the one thing bots can fake | Cut |

Ranking alone will not stand out, because other public entries already sponsor long-stay animals. Three choices should:

1. **The advert is frozen before money is ranked.** If a bare advert could earn match money, rescuers would learn to post bare adverts. (DS, IV)
2. **Sponsors pay per settled gift, not per click.** A bot can fake a click for free. It cannot fake money arriving in a bank. (IV)
3. **The donor’s page carries no model at all.** The queue is worked out in advance and shipped as a small file. (CM, UX)

### Who pays, and what they get

| Payer | Pays | Gets | Rubric |
|---|---|---|---|
| Donor | A one-off gift by bank or card | The gift doubled, a ticket number, and a public trail from payment to payout | IV |
| Corporate sponsor | A match pool, transferred before the week starts | Its money spent only on settled gifts, and a ledger that proves it | IV |
| Shelter or rescuer | Nothing | Gifts plus match, less the gateway’s fee | IV, CM |

### How the money moves

```
 Donor ── gift, with ticket number as reference ──▶ Payment gateway's own page
                                                          │ settles
 Sponsor ── match pool, before the week starts ──▶ PetFinder.my bank account
                                                          │ nightly settlement file
                                                          ▼
                 Nightly job: one row per ticket, match 1:1, apply limits, hold, review
                              │                                     │
                              ▼                                     ▼
              Payout list, sent by a person               Public ledger, tickets only
                 │                    │
                 ▼                    ▼
        Registered shelter    Private rescuer, whose match is
        (account checked)     paid against care receipts
```

There is no server in this picture. The nightly job recalculates the whole round from the gateway’s file, so running it twice changes nothing. (CM, IV)

### What is real and what is simulated

| Step | Today | What makes it real |
|---|---|---|
| Model, queue, reasons, place in line | Running on the visitor’s device, **trained on the real listings** | Done. Next, a check of each seated animal’s age and vet record |
| Match, limits, holds, refunds, review, payout list | Real code on sample payments | A settlement file from a gateway |
| Payment page | **Simulated** | A gateway account whose payment links accept our ticket as the reference |
| Sponsor and pool | **Simulated** | One signed sponsor |
| Bank transfers | **Simulated** | A person at PetFinder.my sends the payout list |
| Animals, shelters, rescuers | **Made up** | PetFinder.my’s own listing feed |

**Dials for the first round** [SET]: 8 seats, at most 2 per rescuer, match 1:1, RM 50 of match per giver, RM 150 per animal, 7 days’ hold. The most one rescuer’s animals can draw from a sponsor in a round is therefore RM 300 [CALC: 2 × 150].

**Open question.** Whether a match makes Malaysians give more is not available in sources. [NEEDS SOURCE: a published field experiment on matching grants, then our own pilot with real donors.] (IV)

## 3. Primary ML decision and target

**The decision: which listings hold a matched seat this week?** One ranking, one action. (DS)

| Item | Value |
|---|---|
| Target | `y = 1` when `AdoptionSpeed == 4`, the slowest class, otherwise 0 [KB] |
| Data | 14,993 labelled profiles from 5,595 rescuers [KB] |
| Base rate | 4,197 long stays, 27.99% [KB] |
| What chance achieves | 5.6 true long stays in every 20 seats [CALC: 20 × 0.2799] |
| What a base-rate guess scores | Brier 0.2016 [CALC: 0.2799 × 0.7201] |
| How many days the slowest class means | Not available in sources [NEEDS SOURCE: the Adoption Prediction data page on Kaggle] |

**Why two classes when the label is ordinal, 0 to 4 [KB].** The action depends only on the slowest class. A five-class score would spend effort separating fast from very fast, which changes nobody’s seat. The full order still serves as a check: the average score should rise with every step from class 0 to class 4. It nearly does: 0.22, 0.21, 0.24, 0.27 and 0.38 [RUN]. The two fastest classes are swapped by a hair, which moves nobody’s seat.

**Why it matters for fundraising.** Match money is scarce, and an animal that stays longer needs care for longer. Sending the match to likely long stays puts it where the bills run on. The cost of that care is not available in sources. [NEEDS SOURCE: a cost sheet from a partner shelter or PetFinder.my.]

**One model, two scores.**

| Score | Reads | Used for | Shown to |
|---|---|---|---|
| Queue score | The animal, with every advert set to the same typical one | Who gets a seat | Nobody but the rescuer who checks their own listing |
| Plain score | The animal and its advert | Telling a rescuer that a thin advert may be costing them adopters | That rescuer |

Donors see the place in line and the reasons, never a score. A public “hard to adopt” number could come true just by being read. (UX, IV)

**What this is not.** It does not forecast donations. Photo appeal is not an input either: the best reported photo model reaches RMSE 20.03 against 20.93 for guessing the mean, an R² of 0.084 [KB]. At most that could order one animal’s own photos, which no rubric line rewards, so it is cut.

## 4. Validation protocol

Everything in this section serves DS. Calibration also serves UX, because rescuers read the numbers.

### The split

1. Group by `RescuerID` and run `GroupKFold` with 5 folds [SET]. The code stops if any rescuer appears on both sides.
2. Inside each training part, split by `RescuerID` again. Choose the number of trees on that inner split, then refit on the whole training part. Stopping on the outer fold would tune the model to the rows that grade it.
3. Score the held-out fold, and keep raw margins.
4. Do the same for four rivals: a base-rate guess, age alone, logistic regression, and trees that never see an advert.

**Why RescuerID.** One rescuer’s adverts share photo style, wording and town. Split by row and the model recognises the rescuer instead of learning about animals. A public submission measured the effect: AUC 0.772 when grouped and 0.832 with a random split [KB]. We never run the random split, not even for comparison, because the number would only mislead. (DS)

### Leakage safeguards

| Leak | Safeguard |
|---|---|
| Same rescuer in training and test | `GroupKFold` on `RescuerID`, inside and out |
| Rescuer identity through the back door | No feature is counted or averaged per rescuer. A new rescuer has no history anyway |
| Label information in the features | No target encoding. Every feature is built without labels |
| The “typical advert” | Its medians come from the training part only |
| One text posted from two accounts | The notebook counts long descriptions shared across rescuers and reports the number |
| Hand labelling | None. The rules bar human prediction of validation or test records [RU] |

### Calibration

1. Take the out-of-fold margins.
2. For each fold, fit Platt scaling and isotonic regression on the other folds, then apply them to this one.
3. Keep whichever has the lower Brier score. Within 0.0001, prefer Platt [SET], because it has two numbers instead of a long staircase.
4. Limit the result to between 1% and 99% [SET]. No finite sample justifies “never” or “always”.
5. Refit the chosen calibrator on all out-of-fold margins and ship that one.
6. Compare said and happened in ten equal groups [SET]. The target is a largest gap of 0.03, the level a public submission reports [KB].

Calibration comes before the interface, because the page tells rescuers “about 38 in 100”, and that has to be true.

### What to report

| Metric | Question it answers | Yardstick |
|---|---|---|
| AUC, averaged over folds, with a 95% interval [SET] | Does it rank well? | 0.772 reported by a public submission [KB] |
| Brier score | Are the percentages close? | 0.162 reported [KB]; 0.2016 for a base-rate guess [CALC: 0.2799 × 0.7201] |
| Largest gap in ten groups | Does “38 in 100” turn out true? | 0.03 [KB] |
| **True long stays in 20 seats**, on boards of 200 listings [SET] | Does the ranking send money to the right animals? | 5.6 by chance [CALC: 20 × 0.2799], and “oldest first”, which costs nothing |
| Places gained by stripping an advert | Can the queue be gamed? | The frozen score must gain none |
| Error by group: species, age, health, state, size of rescuer | Who does it fail? | No yardstick in sources |

Intervals resample rescuers, not rows. Animals from one rescuer rise and fall together, so a row-level interval looks more certain than it is.

**The test that matters most is “oldest first”.** If the model cannot beat sorting by age, say so in the writeup and simplify. The rubric asks for sensible baselines and honest error analysis [OV].

### Three cautions about the public numbers

- They belong to other teams. Quote them as the field’s, never as ours.
- The reported leakage gap is +0.061 [KB], while the rounded AUCs differ by 0.060 [CALC: 0.832 − 0.772]. That is rounding, but quote one form only.
- The reported AUC moves from 0.772 to 0.777 after calibration [KB]. A single rising curve cannot improve a ranking, so the gain must come from elsewhere, such as calibrating each fold before pooling. We report fold-average and pooled AUC separately and credit calibration with neither.

## 5. Model and export architecture

```
 Kaggle notebook                      Repository                    Visitor's browser
 LightGBM, grouped folds   ──▶  long_stay.onnx  ──────────▶  ONNX Runtime Web (rescuers only)
 calibrator, model card    ──▶  model_card.json              calibrator and reasons in JavaScript
 same trees as JSON        ──▶  long_stay.trees.json  ───▶  small reader: first answer, and fallback
 made-up test listings     ──▶  parity.json  ─────────────▶  checked in the browser before ONNX is used
                                queue.json, built once a week ─▶  donor's page, no model
```

| Stage | Choice | Why | Rubric |
|---|---|---|---|
| Features | 39 numbers: 30 facts about the animal, 9 about the advert [SET] | All known when a listing is posted, and simple enough to repeat exactly in JavaScript | DS |
| Training | LightGBM with 15 leaves a tree and at least 60 listings a leaf [SET] | Handles mixed data without scaling. Small trees stay calibrated and download fast | DS, CM |
| Export | ONNX `TreeEnsembleRegressor`, written straight from the trees | Standard format: the same file runs in a browser or on a server if PetFinder.my wants that later | DS, CM |
| Precision | Thresholds rounded down to single precision | LightGBM compares in double precision. Rounding to nearest can send a value down the wrong branch, rounding down cannot | UX |
| Quantization | None | Integer quantization shrinks weight matrices, and trees have none. Size is held down by limiting leaves and rounds | CM |
| Browser runtime | ONNX Runtime Web, WebAssembly, one thread [SET] | Threads need special response headers that static hosts rarely send. This model gains nothing from them | CM, UX |
| Fallback | The same trees as JSON, read by a short JavaScript function | Answers first, covers blocked or slow downloads, and spares mobile data | UX |
| Reasons | Swap one trait at a time for the most common value and show the change | Runs in the same batch, and is worded as “what the model leans on”, not a cause | UX, DS |

**Size targets** [SET]. Donor’s page: no model bytes, under 250 KB in total. Model file: under 1 MB. Runtime: never on the donor’s page and never on mobile data. The runtime is far larger than the model, so where it loads matters more than how small the trees are. Measured sizes are in `docs/BUILD_REPORT.md`.

**The parity contract.** Python writes made-up listings with its own answers, including emoji, Chinese text and absurd values. The browser must match every one within 0.0001 [SET] before it may use the ONNX file. If it does not, the page stays on the small reader and says so. (DS, UX)

## 6. Cost model

Per 1,000 monthly active users, using the reported range of $115–$184 raised [KB]:

| Hosting and inference | Cost | Expected funds | Left | Margin |
|---|---|---|---|---|
| Static site, lowest report | $0 [KB] | $115–$184 [KB] | $115–$184 | 100% [CALC: 1 − 0 / 115] |
| **Static site, reported estimate (default)** | $0.056 [KB] | $115–$184 [KB] | $114.94–$183.94 [CALC: funds − 0.056] | 99.95%–99.97% [CALC: 1 − 0.056 / funds] |
| Static site, cautious ceiling | under $1 [KB] | $115–$184 [KB] | over $114–$183 [CALC: funds − 1] | over 99.1%–99.5% [CALC: 1 − 1 / funds] |
| Server running ONNX (rejected) | about $2.15 [KB] | $115–$184 [KB] | $112.85–$181.85 [CALC: funds − 2.15] | 98.1%–98.8% [CALC: 1 − 2.15 / funds] |

The server still leaves a good margin. It is rejected because it adds something that must stay awake through judging, and buys nothing. (CM, UX)

**These margins leave out the payment fee, which is probably the larger cost.** [NEEDS SOURCE: the chosen gateway’s published Malaysian tariff for bank and card payments.] The site’s Method page has a calculator that includes it.

**A second benchmark, and a warning about it.** Public repositories report RM 505–2,021 per 1,000 monthly users at 0.25–1% conversion [KB].

- That is 2.5 to 10 givers [CALC: 1,000 × 0.0025 and 1,000 × 0.01].
- It implies an average gift of about RM 202 [CALC: 505 / 2.5 and 2,021 / 10], which is a lot for an impulse. Typical online gift size in Malaysia is not available in sources. [NEEDS SOURCE: PetFinder.my’s own donation records, or a survey of Malaysian online giving.]
- **Stress test.** Suppose the average gift is ten times smaller. Funds fall to RM 50.5–202.1 [CALC: 505 / 10 and 2,021 / 10]. Hosting at $0.056 [KB] still costs under 1% of that at any rate below RM 9.02 to the dollar [CALC: 0.01 × 50.5 / 0.056]. The cost claim survives a tenfold error. The impact claim does not, so test the gift size first.
- The two benchmarks come from different repositories and currencies. Do not mix them without a dated rate. [NEEDS SOURCE: Bank Negara Malaysia’s rate on the day of the writeup.]

**Do not count the match as money raised by the product** unless the sponsor would not have given it anyway. Report it on its own line. Matching every gift 1:1 would need a pool as large as the gifts, RM 505–2,021 [KB], and the limits in section 2 keep it below that. (IV)

## 7. Edge cases and failure modes

| Failure | Detection | Response | Rubric |
|---|---|---|---|
| A rescuer gives to their own animal to unlock the match | The payer’s account matches the rescuer’s payout account | The gift passes through, the match is zero | IV |
| The same trick through a friend | Cannot be seen in the payment | A private rescuer’s match is paid only against food or vet receipts. Limits per giver and per animal cap the rest | IV |
| An advert stripped to look needier | Not needed | The queue score never reads the advert, so the place does not move | DS, IV |
| Scripted gifts or card testing | 5 or more same-size gifts to one animal within 10 minutes [SET] | Held until a person approves them. Nothing is released meanwhile | IV |
| Refund after the match | The gateway’s row turns to refunded | The match returns to the pool. Money already paid out comes off the next payout | IV |
| A payment reported twice, or with two amounts | Same ticket number | Counted once. If the amounts differ, the lower one is held for review | IV, UX |
| The pool runs out, or a limit is reached | Checked before paying | The donor sees the exact match before the payment page opens | UX |
| An animal is adopted mid-week | Marked as home in the listing file | The chair empties and giving stops. Earlier gifts stay with the rescuer for care given | UX, IV |
| ONNX Runtime Web is blocked, slow or wrong | Load error, or a parity case fails | The small reader answers, with the same numbers | UX |
| Blank fields, emoji, other scripts, absurd numbers | Values are limited, text is counted by character | A valid score, never a crash | UX |
| Adoption habits have changed since the data was collected | Largest gap on new outcomes above 0.03 [SET] | Refit the calibrator first, then retrain | DS |
| Data files do not arrive | Request error | The page says that no gift was made and offers a retry | UX |

**About the reported bot filters.** Public submissions report an 8-feature session model at ROC-AUC 0.9922 with 91.8% recall at 1% false positives, and an image-hash filter at 0.9992 with 97.75% recall below 0.5% [KB]. The sources do not say which visitor sessions they were tested on, so we make no such claim. Our protection is the money rule: there is nothing to win without a settled payment.

**One dependency to check early.** Spotting a rescuer’s own gift needs the gateway to share who paid. If it does not, the receipts rule carries the weight. [NEEDS SOURCE: the payer fields in the chosen gateway’s settlement export.]

## 8. Rubric self-assessment

| Category | Today | Expected at submission | Points expected | Evidence, and what stands between us and the top grade |
|---|---|---|---|---|
| Data Science, 30% [KB] | 3 | **3** | 22.5 [CALC: 3 / 4 × 30] | AUC 0.736 and a decile gap of 0.026 on unseen rescuers, and 12.1 true long stays in 20 seats against 7.5 for “oldest first” [RUN]. Not a 4: logistic regression already gets 11.4, and for rescuers with one listing the model says 0.316 where 0.437 happened [RUN] |
| Impact and Viability, 30% [KB] | 2 | **3** | 22.5 [CALC: 3 / 4 × 30] | A money path from gift to payout list, tested against cheating. A 4 would need a sponsor’s written interest or measured donor behaviour. The revenue range is other teams’ estimate |
| Functionality and UX, 20% [KB] | 3 | **4** | 20 [CALC: 4 / 4 × 20] | Concrete evidence: browser tests type fresh listings into the live form and match Python’s answers, block the runtime and still get them, and find no accessibility violations (`npm run test:browser`, `docs/BUILD_REPORT.md`). Today’s 3 reflects no public host yet |
| Operating Cost, 10% [KB] | 3 | **4** | 10 [CALC: 4 / 4 × 10] | Concrete evidence: $0 marginal inference, and $0.056 against $115–$184 per 1,000 users [KB], a margin of at least 99.95% [CALC: 1 − 0.056 / 115]. A test proves that the donor’s page downloads no model. Needs the gateway’s fee filled in |
| Writeup and Demo, 10% [KB] | 1 | **3** | 7.5 [CALC: 3 / 4 × 10] | A draft within the word limit and a timed script exist. The video does not |
| **Total** | **62.5** [CALC: 22.5 + 15 + 15 + 7.5 + 2.5] | | **82.5** [CALC: 22.5 + 22.5 + 20 + 10 + 7.5] | |

**Category awards.** This design aims at the Budget Deployment Award first, because nothing runs on a server. A team can win it alongside a main prize [OV].

## 9. Compliance checklist

Ticked items are done in the repository. The rest need the team.

**Data and conduct**

- [x] Nothing scrapes, crawls or queries the live PetFinder.my site or app [RU]
- [x] No competition row or photo is in the repository, the demo or the test files [RU]
- [x] Animals, shelters, sponsor and payments in the demo are made up and labelled so on every page
- [x] External tools and fonts are free and open to every participant [RU]
- [x] Code and drawings are original work [RU]
- [x] No key, password or credential in the code, notebook or writeup [OV]
- [ ] No hand labelling of validation or test records [RU]
- [ ] No private sharing of code or data outside the team [RU]
- [ ] **Settle a conflict in our own sources.** The knowledge base allows a starter-data subset on a public demo with attribution. The rules bar making competition data available to anyone who is not taking part. We follow the stricter reading. To show real listings, get the host’s written answer first

**Product**

- [x] Purely digital fundraising, with no goods, storage or delivery [OV]
- [x] Judges can test it on fresh inputs [OV]
- [ ] Public link that stays online through judging, with winners expected on April 30, 2027 [OV]

**Licence**

- [x] Code under Apache 2.0, which is OSI-approved, and text under CC BY 4.0 [RU]
- [x] Licences of the fonts and ONNX Runtime Web are included
- [ ] Ask the host whether a model trained on their data may ship under the open licence. The data is for non-commercial use, and the rules exempt data and models with an incompatible licence [RU]

**Submission**

- [ ] Kaggle Writeup of 1,500 words at most, submitted and not left as a draft [OV]
- [ ] Before February 28, 2027, 11:59 PM UTC [OV]
- [ ] Public Kaggle Notebook attached, running end to end [OV]
- [ ] Public GitHub repository linked [OV]
- [ ] Cover image, screenshots and a YouTube video of 3 minutes or less [OV]
- [ ] The writeup says who pays, how money arrives, what is simulated, how the model was validated, and the monthly hosting and inference cost per 1,000 active users against expected funds [OV]

**Team**

- [ ] At most 5 people, 1 submission, and 1 Kaggle account each [RU]
- [ ] Everyone meets the age and residence rules [RU]
- [ ] If we win: reply within 1 week, return the forms within 2 weeks, and hand over training code, inference code and environment [RU]

**Law**

- [ ] Whether PetFinder.my may collect and pass on these donations in Malaysia is not available in sources. [NEEDS SOURCE: PetFinder.my’s finance or legal team.]

## 10. What to build first

The code exists and day 1 is done. What is missing is evidence from outside, so the week is ordered by how many rubric points each day unlocks.

| Day | Work | Done when | Rubric |
|---|---|---|---|
| **Day 1**, done | Run the notebook on Kaggle with the real listings. Copy its model files into the repository and rebuild the queue | The three headline counts match 14,993, 5,595 and 4,197 [KB], the Method page shows real results, and all tests pass | DS |
| **Day 2** | Read the errors. Start with rescuers who list one animal, where the estimate is too low. Decide whether to correct for them, and how to stop anyone gaming the correction | The gap for that group is smaller on unseen rescuers, or the writeup says why it stays | DS |
| **Day 3** | Publish the site. Try it on a cheap Android phone on mobile data, and on an iPhone | A public link that a stranger can use, with a list of what they stumbled on | UX, CM |
| **Day 4** | Open a gateway test account. Send test payments with our tickets and feed its export to the nightly tool | A payout list from the gateway’s own file, the real fee in the cost table, and the payer fields known | IV, CM |
| **Day 5** | Show it to one shelter and one possible sponsor. Ask what care costs, and what proof a sponsor wants | Two short notes, quoted with permission, and a real figure for care | IV |
| **Day 6** | Record the video. Reviewers screen on videos alone to pick the Top 100 [OV], so this decides whether anything else is read | A video of 3 minutes or less [OV]: a gift, a check, a cheat that fails | WD |
| **Day 7** | Fill the writeup from the notebook’s output, go through section 9 line by line, submit | Submitted, not a draft. It can still be edited until the deadline [OV] | WD, all |

**If the week slips**, drop day 5 before day 4, and never day 6. Without the video nobody looks.

**After submitting**, use the time before the deadline for a small pilot: if PetFinder.my allows it, give the match to a random half of the likely long stays and compare gifts. Nothing else shows what a matched seat is worth. (IV)
