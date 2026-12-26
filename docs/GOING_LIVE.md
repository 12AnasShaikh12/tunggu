# From sandbox to real money

The site turns live when `web/data/round.json` contains `payment_links`. Do that last. Nothing below has been run against a real gateway account yet, so test each step with the gateway’s test mode first.

## 1. Permission

Ask PetFinder.my’s finance or legal team whether it may collect these donations and pass them on, and whether donors can get a tax receipt. This project cannot answer that.

## 2. Payments without a server

Any gateway works if it (a) hosts its own payment page, (b) accepts a reference in the link and (c) reports that reference with each payment. Stripe’s payment links do: they take [`client_reference_id`](https://docs.stripe.com/payment-links/url-parameters) and support [FPX](https://docs.stripe.com/payments/fpx).

1. Create one payment link for each amount: RM 10, RM 25 and RM 50.
2. Add them to `web/data/round.json`, in sen:

```json
"payment_links": { "1000": "https://…", "2500": "https://…", "5000": "https://…" }
```

The Give button then opens that link with the ticket attached, the “Other” amount disappears, and so do the sandbox label and the test bench. Edit the footer in `web/index.html`, which still says that everything is made up.

## 3. The nightly job

Export the gateway’s payments to a CSV with these columns, then run the tool:

| Column | Meaning | In Stripe |
|---|---|---|
| `reference` | Our ticket | `client_reference_id` on the Checkout Session |
| `payer_id` | Anything stable that identifies who paid | Card `fingerprint`. FPX shares little, so check what you get |
| `amount`, `fee` | Ringgit, such as `25.00` | Charge amount, and `fee` on the balance transaction |
| `status` | `settled`, `refunded`, `failed` or `pending` | `settled` only once the balance transaction is available |
| `paid_at`, `settled_at` | Date and time | Charge created, and balance transaction `available_on` |

```bash
node tools/reconcile.mjs export.csv --paid paid.json --reviewed reviewed.json --out out
cp out/ledger.json web/data/ledger.json      # public: tickets and amounts, no payer ids
```

- Always export the **whole round**, not only new rows. The tool recalculates everything, so a repeat is harmless.
- `payouts.csv` is for a person. Nothing is transferred automatically.
- After paying, record the total sent to each rescuer in `paid.json`, in sen: `{ "r1": 9750 }`.
- Gifts in review stay there until someone adds the ticket to `reviewed.json`: `["A04-57D4NACU"]`.
- Exit code 2 means that some rows could not be read. They are listed and left out.
- Keep the export, `paid.json` and any gateway key out of the repository. They hold payer details.

## 4. Real animals

Replace `web/data/animals.json` and `web/data/rescuers.json` with PetFinder.my’s own feed, in the same shape. Never scrape the site. `accounts` in `rescuers.json` should hold the same kind of identifier as `payer_id`, and it is public, so use a hash.

When an animal is adopted, add `"home": true` to its entry. Its chair empties and giving stops.

## 5. Each week

1. Close the round: run the nightly job one last time after the hold, and pay out.
2. Give `round.json` a new `id`, `opened` date and pool.
3. Refresh the animals, then run `npm run queue`. **Do this only between rounds.** A seat has to stay with its animal all week, or earlier gifts lose their match. The nightly tool refuses a queue from another round.

## 6. Keep the model honest

Once a month, compare the queue score with what happened to earlier listings, in ten equal groups. If the largest gap passes 0.03, refit the calibrator before retraining the trees.

## What the browser check is worth

`web/js/guard.js` slows scripts down, but anyone can switch it off in their own browser. Set the same limits in the gateway as well. What protects the sponsor is `web/js/ledger.js`, which only ever counts rows that the gateway reports as settled.
