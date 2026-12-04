import { describe, expect, it } from "vitest";
import { parseInvoice } from "./schema";

const f = <T>(value: T, source_text: string | null = null, page: number | null = 1) => ({
  value,
  source_text,
  page,
});
const empty = { value: null, source_text: null, page: null };

// Typed loosely on purpose: tests mutate it into invalid shapes.
function validInvoice(): Record<string, unknown> {
  return {
    document_type: "invoice",
    vendor_name: f("Acme Supplies Ltd", "Acme Supplies Ltd"),
    vendor_address: f("1 High St, Leeds LS1 1AA", "1 High St, Leeds LS1 1AA"),
    vendor_vat_number: f("GB123456789", "VAT No: GB123456789"),
    invoice_number: f("INV-0042", "Invoice No: INV-0042"),
    invoice_date: f("03/04/2026", "Date: 03/04/2026"),
    due_date: f("03/05/2026", "Due: 03/05/2026"),
    po_number: empty,
    currency: f("GBP", "£"),
    line_items: [
      {
        description: f("A4 paper, box of 5 reams", "A4 paper, box of 5 reams"),
        quantity: f(2, "2"),
        unit_price: f(25, "£25.00"),
        line_total: f(50, "£50.00"),
        vat_rate: f(20, "20%"),
      },
    ],
    subtotal: f(50, "Subtotal £50.00"),
    vat_total: f(10, "VAT £10.00"),
    grand_total: f(60, "Total £60.00"),
    page_text: ["Acme Supplies Ltd ... Total £60.00"],
  };
}

describe("parseInvoice", () => {
  it("accepts a well-formed invoice", () => {
    expect(parseInvoice(validInvoice()).success).toBe(true);
  });

  it("accepts null for fields not on the invoice", () => {
    const inv = validInvoice();
    inv.vendor_vat_number = empty;
    inv.due_date = empty;
    expect(parseInvoice(inv).success).toBe(true);
  });

  it("rejects a missing field rather than defaulting it", () => {
    const inv = validInvoice();
    delete inv.grand_total;
    expect(parseInvoice(inv).success).toBe(false);
  });

  it("rejects an amount returned as a string", () => {
    const inv = validInvoice();
    inv.grand_total = f("£60.00", "Total £60.00");
    expect(parseInvoice(inv).success).toBe(false);
  });

  it("rejects an unknown document type", () => {
    const inv = { ...validInvoice(), document_type: "receipt" };
    expect(parseInvoice(inv).success).toBe(false);
  });

  it("rejects page 0", () => {
    const inv = validInvoice();
    inv.invoice_number = f("INV-0042", "Invoice No: INV-0042", 0);
    expect(parseInvoice(inv).success).toBe(false);
  });

  it("rejects non-JSON-like input", () => {
    expect(parseInvoice("here is your invoice").success).toBe(false);
    expect(parseInvoice(null).success).toBe(false);
  });
});
