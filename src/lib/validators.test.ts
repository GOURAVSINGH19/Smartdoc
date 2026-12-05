import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Field, Invoice } from "./schema";
import { parseInvoice } from "./schema";
import {
  checkApprovalThreshold,
  checkCurrency,
  checkDateFormat,
  checkDocumentType,
  checkDueDate,
  checkEvidence,
  checkGrandTotal,
  checkLineTotals,
  checkRequiredFields,
  checkSubtotal,
  checkVat,
  parseUkDate,
  validateInvoice,
} from "./validators";

const f = <T>(value: T | null, source_text: string | null = null, page: number | null = 1): Field<T> => ({
  value,
  source_text: source_text ?? (value === null ? null : String(value)),
  page: value === null ? null : page,
});
const empty = { value: null, source_text: null, page: null };

/** A clean invoice with unambiguous dates; every rule passes on it. */
function clean(): Invoice {
  const inv: Invoice = {
    document_type: "invoice",
    vendor_name: f("Acme Supplies Ltd"),
    vendor_address: f("1 High St, Leeds LS1 1AA"),
    vendor_vat_number: f("GB123456789", "VAT No: GB123456789"),
    invoice_number: f("INV-0042", "Invoice No: INV-0042"),
    invoice_date: f("14/04/2026", "Date: 14/04/2026"),
    due_date: f("14/05/2026", "Due: 14/05/2026"),
    po_number: empty,
    currency: f("GBP", "£"),
    line_items: [
      {
        description: f("A4 paper, box of 5 reams"),
        quantity: f(2, "2"),
        unit_price: f(25, "£25.00"),
        line_total: f(50, "£50.00"),
        vat_rate: f(20, "20%"),
      },
      {
        description: f("Stapler"),
        quantity: f(1, "1"),
        unit_price: f(10, "£10.00"),
        line_total: f(10, "£10.00"),
        vat_rate: f(20, "20%"),
      },
    ],
    subtotal: f(60, "Subtotal: £60.00"),
    vat_total: f(12, "VAT: £12.00"),
    grand_total: f(72, "Total due: £72.00"),
    page_text: [],
  };
  return withPageText(inv);
}

/** Builds page 1 text from every cited source_text, as the real document would contain it. */
function withPageText(inv: Invoice): Invoice {
  const texts: string[] = [];
  const walk = (o: unknown) => {
    if (o && typeof o === "object") {
      const rec = o as Record<string, unknown>;
      if ("source_text" in rec && typeof rec.source_text === "string") texts.push(rec.source_text);
      else Object.values(rec).forEach(walk);
    }
  };
  walk({ ...inv, page_text: undefined });
  return { ...inv, page_text: [texts.join("\n")] };
}

const rules = (inv: Invoice) => validateInvoice(inv).map((fl) => `${fl.rule}:${fl.severity}`);

describe("baseline", () => {
  it("a clean invoice raises no flags", () => {
    expect(validateInvoice(clean())).toEqual([]);
  });
});

describe("1. line total = quantity × unit price", () => {
  it("passes when correct, including within 1p", () => {
    const inv = clean();
    inv.line_items[0] = { ...inv.line_items[0], quantity: f(3), unit_price: f(0.333), line_total: f(1, "£1.00") };
    expect(checkLineTotals(inv)).toEqual([]);
  });
  it("fails when the line total is wrong", () => {
    const inv = clean();
    inv.line_items[0].line_total = f(55, "£55.00");
    const [flag] = checkLineTotals(inv);
    expect(flag).toMatchObject({ rule: "line_total", severity: "red" });
    expect(flag.message).toContain("£50.00");
    expect(flag.evidence.map((e) => e.field)).toContain("line_items[0].line_total");
  });
  it("flags a line it cannot check", () => {
    const inv = clean();
    inv.line_items[1].quantity = f<number>(null);
    expect(checkLineTotals(inv)[0]).toMatchObject({ rule: "line_total", severity: "red" });
  });
  it("compares in pence, so 0.1 + 0.2 style drift does not trip it", () => {
    const inv = clean();
    inv.line_items[0] = { ...inv.line_items[0], quantity: f(3), unit_price: f(0.1), line_total: f(0.3) };
    expect(checkLineTotals(inv)).toEqual([]);
  });
});

