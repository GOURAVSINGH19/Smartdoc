# Test invoices (synthetic)
Open an .html file in a browser and print to PDF to make the test input. `expected/*.json` is the correct extraction (page_text omitted).

| # | File | Expected result |
|---|---|---|
| 1 | 01-clean | Extracts cleanly, no flags |
| 5 | 05-maths-error | Printed total £75.00 but lines sum to £72.00: red flag |
| 2,3,4,6,7,8 | to do | scan, phone photo, multi-page, INV42 duplicate, credit note, ambiguous date |
