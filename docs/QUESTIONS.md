# Questions & Assumptions

The council said they reply within a working day. The questions below were sent on Friday. I built on the stated assumption for each one, so nothing was blocked. If an answer comes back, the "Council's answer" column and "What changed" column get filled in.

Questions marked **(sent)** went in the email. The rest are ones I would ask in a real project but left out to keep the email short.

## The duplicate payment

| # | Question | Why it matters | Assumption | Council's answer | What changed |
|---|---|---|---|---|---|
| 1 (sent) | How did last month's invoice get paid twice? Same PDF uploaded twice, a resent copy from the supplier, or the invoice number written differently? | Decides which duplicate checks are needed | Any of the three. The tool checks the file hash, supplier + normalised invoice number, and supplier + amount + date within 30 days | | |
| 2 | Could two clerks have processed the same invoice at the same time? | Needs a lock or a check at approval time, not only at upload | Yes. The duplicate check runs again when Approve is clicked, inside a transaction with a lock on the supplier, and refuses if a copy is already approved | | |

## What "safe to approve" means

| # | Question | Why it matters | Assumption | Council's answer | What changed |
|---|---|---|---|---|---|
| 3 (sent) | If the tool is unsure, should it lean towards flagging, even if clerks then check some invoices that are fine? | Sets how strict the checks are | Yes. A missed error costs more than an extra look | | |
| 4 | What does a clerk check today before approving? | The tool's checks should cover at least that | Totals add up, required fields present, not a duplicate | | |
| 5 | Is there a value above which a second person must approve? | Approval threshold | Configurable, default £10,000. Above it, two different signed-in people must approve | | |

## Data and AI

| # | Question | Why it matters | Assumption | Council's answer | What changed |
|---|---|---|---|---|---|
| 6 (sent) | Can invoice data go to an external AI service? Must it stay in the UK? Is there a DPIA? | Decides the AI provider and whether this can go live | Not for real invoices yet. The demo uses only synthetic or public sample invoices and does not keep uploaded files | | |
| 7 (sent) | Can you share a few anonymised real invoices, especially messy ones? | Test set quality | No. I made my own test set (scans, phone photos, multi-page, credit notes) | | |
| 8 | How long must records be kept, and do auditors need to see who changed what? | Audit log design | Every edit and approval is stored with old value, new value and time | | |

## The invoices

| # | Question | Why it matters | Assumption | Council's answer | What changed |
|---|---|---|---|---|---|
| 9 (sent) | Is the council in the UK, so UK VAT rates and GBP apply? | VAT rate check, currency check, date format | Yes. VAT rates are 20%, 5% and 0%. Non-GBP invoices are flagged | | |
| 10 (sent) | Do credit notes come through the same route? | Negative amounts must not be paid as invoices | Yes. Credit notes are detected and flagged | | |
| 11 | Roughly what share are digital PDFs, scans and phone photos? How many pages at most? | File handling and limits | A mix of all three, up to 5 pages, up to 10 MB | | |
| 12 | Are dates always day/month/year? | 03/04/2026 can be March or April | UK format (DD/MM/YYYY). Ambiguous dates are still flagged | | |

## Systems

| # | Question | Why it matters | Assumption | Council's answer | What changed |
|---|---|---|---|---|---|
| 13 (sent) | Where does approved data go? Which payment system and format? | Export format | CSV export of approved invoices | | |
| 14 | Is there a supplier list (VAT numbers, bank details) we could check against? | Vendor validation and bank-detail fraud | No access. Vendor is checked by name and VAT number format only. Listed as a next step | | |
| 15 | Do invoices need matching to a purchase order? | PO matching | Out of scope. PO number is captured only | | |

## Users and access

| # | Question | Why it matters | Assumption | Council's answer | What changed |
|---|---|---|---|---|---|
| 16 (sent) | Is it fine for the demo to sit behind a simple shared password? | Protects the API key and bill, and gives the audit log real names | Built with individual sign-in (Clerk, free tier) instead, so every edit and approval records who did it. No roles yet: any signed-in user can approve | | |
| 17 | Does the tool need to meet WCAG 2.2 AA? | Public-sector accessibility rules | Yes. Keyboard use works and colour is never the only signal | | |

## Added after building the approval step

| # | Question | Why it matters | Assumption | Council's answer | What changed |
|---|---|---|---|---|---|
| 18 | Can a clerk approve despite a red flag if they have checked the paper copy? | Too strict and clerks work around the tool; too loose and the checks mean nothing | Never for maths errors, missing fields, credit notes or exact/same-number duplicates. Allowed with a written reason (kept in the audit log) when a value only couldn't be proven from the file, or for a same-amount-within-30-days match | | |
| 19 | Who may approve? Are clerks and approvers different people? | Separation of duties | Any signed-in user for now; above the threshold two different users. Roles are a next step | | |
| 20 | What should happen to a rejected invoice (duplicate, credit note, wrong totals)? | Workflow after the tool | It is marked rejected with a reason, never exported, and kept for audit. Contacting the supplier happens outside the tool | | |
