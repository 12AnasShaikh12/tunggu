# Demo video script

Limit: 3 minutes. Reviewers shortlist on the video alone, so show the system working from the first second and leave the slides out. Record after the real-data run, on the public site, at 1280 × 720 or larger. `tools/record_demo.mjs` films this same route without a voice, as a rehearsal or a fallback. Names and places below follow the model in this copy. If you train it again, check them against the line.

| Time | On screen | Say |
|---|---|---|
| 0:00 | Give page. Pause on the row of chairs | In a shelter, some animals wait far longer than others. Tunggu is Malay for “wait”. Each week, eight animals get a seat, and a sponsor doubles what you give them. The longest wait goes first. |
| 0:14 | Click Dodol, seat 4. Choose RM 50. Point at the two blocks and the fee | I will give fifty ringgit to Dodol. The sponsor adds fifty. I see the payment fee before I pay. |
| 0:26 | Give, approve on the sandbox page, ticket prints | This payment page is simulated, and no money moves. My ticket number is also the payment reference. |
| 0:38 | Check a listing. Change age, colour and health. The portrait redraws | A rescuer can check a new animal. The drawing and the estimate use the same details, and the model runs here, on this device. Ten years old, minor injury: she would get a matched seat. |
| 0:58 | Press “Strip the advert and see” | Now watch what happens when I delete the photos and the text. Her place does not move. If a bad advert earned match money, people would post bad adverts. So the advert never counts. |
| 1:14 | Method page, results table and the seats chart | We tested on rescuers the model had never seen, using GroupKFold on RescuerID. Of twenty seats, about twelve go to true long stays, against seven or eight for simply picking the oldest. |
| 1:32 | Run the self-test | This button proves that the browser gives the same answers as Python. |
| 1:40 | Ledger. Skip a week | Every gift is public by ticket number. After seven days’ hold it clears for payout. |
| 1:50 | “A script sends 6 gifts”, then “A rescuer gifts their own animal” | Let me try to cheat. Six scripted gifts: held for a person to check. A rescuer paying for their own animal: no match. |
| 2:06 | “An animal finds a home”, then the Give page | And when someone goes home, the chair is empty. |
| 2:14 | Method page, cost sliders | Hosting costs about twenty-three sen per thousand users. The payment fee is the real cost, so we show it. |
| 2:26 | Embedded card page | PetFinder.my can add this card to a listing with one line of code. |
| 2:34 | Give page again | The sponsor and payments are still simulated. The model, the rules and the ledger work today, and the code is open. Next: one shelter, one sponsor, one pilot. |