describe("2. sum of line totals = subtotal", () => {
  it("passes when the lines add up", () => {
    expect(checkSubtotal(clean())).toEqual([]);
  });
  it("fails when they do not", () => {
    const inv = clean();
    inv.subtotal = f(65, "Subtotal: £65.00");
    expect(checkSubtotal(inv)[0]).toMatchObject({ rule: "subtotal", severity: "red" });
  });
  it("is amber when no subtotal is printed", () => {
    const inv = clean();
    inv.subtotal = f<number>(null);
    expect(checkSubtotal(inv)[0]).toMatchObject({ rule: "subtotal", severity: "amber" });
  });
  it("is red when there are no line items", () => {
    const inv = clean();
    inv.line_items = [];
    expect(checkSubtotal(inv)[0]).toMatchObject({ rule: "subtotal", severity: "red" });
  });
});

describe("3. subtotal + VAT = grand total", () => {
  it("passes when correct", () => {
    expect(checkGrandTotal(clean())).toEqual([]);
  });
  it("fails when the total is wrong", () => {
    const inv = clean();
    inv.grand_total = f(75, "Total due: £75.00");
    const [flag] = checkGrandTotal(inv);
    expect(flag).toMatchObject({ rule: "grand_total", severity: "red" });
    expect(flag.message).toContain("£72.00");
    expect(flag.message).toContain("£75.00");
  });
});

describe("4. VAT matches line rates (20/5/0% only)", () => {
  it("passes with mixed valid rates", () => {
    const inv = clean();
    inv.line_items[1].vat_rate = f(0, "0%");
    inv.vat_total = f(10, "VAT: £10.00");
    inv.grand_total = f(70);
    expect(checkVat(inv)).toEqual([]);
  });
  it("fails on a rate that is not a UK rate", () => {
    const inv = clean();
    inv.line_items[0].vat_rate = f(17.5, "17.5%");
    expect(checkVat(inv)[0]).toMatchObject({ rule: "vat", severity: "red" });
  });
  it("fails when the VAT total does not match the rates", () => {
    const inv = clean();
    inv.vat_total = f(3, "VAT: £3.00");
    expect(checkVat(inv)[0]).toMatchObject({ rule: "vat", severity: "red" });
  });
  it("allows per-line rounding of up to 1p a line", () => {
    const inv = clean();
    inv.line_items = [0.05, 0.05].map((t) => ({ ...inv.line_items[0], quantity: f(1), unit_price: f(t), line_total: f(t) }));
    inv.vat_total = f(0.02); // 1p + 1p rounded per line; exact is 2p
    expect(checkVat(inv)).toEqual([]);
  });
});

describe("5. required fields", () => {
  it("passes when vendor, number, date and total are present", () => {
    expect(checkRequiredFields(clean())).toEqual([]);
  });
  it("fails for each missing or blank field", () => {
    const inv = clean();
    inv.vendor_name = f<string>(null);
    inv.invoice_number = f("  ");
    const flags = checkRequiredFields(inv);
    expect(flags.map((fl) => fl.evidence[0].field)).toEqual(["vendor_name", "invoice_number"]);
    expect(flags.every((fl) => fl.severity === "red")).toBe(true);
  });
});

describe("6. evidence check", () => {
  it("passes when every source_text is on its page, ignoring case and line breaks", () => {
    const inv = clean();
    inv.page_text = [inv.page_text[0].toUpperCase().replace(/ /g, "\n  ")];
    expect(checkEvidence(inv)).toEqual([]);
  });
  it("fails when source_text is not on the page (possibly invented)", () => {
    const inv = clean();
    inv.grand_total = f(72, "Total due: £720.00");
    const flags = checkEvidence(inv);
    expect(flags).toHaveLength(1);
    expect(flags[0]).toMatchObject({ rule: "evidence", severity: "red" });
    expect(flags[0].evidence[0].field).toBe("grand_total");
  });
  it("fails when a value has no source text or cites a missing page", () => {
    const inv = clean();
    inv.vendor_vat_number = { value: "GB123456789", source_text: null, page: 1 };
    inv.po_number = { value: "PO-1", source_text: "PO-1", page: 2 };
    expect(checkEvidence(inv).map((fl) => fl.evidence[0].field)).toEqual(["vendor_vat_number", "po_number"]);
  });
  it("flags everything when there is no page text to check against", () => {
    const inv = { ...clean(), page_text: [] };
    expect(checkEvidence(inv).length).toBeGreaterThan(0);
  });
});

