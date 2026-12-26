<!-- DRAFT for the Kaggle Writeup. Limit: 1,500 words, checked by tools/check_blueprint.py.
     {{...}} are filled from the real-data run:  python tools/fill_writeup.py
     That tool refuses to fill anything from a model trained on made-up listings. -->

# Tunggu: the longest wait goes first

**A weekly match for the shelter animals likely to wait longest, chosen by a model that cannot be gamed by a bad advert.**

## The problem

A “Donate now” button asks for money without saying why today, or why this animal. Meanwhile some animals wait far longer than others: in PetFinder.my’s Adoption Prediction data, 27.99% of listings end in the slowest class. Those are the animals whose food and vet bills run on.

## What Tunggu does

Tunggu is Malay for “wait”. Picture a clinic waiting room. Each week eight animals get a numbered seat, and a sponsor doubles whatever people give them, up to RM 50 a person. The donor picks an animal, sees exactly what the sponsor will add and what the payment costs, and gets a ticket. That ticket can be followed in a public ledger from payment to payout.

A rescuer can describe a new animal and see at once where it would stand in line, and why. The estimate is made on their own phone. Nothing they type is sent anywhere.

It is a static website, plus a card that PetFinder.my can place on a listing page with one script tag.

## Who pays, and how the money arrives

1. **A sponsor** transfers a match pool before the week starts.
2. **A donor** pays on a payment gateway’s own page. The ticket travels along as the payment reference.
3. **The gateway** settles into PetFinder.my’s account and reports it.
4. **A nightly job** reads that report, matches settled gifts, applies the limits and holds everything for seven days.
5. **A person** at PetFinder.my sends the payout list. Shelters are paid to a checked account. A private rescuer’s match is paid against receipts for food or vet care.

**Simulated in this demo:** the payment page, the sponsor, the bank transfers, the animals and the shelters. **Working:** the model, the queue, every money rule, the ledger and the nightly job.

Why would a sponsor pay? Because its money is spent only when a real gift settles, never on a click, and every matched ringgit has a ticket number as proof.

## The model makes one decision

Which listings hold a seat this week? We estimate the chance that a listing ends in the slowest class (`AdoptionSpeed == 4`) from facts known when it is posted: age, breed group, size, coat, colours, health, vet care, number of animals and state. It is a small LightGBM model, exported to ONNX.

One choice shaped everything else. Bare adverts go with longer waits, so a plain model would reward them, and with money attached, rescuers would learn to post worse adverts. **We therefore score every animal as if it had the same typical advert.** Photos, text, fee and name cannot move the money. The rescuer still sees privately what their advert may be costing them with adopters.

## How we tested it

One rescuer’s adverts share style, wording and town, so a split by row lets the model recognise the rescuer. We used five-fold `GroupKFold` on `RescuerID`, with a second grouped split inside each training part to choose the number of trees. Every result comes from rescuers the model had never seen, and intervals resample rescuers rather than rows.

| Out-of-fold result | AUC | Brier |
|---|---|---|
| Same guess for everyone | 0.500 | {{brier_base_rate}} |
| Age alone | {{auc_age_only}} | {{brier_age_only}} |
| Logistic regression | {{auc_logistic}} | {{brier_logistic}} |
| Trees, advert included | {{auc_trees}} | {{brier_trees}} |
| **Trees, advert held typical (ranks the money)** | **{{auc_frozen}}** ({{interval_frozen}}) | **{{brier_frozen}}** |

The page says “about 38 in 100”, so that has to be true. After calibration learned on other folds, the largest gap across ten equal groups is {{gap_frozen}}.

AUC is not the decision, so we also play out a week: 200 listings, 20 seats, at most two per rescuer. Our queue puts **{{hits_frozen}} true long stays** in those seats. Picking the oldest first gives {{hits_oldest}}, and chance gives {{hits_random}}.

Most of that gain does not need trees: logistic regression reaches {{hits_logistic}}. A tree model that never saw the advert reaches {{hits_no_advert}}, level with ours. We keep one model with the advert held typical, because the same file can then also tell a rescuer what their own advert may be costing them.

**Where it is weaker:** people who list a single animal. The model expected {{single_said}} of those animals to wait longest, and {{single_happened}} did. It never sees how many listings a rescuer has, so it treats them like everyone else and ranks their animals too low. That should be fixed before real money moves.

## Can it be cheated?

- **A stripped advert.** Under the plain score it climbs {{places_plain}} places on average. Under ours it climbs none. Closing that door costs {{price}} true long stays per 20 seats, and we think it is worth it.
- **A rescuer giving to their own animal** unlocks no match. Through a friend, the match is reserved but paid only against care receipts.
- **Scripts.** Five same-size gifts to one animal within ten minutes are held until a person looks.
- **Refunds** put the match back in the pool. Anything already paid out comes off the next payout.

The browser never decides that money has arrived. Only the gateway’s settlement report does. You can try each of these on the Ledger page.

## What it costs

Hosting is static and the model runs on the visitor’s device, so there is no inference bill. Public estimates for this kind of site run from $0 to under $1 per 1,000 monthly users. We use $0.056, about RM 0.23.

We assume that 2.5 of every 1,000 monthly users give RM 25. Nobody has measured this for Tunggu, and the site has sliders to change it.

| Per 1,000 active users a month | RM |
|---|---:|
| Given | 62.50 |
| Payment fees, at Stripe Malaysia’s listed 3% + RM 1.00 | 4.38 |
| Hosting and inference | 0.23 |
| **Reaches the animals, before any match** | **57.89 (92.6%)** |

The running cost worth watching is the payment fee, not the model. That is why the donor sees it before paying.

The donor’s page is about 160 KB and downloads no model at all. ONNX Runtime Web loads only for rescuers, never on mobile data. If it fails, a small reader of the same trees gives the same answer.

## Limits

- A high score means “animals like this tended to wait”. It does not prove need, and the reasons shown are not causes.
- Ignoring the advert stops bad adverts, not false facts. A rescuer could still claim an older age or more vet care, so someone should check those for each seated animal before a payout.
- The listings carry no date, so we cannot test whether habits have changed since they were collected.
- We have no evidence yet that a match makes Malaysian donors give more. The next step is a pilot that gives the match to a random half of the likely long stays.
- Donors never see an animal’s score. A public “hard to adopt” label could come true.

## Links

Live site: [add] · Notebook: [add] · Code (Apache 2.0): [add] · Video: [add]

Data: PetFinder.my Adoption Prediction, on Kaggle. No listing or photo from it appears in the site or the repository.
