# Smartdoc: High-Level Design

Status legend: ✅ built · 🟡 planned (Day 2/3 plans) · ❓ open decision

Sources: `docs/DAY1-PLAN.md`, `docs/DAY2-PLAN.md`, `docs/QUESTIONS.md`, `src/lib/schema.ts`. At the time of writing only the scaffold and the Zod schema exist; everything else is the agreed design.

## 1. Problem and goals

A UK council's clerks retype supplier invoices by hand, and one invoice was paid twice last month. Smartdoc turns an uploaded invoice (PDF or image) into structured data, checks it with deterministic code, and lets a clerk review and approve it.

Design principles (these drive every decision below):

1. **AI output is untrusted.** The model reads; code verifies. The model never calculates, corrects or scores itself.
2. **Evidence on every value.** Each extracted field carries the printed text it came from and the page, so a human can verify it and code can check it.
3. **Fail towards flagging.** A missed error costs more than an extra look.
4. **Never guess.** Missing fields are `null`, not defaults.
5. **Provable.** Every rule has unit tests, and a labelled test-invoice set reports expected vs actual.

Non-goals (listed as next steps): PO matching, supplier-list / bank-detail checks, payment-system integration, real council data, file retention.

## 2. System context

```mermaid
flowchart LR
  Clerk([Clerk / approver]) -->|HTTPS, shared password| App[Smartdoc web app<br/>Next.js on Vercel]
  App -->|invoice file, server-side key| LLM[(LLM vision provider ❓)]
  App <-->|invoices, audit_log| DB[(Database ❓)]
  App -->|CSV of approved invoices| Pay[Payment system<br/>out of scope]
```

## 3. Architecture

Single Next.js 16 (App Router, React 19, React Compiler, Tailwind 4) application deployed on Vercel. UI and API live in one codebase; there are no separate services.

```mermaid
flowchart TB
  subgraph Browser
    UI[Upload page ✅ stub<br/>Review page 🟡<br/>Approve / Export 🟡]
  end
  subgraph Next.js server
    Auth[Shared-password check 🟡]
    Extract[/api/extract 🟡/]
    Val[validators.ts 🟡<br/>11 pure rules]
    Dup[duplicates.ts 🟡<br/>3 layers + normalise]
    Schema[schema.ts ✅<br/>Zod InvoiceSchema + parseInvoice]
    Repo[Data access 🟡]
  end
  UI --> Auth --> Extract
  Extract -->|file| LLM[(LLM)]
  LLM -->|JSON| Extract
  Extract --> Schema
  Extract --> Val
  Extract --> Dup
  Dup --> Repo
  Repo --> DB[(invoices, audit_log)]
  UI -->|edit / approve| Repo
```

### Components

| Component | Responsibility | Status |
|---|---|---|
| `src/lib/schema.ts` | Single source of truth for the invoice shape, shared by the prompt/AI output check, validators and UI. `field(T)` wraps every value as `{ value, source_text, page }`. `parseInvoice()` returns a Zod `safeParse` result. Rejects missing fields, strings where numbers belong, unknown document types, page 0. | ✅ (7 tests in `schema.test.ts`) |
| `/api/extract` | Auth check, file limits (PDF/image, ≤5 pages, ≤10 MB), LLM call, `parseInvoice`, one retry with the Zod error in the prompt, then run validators and duplicate check. Returns invoice + flags, or a clear error and a manual-entry flag. | 🟡 |
| `validators.ts` | Deterministic rules (section 5). Each returns `{ rule, severity: "red" \| "amber", message, evidence }`. No AI. | 🟡 |
| `duplicates.ts` | Three-layer duplicate detection (section 6), re-run at approval. | 🟡 |
| Persistence | `invoices` and `audit_log` tables. | 🟡 |
| Review UI | Side-by-side source document and fields, flags shown first, inline edit, Approve, CSV export. | 🟡 |
| Auth | One shared password protecting the routes (and so the API key and bill). | 🟡 |