describe("7. currency", () => {
  it("passes for GBP", () => {
    expect(checkCurrency(clean())).toEqual([]);
  });
  it("is amber for another currency or none", () => {
    const inv = clean();
    inv.currency = f("EUR", "€");
    expect(checkCurrency(inv)[0]).toMatchObject({ rule: "currency", severity: "amber" });
    inv.currency = f<string>(null);
    expect(checkCurrency(inv)[0]).toMatchObject({ rule: "currency", severity: "amber" });
  });
});

describe("8. date format", () => {
  it("parses real DD/MM/YYYY dates and rejects impossible ones", () => {
    expect(parseUkDate("14/04/2026")).toMatchObject({ day: 14, month: 4, year: 2026 });
    expect(parseUkDate("31/02/2026")).toBeNull();
    expect(parseUkDate("2026-04-14")).toBeNull();
  });
  it("passes for unambiguous dates, and when day equals month", () => {
    const inv = clean();
    inv.due_date = f("05/05/2026");
    expect(checkDateFormat(inv)).toEqual([]);
  });
  it("is amber for an ambiguous date", () => {
    const inv = clean();
    inv.invoice_date = f("03/04/2026");
    const [flag] = checkDateFormat(inv);
    expect(flag).toMatchObject({ rule: "date_format", severity: "amber" });
    expect(flag.evidence[0].field).toBe("invoice_date");
  });
  it("is amber for a date that does not parse", () => {
    const inv = clean();
    inv.due_date = f("April 14th 2026");
    expect(checkDateFormat(inv)[0]).toMatchObject({ rule: "date_format", severity: "amber" });
  });
});

describe("9. due date not before invoice date", () => {
  it("passes when due on or after the invoice date", () => {
    const inv = clean();
    expect(checkDueDate(inv)).toEqual([]);
    inv.due_date = f("14/04/2026");
    expect(checkDueDate(inv)).toEqual([]);
  });
  it("is amber when due before issue", () => {
    const inv = clean();
    inv.due_date = f("13/04/2026");
    expect(checkDueDate(inv)[0]).toMatchObject({ rule: "due_date", severity: "amber" });
  });
});

describe("10. document type", () => {
  it("passes for an invoice", () => {
    expect(checkDocumentType(clean())).toEqual([]);
  });
  it("is red for a credit note or a non-invoice", () => {
    expect(checkDocumentType({ ...clean(), document_type: "credit_note" })[0]).toMatchObject({ rule: "document_type", severity: "red" });
    expect(checkDocumentType({ ...clean(), document_type: "not_an_invoice" })[0]).toMatchObject({ severity: "red" });
  });
});

describe("11. second-approver threshold", () => {
  it("passes at exactly £10,000", () => {
    const inv = clean();
    inv.grand_total = f(10_000);
    expect(checkApprovalThreshold(inv)).toEqual([]);
  });
  it("is amber above £10,000, and the threshold is configurable", () => {
    const inv = clean();
    inv.grand_total = f(10_000.01);
    expect(checkApprovalThreshold(inv)[0]).toMatchObject({ rule: "approval_threshold", severity: "amber" });
    expect(checkApprovalThreshold(clean(), { secondApproverThreshold: 50 })).toHaveLength(1);
  });
});

describe("ordering", () => {
  it("lists red flags before amber", () => {
    const inv = clean();
    inv.currency = f("EUR");
    inv.grand_total = f(75, "Total due: £75.00");
    expect(rules(withPageText(inv))).toEqual(["grand_total:red", "currency:amber"]);
  });
});

describe("labelled test invoices", () => {
  const load = (name: string) => {
    const raw = JSON.parse(readFileSync(join(__dirname, "../../test-invoices/expected", `${name}.json`), "utf8"));
    const parsed = parseInvoice({ ...raw, page_text: [] });
    if (!parsed.success) throw new Error(`${name}.json does not match the schema`);
    return withPageText(parsed.data);
  };

  it("01-clean: no red flags (its dates 03/04 and 03/05 are ambiguous, so amber)", () => {
    expect(rules(load("01-clean"))).toEqual(["date_format:amber", "date_format:amber"]);
  });

  it("05-maths-error: red flag on the grand total (£72.00 vs printed £75.00)", () => {
    const flags = validateInvoice(load("05-maths-error"));
    expect(flags[0]).toMatchObject({ rule: "grand_total", severity: "red" });
    expect(flags.filter((fl) => fl.severity === "red")).toHaveLength(1);
  });
});
