# Day 1 Plan (Friday, 2–3 hours): Foundations

Deadline: Monday. Today is about removing risk early, not building features.

## 1. Why, purpose, how, impact

### Why
The council's clerks retype invoices by hand, and last month one invoice was paid twice. The brief says it is judged on three things: whether we treat AI output as untrusted, whether we think like someone building for a real customer, and whether we can prove the tool works. None of these can be done well if we start coding blind. Day 1 sets up the decisions everything else depends on.

### Purpose
By the end of today we have:
- A working Next.js project with the Zod schema in place.
- An empty app deployed on Vercel, so deployment surprises show up today and not on Sunday night.
- A list of test invoices, each with its expected answer.

### How
| Step | Output |
|---|---|
| Scaffold the project | Next.js + TypeScript + Vitest running |
| Write the Zod schema | One schema for the AI output, the validators and the UI |
| Deploy the empty app | Live URL, environment variables set |
| Plan the test set | 8 invoice types, with expected JSON started |

### Impact
- **Deploy risk removed:** a Vercel or database problem found on Friday costs minutes. Found on Sunday it can cost the submission.
- **Better design:** the schema stores evidence (`source_text`, `page`) next to every value, which the trust layer needs on Saturday.
- **Faster later days:** the test invoices exist before the code, so Saturday's checks are written against known answers.

## 2. Time plan (about 3 hours)

| Time | Task | Done when |
|---|---|---|
| 1:00 – 1:45 | `create-next-app` (TypeScript, App Router), install `zod`, `vitest`; write `src/lib/schema.ts` | `npm run dev` and `npm test` both run |
| 2:15 – 3:00 | Make or collect test invoices; write the expected JSON for the first 2–3 | `test-invoices/` has files plus `expected/*.json` |

If time runs short, drop the last row to 30 minutes and finish it Saturday morning. Never skip the deploy.

## 3. Schema decisions for today

Every extracted field is stored as a value plus its evidence:

```ts
{ value: "INV-0042", source_text: "Invoice No: INV-0042", page: 1 }
```

Fields: vendor (name, address, VAT number), invoice number, invoice date, due date, PO number, currency, line items (description, qty, unit price, line total, VAT rate), subtotal, VAT total, grand total, document type (invoice or credit note).

Rules:
- Missing fields are `null`, never guessed.
- The AI extracts what is printed. It does not calculate or correct anything.
- Model "confidence" is not stored or shown.

## 4. Test invoices to prepare (target 8)

1. Clean digital PDF (baseline)
2. Scanned and skewed
3. Phone photo with shadow
4. Multi-page, line items on page 2
5. Maths error (lines do not match the subtotal)
6. Duplicate of #1 with the number written as `INV42` instead of `INV-0042`
7. Credit note
8. Foreign currency or an ambiguous date (03/04/2026)

Use only synthetic or public sample invoices, never real council data.

## 5. End-of-day checklist

- [ ] Project runs locally; Vitest runs
- [ ] Zod schema committed
- [ ] Empty app live on Vercel
- [ ] Test invoice list written, at least 2 expected JSON files done
- [ ] Everything committed to git

## 6. Tomorrow (Saturday)
`/api/extract` with the LLM and one retry, then the validators with unit tests, then the duplicate check and database.
