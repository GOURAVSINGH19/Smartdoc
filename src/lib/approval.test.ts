import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { applyEdit, approvalCheck, decideApproval, isOverridable, parseEditPath, parseEditValue } from "./approval";
import { parseInvoice, type Invoice } from "./schema";
import { validateInvoice, type Flag } from "./validators";

const flag = (rule: Flag["rule"], severity: Flag["severity"], message = "x"): Flag => ({ rule, severity, message, evidence: [] });
const req = { actor: "a@council.gov.uk", reason: "", checkedAmbers: false, firstApprovedBy: null };

function loadExpected(name: string): Invoice {
  const raw = JSON.parse(readFileSync(join(__dirname, "../../test-invoices/expected", name), "utf8"));
  // Expected files carry no page text; rebuild it from the quoted source texts so the evidence check passes.
  const quotes: string[] = [];
  JSON.stringify(raw, (k, v) => (k === "source_text" && typeof v === "string" ? (quotes.push(v), v) : v));
  const parsed = parseInvoice({ ...raw, page_text: [quotes.join("\n")], page_text_source: ["pdf"] });
  if (!parsed.success) throw new Error(parsed.error.message);
  return parsed.data;
}

describe("isOverridable", () => {
  it("allows an override for values that couldn't be proven from the file", () => {
    expect(isOverridable(flag("evidence", "red"))).toBe(true);
    expect(isOverridable(flag("source_match", "red"))).toBe(true);
    expect(isOverridable(flag("hidden_text", "red"))).toBe(true);
  });
  it("never allows an override for maths, missing fields or non-invoices", () => {
    for (const rule of ["line_total", "subtotal", "grand_total", "vat", "required_fields", "document_type", "credit_note_text"] as const) {
      expect(isOverridable(flag(rule, "red"))).toBe(false);
    }
  });
  it("allows an override only for the fuzzy duplicate layer", () => {
    expect(isOverridable(flag("duplicate", "red", "Possible duplicate (layer 1): same file"))).toBe(false);
    expect(isOverridable(flag("duplicate", "red", "Possible duplicate (layer 2): same number"))).toBe(false);
    expect(isOverridable(flag("duplicate", "red", "Possible duplicate (layer 3): same amount"))).toBe(true);
  });
});

describe("decideApproval", () => {
  it("approves a clean invoice", () => {
    expect(decideApproval([], req)).toEqual({ ok: true, outcome: "approved" });
  });
  it("refuses while a hard red flag remains, even with a reason", () => {
    const d = decideApproval([flag("grand_total", "red")], { ...req, reason: "I checked it carefully", checkedAmbers: true });
    expect(d.ok).toBe(false);
  });
  it("needs a written reason to override an evidence flag", () => {
    expect(decideApproval([flag("evidence", "red")], req).ok).toBe(false);
    expect(decideApproval([flag("evidence", "red")], { ...req, reason: "short" }).ok).toBe(false);
    expect(decideApproval([flag("evidence", "red")], { ...req, reason: "Compared with the paper copy" })).toEqual({ ok: true, outcome: "approved" });
  });
  it("needs amber items confirmed", () => {
    expect(decideApproval([flag("currency", "amber")], req).ok).toBe(false);
    expect(decideApproval([flag("currency", "amber")], { ...req, checkedAmbers: true }).ok).toBe(true);
  });
  it("needs two different people above the threshold", () => {
    const flags = [flag("approval_threshold", "amber")];
    const r = { ...req, checkedAmbers: true };
    expect(decideApproval(flags, r)).toEqual({ ok: true, outcome: "first_approval" });
    expect(decideApproval(flags, { ...r, firstApprovedBy: r.actor }).ok).toBe(false);
    expect(decideApproval(flags, { ...r, firstApprovedBy: "b@council.gov.uk" })).toEqual({ ok: true, outcome: "approved" });
  });
});

describe("approvalCheck on the test set", () => {
  it("the all-pass invoice has nothing blocking", () => {
    const c = approvalCheck(validateInvoice(loadExpected("09-all-pass.json")));
    expect(c.hardBlocks).toEqual([]);
    expect(c.overridable).toEqual([]);
  });
  it("the maths-error invoice is hard-blocked", () => {
    const c = approvalCheck(validateInvoice(loadExpected("05-maths-error.json")));
    expect(c.hardBlocks.length).toBeGreaterThan(0);
  });
});

describe("editing", () => {
  it("accepts only known field paths", () => {
    expect(parseEditPath("grand_total", 1)).toEqual({ kind: "top", key: "grand_total", numeric: true });
    expect(parseEditPath("vendor_name", 1)).toEqual({ kind: "top", key: "vendor_name", numeric: false });
    expect(parseEditPath("line_items[0].unit_price", 1)).toEqual({ kind: "line", index: 0, key: "unit_price", numeric: true });
    expect(parseEditPath("line_items[1].unit_price", 1)).toBeNull();
    expect(parseEditPath("page_text", 1)).toBeNull();
    expect(parseEditPath("__proto__", 1)).toBeNull();
  });
  it("parses money as typed by a person", () => {
    expect(parseEditValue("£1,234.50", true)).toEqual({ ok: true, value: 1234.5 });
    expect(parseEditValue("-£20", true)).toEqual({ ok: true, value: -20 });
    expect(parseEditValue("20%", true)).toEqual({ ok: true, value: 20 });
    expect(parseEditValue("", true)).toEqual({ ok: true, value: null });
    expect(parseEditValue("twelve", true).ok).toBe(false);
    expect(parseEditValue("  ACME Ltd ", false)).toEqual({ ok: true, value: "ACME Ltd" });
  });
  it("fixing a misread total clears the maths flag and marks the value as checked by a person", () => {
    const inv = loadExpected("09-all-pass.json");
    const wrong = applyEdit(inv, parseEditPath("grand_total", inv.line_items.length)!, "grand_total", 1).invoice;
    expect(validateInvoice(wrong).some((f) => f.rule === "grand_total")).toBe(true);

    const fixed = applyEdit(wrong, parseEditPath("grand_total", inv.line_items.length)!, "grand_total", inv.grand_total.value);
    expect(fixed.oldValue).toBe(1);
    expect(fixed.invoice.edited).toEqual(["grand_total"]);
    const flags = validateInvoice(fixed.invoice);
    expect(flags.some((f) => f.rule === "grand_total" || f.rule === "source_match" || f.rule === "evidence")).toBe(false);
    expect(inv.edited).toBeUndefined();
  });
});
