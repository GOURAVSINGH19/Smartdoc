# Test invoices (synthetic)
Open an .html file in a browser and print to PDF to make the test input. `expected/*.json` is the correct extraction (page_text omitted).

| # | File | Expected result |
|---|---|---|
| 1 | 01-clean | Extracts cleanly, no flags |
| 5 | 05-maths-error | Printed total £75.00 but lines sum to £72.00: red flag |
| 6 | 06-duplicate | #1 re-sent as `INV42`, vendor printed `ACME SUPPLIES LIMITED`, new date: red duplicate flag (layer 2) once #1 is uploaded first |
| 2,3,4,7,8 | to do | scan, phone photo, multi-page, credit note, ambiguous date |
