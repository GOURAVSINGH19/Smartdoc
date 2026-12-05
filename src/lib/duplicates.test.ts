import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  duplicateFlag,
  duplicateKey,
  findDuplicate,
  normaliseInvoiceNumber,
  normaliseVendor,
  type DuplicateKey,
  type ExistingInvoice,
} from "./duplicates";
import { parseInvoice } from "./schema";

const key = (over: Partial<DuplicateKey> = {}): DuplicateKey => ({
  file_hash: "hash-new",
  vendor_normalised: "acme supplies",
  invoice_number_normalised: "INV42",
  invoice_date: "2026-04-17",
  grand_total_pence: 7200,
  ...over,
});
const existing = (over: Partial<ExistingInvoice> = {}): ExistingInvoice => ({
  id: 1,
  invoice_number: "INV-0042",
  status: "needs_review",
  ...key({ file_hash: "hash-old" }),
  ...over,
});

describe("normaliseInvoiceNumber", () => {
  it.each([
    ["INV-0042", "INV42"],
    ["inv 42", "INV42"],
    ["INV42", "INV42"],
    ["0042", "42"],
    ["2026/0007-A", "20260007A"],
    ["INV-100", "INV100"],
  ])("%s → %s", (input, out) => {
    expect(normaliseInvoiceNumber(input)).toBe(out);
  });
  it("returns null for nothing usable", () => {
    expect(normaliseInvoiceNumber(null)).toBeNull();
    expect(normaliseInvoiceNumber(" - ")).toBeNull();
  });
});

describe("normaliseVendor", () => {
  it("ignores case, punctuation and company suffixes", () => {
    expect(normaliseVendor("Acme Supplies Ltd")).toBe("acme supplies");
    expect(normaliseVendor("ACME SUPPLIES LIMITED")).toBe("acme supplies");
    expect(normaliseVendor("The Acme Supplies Ltd.")).toBe("acme supplies");
    expect(normaliseVendor("Smith & Sons plc")).toBe("smith and sons");
  });
  it("keeps different suppliers apart", () => {
    expect(normaliseVendor("Acme Supplies Ltd")).not.toBe(normaliseVendor("Acme Services Ltd"));
  });
});

describe("findDuplicate", () => {
  it("returns null when nothing matches", () => {
    expect(findDuplicate(key(), [])).toBeNull();
    expect(findDuplicate(key(), [existing({ vendor_normalised: "other ltd" })])).toBeNull();
  });

  it("layer 1: same file hash wins over everything", () => {
    const d = findDuplicate(key(), [existing({ id: 1 }), existing({ id: 2, file_hash: "hash-new" })]);
    expect(d).toMatchObject({ layer: 1, match: { id: 2 } });
  });

  it("layer 2: same vendor and normalised number", () => {
    const d = findDuplicate(key({ grand_total_pence: 9999 }), [existing()]);
    expect(d).toMatchObject({ layer: 2, match: { id: 1 } });
    expect(d!.reason).toContain("INV-0042");
  });

  it("layer 2 needs the same vendor", () => {
    expect(findDuplicate(key(), [existing({ vendor_normalised: "beta ltd" })])).toBeNull();
  });

  it("layer 3: same vendor and total within 30 days, different number", () => {
    const d = findDuplicate(key({ invoice_number_normalised: "INV43" }), [
      existing({ invoice_date: "2026-03-20" }),
    ]);
    expect(d).toMatchObject({ layer: 3, match: { id: 1 } });
  });

  it("layer 3 does not match outside 30 days or on a different total", () => {
    const k = key({ invoice_number_normalised: "INV43" });
    expect(findDuplicate(k, [existing({ invoice_date: "2026-03-17" })])).toBeNull();
    expect(findDuplicate(k, [existing({ grand_total_pence: 7201 })])).toBeNull();
  });

  it("does not match on missing values (null never equals null)", () => {
    const k = key({ invoice_number_normalised: null, invoice_date: null });
    expect(findDuplicate(k, [existing({ invoice_number_normalised: null, invoice_date: null })])).toBeNull();
    expect(findDuplicate(key({ vendor_normalised: null }), [existing({ vendor_normalised: null })])).toBeNull();
  });

  it("produces a red flag", () => {
    const d = findDuplicate(key(), [existing()])!;
    expect(duplicateFlag(d)).toMatchObject({ rule: "duplicate", severity: "red" });
  });
});

describe("labelled test invoices", () => {
  const load = (name: string) => {
    const raw = JSON.parse(readFileSync(join(__dirname, "../../test-invoices/expected", `${name}.json`), "utf8"));
    const parsed = parseInvoice({ ...raw, page_text: [] });
    if (!parsed.success) throw new Error(`${name}.json does not match the schema`);
    return parsed.data;
  };

  it("#6 (INV42) is caught as a duplicate of #1 (INV-0042) by layer 2", () => {
    const first: ExistingInvoice = {
      ...duplicateKey(load("01-clean"), "hash-01"),
      id: 1,
      invoice_number: "INV-0042",
      status: "needs_review",
    };
    const d = findDuplicate(duplicateKey(load("06-duplicate"), "hash-06"), [first]);
    expect(d).toMatchObject({ layer: 2, match: { id: 1 } });
  });

  it("#9 is not a duplicate of #1 (different vendor, number and total)", () => {
    const first: ExistingInvoice = {
      ...duplicateKey(load("01-clean"), "hash-01"),
      id: 1,
      invoice_number: "INV-0042",
      status: "needs_review",
    };
    expect(findDuplicate(duplicateKey(load("09-all-pass"), "hash-09"), [first])).toBeNull();
  });

  it("#5 is not a duplicate of #1 (different number and total)", () => {
    const first: ExistingInvoice = {
      ...duplicateKey(load("01-clean"), "hash-01"),
      id: 1,
      invoice_number: "INV-0042",
      status: "needs_review",
    };
    expect(findDuplicate(duplicateKey(load("05-maths-error"), "hash-05"), [first])).toBeNull();
  });
});
