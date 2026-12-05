import { describe, expect, it } from "vitest";
import { csvCell, toCsv } from "./csv";
import type { Field, Invoice } from "./schema";

const f = <T>(value: T | null): Field<T> => ({ value, source_text: null, page: null });

describe("csvCell", () => {
  it("quotes commas, quotes and new lines", () => {
    expect(csvCell('Smith, "Jones" & Co')).toBe('"Smith, ""Jones"" & Co"');
    expect(csvCell("a\nb")).toBe('"a\nb"');
  });
  it("neutralises spreadsheet formulas from supplier text", () => {
    expect(csvCell("=HYPERLINK(\"x\")")).toBe("\"'=HYPERLINK(\"\"x\"\")\"");
    expect(csvCell("+44 1234")).toBe("'+44 1234");
    expect(csvCell("@SUM(A1)")).toBe("'@SUM(A1)");
  });
  it("writes amounts with two decimals and nulls as empty", () => {
    expect(csvCell(1234.5)).toBe("1234.50");
    expect(csvCell(null)).toBe("");
  });
});

describe("toCsv", () => {
  it("writes one row per approved invoice with ISO dates", () => {
    const inv = {
      vendor_name: f("Acme Ltd"),
      vendor_vat_number: f("GB123456789"),
      invoice_number: f("INV-1"),
      invoice_date: f("18/11/2026"),
      due_date: f(null),
      po_number: f(null),
      currency: f("GBP"),
      subtotal: f(100),
      vat_total: f(20),
      grand_total: f(120),
    } as unknown as Invoice;
    const csv = toCsv([{ id: 7, invoice: inv, approvedBy: "a@x.gov.uk", approvedAt: new Date("2026-12-01T10:00:00Z") }]);
    const [header, row] = csv.trim().split("\r\n");
    expect(header.split(",")).toHaveLength(13);
    expect(row).toBe("7,Acme Ltd,GB123456789,INV-1,2026-11-18,,,GBP,100.00,20.00,120.00,a@x.gov.uk,2026-12-01T10:00:00.000Z");
  });
});