## 4. Data model

### 4.1 Extraction schema (built)

```
Invoice
├─ document_type: invoice | credit_note | not_an_invoice
├─ vendor_name, vendor_address, vendor_vat_number     (Field<string>)
├─ invoice_number, invoice_date, due_date, po_number  (Field<string>)
├─ currency                                           (Field<string>)
├─ line_items[]: description, quantity, unit_price, line_total, vat_rate
├─ subtotal, vat_total, grand_total                   (Field<number>)
└─ page_text: string[]        // raw text per page, used by the evidence check

Field<T> = { value: T | null, source_text: string | null, page: int ≥ 1 | null }
```

Dates stay strings as printed so ambiguity (03/04/2026) can be detected rather than silently resolved. Model confidence is deliberately not part of the schema.

### 4.2 Database (planned, ❓ engine)

| Table | Key columns |
|---|---|
| `invoices` | id, file_hash, vendor_normalised, invoice_number_normalised, grand_total, invoice_date, status (`needs_review` / `flagged` / `approved` / `manual_entry`), extracted JSON, flags JSON, approved_by/at |
| `audit_log` | id, invoice_id, field, old_value, new_value, actor, timestamp (every edit and approval) |

Indexes support the duplicate layers: `file_hash`; (`vendor_normalised`, `invoice_number_normalised`); (`vendor_normalised`, `grand_total`, `invoice_date`).

Uploaded files are not retained for the demo (assumption 6); only the extracted data and hash are stored.

## 5. Trust layer: validators

The model's output passes through `parseInvoice` (shape) and then these rules (meaning). "Red" blocks easy approval; "amber" asks for a look.

| # | Rule | Severity |
|---|---|---|
| 1 | Line total = quantity × unit price (±1p) | red |
| 2 | Sum of line totals = subtotal | red |
| 3 | Subtotal + VAT = grand total | red |
| 4 | Per-line VAT matches its rate; only 20 / 5 / 0 % allowed | red |
| 5 | Required fields present: vendor, number, date, total | red |
| 6 | Evidence: `source_text` occurs in `page_text[page]`; failure means the value may be invented | red |
| 7 | Currency is GBP | amber |
| 8 | Date parses as DD/MM/YYYY; day and month both ≤ 12 is ambiguous | amber |
| 9 | Due date not before invoice date | amber |
| 10 | Credit note: flagged, never approvable as a payment | red |
| 11 | Grand total above £10,000 (configurable): second approver | amber |

Exact severities for rules not stated in the plan are proposals. The plan fixes only the two levels, the ±1p tolerance and the three amber examples (7, 8, 11).

## 6. Duplicate detection

Run in order; first hit wins and the match is shown to the clerk.

1. **File hash**: identical file.
2. **Vendor + invoice number**, both normalised. Number normalisation: uppercase, strip non-alphanumerics, strip leading zeros, so `INV-0042` and `INV42` match.
3. **Fuzzy**: same vendor + same grand total + invoice date within 30 days.

The check runs at upload and again when Approve is clicked, so two clerks processing the same invoice cannot both approve it (assumption 2).

## 7. Key flows

### 7.1 Upload and extract

```mermaid
sequenceDiagram
  actor C as Clerk
  participant UI
  participant API as /api/extract
  participant LLM
  participant V as Validators
  participant D as Duplicates/DB
  C->>UI: Upload PDF/image
  UI->>API: file + password
  API->>API: Auth, type/pages/size limits
  API->>LLM: file + extraction prompt (extract only, no maths)
  LLM-->>API: JSON
  API->>API: parseInvoice
  alt invalid
    API->>LLM: retry once with Zod error
    LLM-->>API: JSON
    API->>API: parseInvoice
  end
  alt still invalid
    API-->>UI: error, mark for manual entry
  else valid
    API->>V: run 11 rules
    API->>D: 3-layer duplicate check
    API->>D: save invoice (status by worst flag)
    API-->>UI: invoice, flags, duplicate match
  end
```

