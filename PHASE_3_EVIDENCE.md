# PharmaSense Phase 3 verification

## Three-line counter sale at 390 px

Chromium 158 ran the same disposable fixture on the Phase 2 baseline at `22a26a9` and the Phase 3 implementation. The baseline included the working copy’s existing Users dialog edits. The task started on Sales, opened New Sale, searched for three known SKUs, posted a Cash sale for **1, 2, and 20 packs**, and included both price review and completion. Each click, typed character, navigation keystroke and modifier chord counted as one action.

| Step | Before | After |
| --- | ---: | ---: |
| Open New Sale | 1 | 1 |
| Find and add the three SKUs | 17 | 15 |
| Set the second line to 2 | 1 | 4 |
| Set the third line to 20 | 19 | 5 |
| Review prices and complete | 2 | 2 |
| **Total** | **40** | **27** |
| Pointer clicks | 28 | 8 |
| Key actions | 12 | 19 |

The task took 13 fewer actions, a **32.5% reduction**. Both runs posted the same ₹2,576 invoice. Focus remained in the picker after all three additions in the updated flow. The separate keyboard-only run also attempted a quantity of 999, observed it cap at the available 60 packs, corrected it to 20, and posted the same quantities. The comparison measures actions in this scripted workflow.

## Responsive and keyboard checks

| CSS viewport | Users overflow before | Users overflow after | Edit, Reset password and Deactivate fit after |
| ---: | ---: | ---: | :--- |
| 360 px | 419 px | 0 px | Yes |
| 390 px | 389 px | 0 px | Yes |
| 768 px | 223 px | 0 px | Yes |
| 1,440 px | 0 px | 0 px | Yes |

- At each width, Tab moved through the account actions, Escape closed the editor and returned focus, the first picker arrow selected the expected option, and Escape closed the picker before closing the clean sale dialog. The unbroken product name wrapped within the picker.
- Actual 200% Chrome zoom in a 1,440 px window produced a 720 CSS px viewport. The Users page fit, and the picker and direct quantity input remained usable.
- The Chromium accessibility tree exposed the expanded combobox and selected option. The test also checked reduced motion, empty and updated search results, and keyboard selection in global search, catalogue matching and purchasing. The editable combobox behavior follows the manual-selection pattern. [WAI-ARIA Authoring Practices](https://www.w3.org/WAI/ARIA/apg/patterns/combobox/)
- The expiry link focused the exact second lot and scoped the movement history to it. The return view restored the search, status and page. An inventory-only account reached an expired lot with stock-write controls unavailable.
- Dashboard gross invoices matched the sales report at ₹5,488. The same fixture had ₹174 outstanding Credit, ₹210 in open order quote balance, and ₹176 in approved supplier balances. It included Cash, settled and partially paid Credit, an open order, a cancelled order, and an approved received order.
- At 390 px with touch emulation, tapping a medicine added it to the cart. Credit still required contact details, and discarding the draft still required confirmation.

## Reproduce

Run `node scripts/phase3-browser.mjs` with Playwright and a local Chrome or Chromium. Set `PHARMASENSE_CHROMIUM_EXECUTABLE` for an installed browser and `PHARMASENSE_PHASE3_OUTPUT` to save the JSON and screenshots. For the before run, pass `--baseline` and point `PHARMASENSE_PHASE3_SOURCE` at the baseline checkout with its dependencies installed. The script provisions and deletes its own disposable store.
