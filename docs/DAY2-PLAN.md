# Day 2 Plan (Saturday, 4–6 hours): Extraction, Validation, Duplicates

Deadline: Monday. Day 1 built the foundations. Today builds the core: AI output is treated as untrusted, and every claim is checked by code.

## 0. Day 1 carry-over (do first, 30 min)

Found when checking the repo:
- `vitest` is not in `package.json` (the `test` script exists). Run `npm i -D vitest`.
- Nothing is committed beyond the first commit. Commit the scaffold and schema.
- `test-invoices/` does not exist yet. Create it with at least 2 invoices and `expected/*.json`.
- Confirm the empty app is live on Vercel.

## 1. Plan

| Time | Task | Done when |
|---|---|---|
| 0:00 – 0:30 | Carry-over above | `npm test` runs, committed, 2 test invoices exist |
| 0:30 – 1:45 | `/api/extract`: upload, LLM call, Zod parse, one retry on invalid output | Clean invoice returns schema-valid JSON |
| 1:45 – 3:15 | Validators in `src/lib/validators.ts` with unit tests | Each rule has a passing and a failing test |
| 3:15 – 4:15 | Duplicate check + database | Invoice #6 (`INV42`) is flagged as a duplicate of #1 |
| 4:15 – 5:00 | Run all test invoices; record results | Table of expected vs actual |

## 2. Extraction rules
- File limits: PDF or image, up to 5 pages and 10 MB. Reject anything else before calling the model.
- The model extracts what is printed. It never calculates or corrects.
- Parse the output with `parseInvoice`. If it fails, retry once with the Zod error in the prompt. If it fails again, return a clear error and flag the invoice for manual entry.
- API key is server-side only. Shared-password check on the route.
- Drop any model-reported confidence.

## 3. Validators (deterministic, no AI)
Each returns `{ rule, severity: "red" | "amber", message, evidence }`.

1. Line total = quantity × unit price (±1p)
2. Sum of line totals = subtotal
3. Subtotal + VAT = grand total
4. VAT per line matches its rate (20%, 5%, 0% only)
5. Required fields present (vendor, number, date, total)
6. Evidence check: `source_text` appears in `page_text` for the stated page. Fail means the value may be invented
7. Currency is GBP, otherwise amber
8. Date parses as DD/MM/YYYY; ambiguous dates (day and month both ≤ 12) are amber
9. Due date is not before invoice date
10. Credit note: flagged, never approvable as a payment
11. Grand total above £10,000: amber (second approver)

Fail towards flagging. A missed error costs more than an extra look.

## 4. Duplicate check
Three layers, in this order:
1. File hash (exact same file)
2. Vendor (normalised) + invoice number (normalised: uppercase, strip non-alphanumerics, strip leading zeros, so `INV-0042` and `INV42` match)
3. Vendor + grand total + invoice date within 30 days (fuzzy)

Run again at Approve time (question 2 in `QUESTIONS.md`). Tables: `invoices`, `audit_log` (old value, new value, time).

## 5. End-of-day checklist
- [ ] `npm test` passes, validators covered
- [ ] `/api/extract` works on at least 4 test invoices
- [ ] Duplicate #6 caught by layer 2
- [ ] Results table written (expected vs actual, including failures)
- [ ] Committed, and Vercel deploy still works with the API key set

## 6. Tomorrow (Sunday)
Review UI (side-by-side source and fields, flags first), edit and approve flow, CSV export, README, and a short write-up on what was left out and why. Nothing new after Sunday evening.