### 7.2 Review and approve

```mermaid
sequenceDiagram
  actor C as Clerk
  participant UI
  participant API
  participant DB
  C->>UI: Open invoice (flags first, source beside fields)
  C->>UI: Edit a field
  UI->>API: PATCH field
  API->>DB: update + audit_log(old, new, time)
  API->>API: re-run validators
  C->>UI: Approve
  UI->>API: approve
  API->>API: re-run duplicate check, credit-note and threshold rules
  alt blocked
    API-->>UI: reason (duplicate / credit note / needs second approver)
  else ok
    API->>DB: status = approved + audit_log
  end
  C->>UI: Export CSV (approved only)
```

## 8. Security and privacy

- **API key server-side only**; never shipped to the browser.
- **Shared-password gate** on the app and API routes. This is a demo control, not real identity; per-user login is needed before production and also gives the audit log real actors.
- **Input limits** enforced before any model call (type, ≤5 pages, ≤10 MB), which also bounds cost.
- **Untrusted model output**: schema-validated, evidence-checked, never executed or rendered as HTML. Invoice text is also untrusted input to the model (prompt injection inside a PDF), which is why the model has no tools and its output is only ever data to be checked.
- **Data**: synthetic/public invoices only; no file retention. Sending real invoices to an external AI provider needs the council's answer on UK residency and a DPIA (question 6) before go-live.
- **Audit**: every edit and approval is recorded with old value, new value, time.

## 9. Quality strategy

| Layer | What proves it |
|---|---|
| Schema | Vitest unit tests ✅ (7) |
| Validators | A passing and a failing test per rule 🟡 |
| Duplicates | Test that invoice #6 (`INV42`) matches #1 via layer 2 🟡 |
| End to end | 8 labelled test invoices with `expected/*.json`; results table of expected vs actual, failures included 🟡 |

Test set: clean PDF, scan, phone photo, multi-page, maths error, duplicate with different number format, credit note, foreign currency or ambiguous date.

Accessibility: target WCAG 2.2 AA; keyboard operable, colour never the only signal for red/amber.

## 10. Deployment

Vercel, with environment variables for the LLM API key, shared password and database URL. Deployed empty on Day 1 so platform surprises surface early. `next.config.ts` enables `cacheComponents`, `partialPrefetching`, React Compiler and Tailwind via Turbopack. Note `AGENTS.md`: this Next.js version differs from older releases, so check `node_modules/next/dist/docs/` before writing route handlers.

## 11. Open decisions and risks

| Item | Notes |
|---|---|
| ❓ LLM provider/model | Must accept PDFs/images and return JSON; depends on question 6 (data residency). |
| ❓ Database | Needs transactional uniqueness checks for the approve-time duplicate guard; a hosted Postgres fits Vercel. |
| ❓ `page_text` source | The evidence check needs reliable page text. Scans and photos have no text layer, so either the model transcribes it (weaker, since it is the same untrusted source) or OCR runs separately (stronger). |
| Risk: shared password | Fine for demo, insufficient for production. |
| Risk: evidence check on scans | OCR noise can cause false reds; consistent with fail-towards-flagging but may annoy clerks. |
| Risk: concurrency | Two simultaneous approvals; mitigated by approve-time recheck, ideally inside one DB transaction. |
| Risk: unanswered council questions | Assumptions in `QUESTIONS.md` stand until answered. |

## 12. Roadmap

| Day | Scope |
|---|---|
| 1 ✅/🟡 | Scaffold, schema, deploy, test-invoice plan (vitest dependency and test invoices still outstanding per Day 2 carry-over) |
| 2 🟡 | `/api/extract`, validators, duplicates, DB, results table |
| 3 🟡 | Review UI, edit/approve, CSV export, README, write-up of what was left out |
| Later | Supplier list and bank-detail checks, PO matching, per-user auth, retention policy, payment integration |
