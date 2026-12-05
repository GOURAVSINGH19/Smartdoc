import type { Field, Invoice } from "./schema";
export type Severity = "red" | "amber";

export type Evidence = {
  field: string; 
  value: unknown;
  source_text: string | null;
  page: number | null;
};

export type Flag = {
  rule: RuleId;
  severity: Severity;
  message: string;
  evidence: Evidence[];
};

export type RuleId =
  | "line_total"
  | "subtotal"
  | "grand_total"
  | "vat"
  | "required_fields"
  | "evidence"
  | "source_match"
  | "unverified_text"
  | "hidden_text"
  | "credit_note_text"
  | "currency"
  | "date_format"
  | "due_date"
  | "document_type"
  | "approval_threshold"
  | "duplicate";

export type ValidatorOptions = {
  secondApproverThreshold?: number;
};

export const ALLOWED_VAT_RATES = [20, 5, 0];
export const DEFAULT_SECOND_APPROVER_THRESHOLD = 10_000;

export const toPence = (n: number) => Math.round(n * 100);
const gbp = (pence: number) =>
  `${pence < 0 ? "-" : ""}£${(Math.abs(pence) / 100).toFixed(2)}`;

const ev = <T>(field: string, f: Field<T>): Evidence => ({
  field,
  value: f.value,
  source_text: f.source_text,
  page: f.page,
});

const isBlank = (v: unknown) =>
  v === null || v === undefined || (typeof v === "string" && v.trim() === "");

export type ParsedDate = { day: number; month: number; year: number; time: number };

export function parseUkDate(s: string | null): ParsedDate | null {
  if (!s) return null;
  const m = s.trim().match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (!m) return null;
  const [day, month, year] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) {
    return null;
  }
  return { day, month, year, time: d.getTime() };
}

const normaliseText = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();

export function checkLineTotals(inv: Invoice): Flag[] {
  const flags: Flag[] = [];
  inv.line_items.forEach((line, i) => {
    const p = `line_items[${i}]`;
    const evidence = [
      ev(`${p}.quantity`, line.quantity),
      ev(`${p}.unit_price`, line.unit_price),
      ev(`${p}.line_total`, line.line_total),
    ];
    const { value: qty } = line.quantity;
    const { value: price } = line.unit_price;
    const { value: total } = line.line_total;
    if (qty === null || price === null || total === null) {
      flags.push({
        rule: "line_total",
        severity: "red",
        message: `Line ${i + 1}: quantity, unit price or line total is missing, so the line cannot be checked.`,
        evidence,
      });
      return;
    }
    const expected = Math.round(qty * price * 100);
    const actual = toPence(total);
    if (Math.abs(expected - actual) > 1) {
      flags.push({
        rule: "line_total",
        severity: "red",
        message: `Line ${i + 1}: ${qty} × ${gbp(toPence(price))} = ${gbp(expected)}, but the invoice says ${gbp(actual)}.`,
        evidence,
      });
    }
  });
  return flags;
}

export function checkSubtotal(inv: Invoice): Flag[] {
  const lineEvidence = inv.line_items.map((l, i) => ev(`line_items[${i}].line_total`, l.line_total));
  const evidence = [...lineEvidence, ev("subtotal", inv.subtotal)];
  if (inv.subtotal.value === null) {
    return [{ rule: "subtotal", severity: "amber", message: "No subtotal printed, so line totals cannot be checked against it.", evidence }];
  }
  if (inv.line_items.length === 0) {
    return [{ rule: "subtotal", severity: "red", message: "No line items were found, so the subtotal cannot be checked.", evidence }];
  }
  if (inv.line_items.some((l) => l.line_total.value === null)) return [];
  const sum = inv.line_items.reduce((s, l) => s + toPence(l.line_total.value!), 0);
  const subtotal = toPence(inv.subtotal.value);
  if (Math.abs(sum - subtotal) > 1) {
    return [{
      rule: "subtotal",
      severity: "red",
      message: `Line totals add up to ${gbp(sum)}, but the subtotal says ${gbp(subtotal)}.`,
      evidence,
    }];
  }
  return [];
}

export function checkGrandTotal(inv: Invoice): Flag[] {
  const evidence = [ev("subtotal", inv.subtotal), ev("vat_total", inv.vat_total), ev("grand_total", inv.grand_total)];
  const { value: sub } = inv.subtotal;
  const { value: vat } = inv.vat_total;
  const { value: total } = inv.grand_total;
  if (total === null) return [];
  if (sub === null || vat === null) {
    return [{ rule: "grand_total", severity: "amber", message: "Subtotal or VAT is missing, so the grand total cannot be checked.", evidence }];
  }
  const expected = toPence(sub) + toPence(vat);
  if (Math.abs(expected - toPence(total)) > 1) {
    return [{
      rule: "grand_total",
      severity: "red",
      message: `Subtotal ${gbp(toPence(sub))} + VAT ${gbp(toPence(vat))} = ${gbp(expected)}, but the grand total says ${gbp(toPence(total))}.`,
      evidence,
    }];
  }
  return [];
}

export function checkVat(inv: Invoice): Flag[] {
  const flags: Flag[] = [];
  inv.line_items.forEach((line, i) => {
    const rate = line.vat_rate.value;
    if (rate === null || !ALLOWED_VAT_RATES.includes(rate)) {
      flags.push({
        rule: "vat",
        severity: "red",
        message: rate === null
          ? `Line ${i + 1}: VAT rate is missing.`
          : `Line ${i + 1}: VAT rate ${rate}% is not a UK rate (20%, 5% or 0%).`,
        evidence: [ev(`line_items[${i}].vat_rate`, line.vat_rate)],
      });
    }
  });
  if (flags.length > 0) return flags;

  const evidence = [
    ...inv.line_items.flatMap((l, i) => [
      ev(`line_items[${i}].line_total`, l.line_total),
      ev(`line_items[${i}].vat_rate`, l.vat_rate),
    ]),
    ev("vat_total", inv.vat_total),
  ];
  if (inv.vat_total.value === null) {
    return [{ rule: "vat", severity: "amber", message: "No VAT total printed, so VAT cannot be checked.", evidence }];
  }
  if (inv.line_items.some((l) => l.line_total.value === null)) return [];
  const expected = inv.line_items.reduce(
    (s, l) => s + (toPence(l.line_total.value!) * l.vat_rate.value!) / 100,
    0,
  );
  const actual = toPence(inv.vat_total.value);
  const tolerance = Math.max(1, inv.line_items.length);
  if (Math.abs(Math.round(expected) - actual) > tolerance) {
    return [{
      rule: "vat",
      severity: "red",
      message: `VAT at the stated line rates is ${gbp(Math.round(expected))}, but the invoice says ${gbp(actual)}.`,
      evidence,
    }];
  }
  return [];
}

export function checkRequiredFields(inv: Invoice): Flag[] {
  const required = [
    ["vendor_name", "Vendor name", inv.vendor_name],
    ["invoice_number", "Invoice number", inv.invoice_number],
    ["invoice_date", "Invoice date", inv.invoice_date],
    ["grand_total", "Grand total", inv.grand_total],
  ] as const;
  return required
    .filter(([, , f]) => isBlank(f.value))
    .map(([path, label, f]) => ({
      rule: "required_fields" as const,
      severity: "red" as const,
      message: `${label} is missing.`,
      evidence: [ev(path, f as Field<unknown>)],
    }));
}

function allFields(inv: Invoice): [string, Field<unknown>][] {
  const top = [
    "vendor_name", "vendor_address", "vendor_vat_number", "invoice_number",
    "invoice_date", "due_date", "po_number", "currency",
    "subtotal", "vat_total", "grand_total",
  ] as const;
  const lineKeys = ["description", "quantity", "unit_price", "line_total", "vat_rate"] as const;
  return [
    ...top.map((k): [string, Field<unknown>] => [k, inv[k]]),
    ...inv.line_items.flatMap((l, i) =>
      lineKeys.map((k): [string, Field<unknown>] => [`line_items[${i}].${k}`, l[k]]),
    ),
  ];
}

const isEdited = (inv: Invoice, path: string) => inv.edited?.includes(path) ?? false;

export function checkEvidence(inv: Invoice): Flag[] {
  const pages = inv.page_text.map(normaliseText);
  const flags: Flag[] = [];
  for (const [path, f] of allFields(inv)) {
    if (f.value === null || isEdited(inv, path)) continue;
    let problem: string | null = null;
    if (isBlank(f.source_text)) {
      problem = "has no source text";
    } else if (f.page === null || f.page > pages.length) {
      problem = f.page === null ? "has no page number" : `cites page ${f.page}, but the document has ${pages.length} page(s) of text`;
    } else if (!pages[f.page - 1].includes(normaliseText(f.source_text!))) {
      problem = `source text "${f.source_text}" is not on page ${f.page}`;
    }
    if (problem) {
      flags.push({
        rule: "evidence",
        severity: "red",
        message: `${path} ${problem}. The value may be invented; check it against the document.`,
        evidence: [ev(path, f)],
      });
    }
  }
  return flags;
}

const AMOUNT_FIELDS = new Set(["unit_price", "line_total", "subtotal", "vat_total", "grand_total"]);
const TEXT_FIELDS = new Set([
  "vendor_name", "vendor_address", "vendor_vat_number", "invoice_number",
  "invoice_date", "due_date", "po_number", "description",
]);

type PrintedNumber = { n: number; money: boolean; percent: boolean };

export function printedNumbers(s: string): PrintedNumber[] {
  const re = /(£|\$|€|\b(?:GBP|EUR|USD)\s?)?\s*(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)(\s?%)?/gi;
  return [...s.matchAll(re)].map((m) => ({
    n: Number(m[2].replace(/,/g, "")),
    money: m[1] !== undefined,
    percent: m[3] !== undefined,
  }));
}

const alnum = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

function numberMatches(key: string, value: number, source: string): boolean {
  let candidates = printedNumbers(source);
  if (AMOUNT_FIELDS.has(key) && candidates.some((c) => c.money)) candidates = candidates.filter((c) => c.money);
  if (key === "vat_rate") {
    if (candidates.some((c) => c.percent)) candidates = candidates.filter((c) => c.percent);
    if (value === 0 && /\b(zero|exempt|nil)\b/i.test(source)) return true;
  }
  return candidates.some((c) => Math.abs(c.n - Math.abs(value)) < 0.005);
}

function textMatches(value: string, source: string): boolean {
  const v = alnum(value);
  return v === "" ? normaliseText(source).includes(normaliseText(value)) : alnum(source).includes(v);
}

export function checkSourceMatch(inv: Invoice): Flag[] {
  const flags: Flag[] = [];
  for (const [path, f] of allFields(inv)) {
    if (f.value === null || isBlank(f.source_text) || isEdited(inv, path)) continue;
    const key = path.replace(/^line_items\[\d+\]\./, "");
    const source = f.source_text!;
    let ok = true;
    if (typeof f.value === "number") ok = numberMatches(key, f.value, source);
    else if (typeof f.value === "string" && TEXT_FIELDS.has(key)) ok = textMatches(f.value, source);
    if (!ok) {
      flags.push({
        rule: "source_match",
        severity: "red",
        message: `${path} is ${JSON.stringify(f.value)}, but its printed text "${source}" says otherwise. The value may have been altered; check it against the document.`,
        evidence: [ev(path, f)],
      });
    }
  }
  return flags;
}

export function checkUnverifiedText(inv: Invoice): Flag[] {
  const pages = inv.page_text
    .map((_, i) => i + 1)
    .filter((n) => inv.page_text_source?.[n - 1] !== "pdf");
  if (pages.length === 0) return [];
  const which = pages.length === inv.page_text.length
    ? "The document has"
    : pages.length === 1 ? `Page ${pages[0]} has` : `Pages ${pages.join(", ")} have`;
  return [{
    rule: "unverified_text",
    severity: "amber",
    message: `${which} no text layer (an image or a scan), so the model's reading could not be checked against the file. Compare every value with the document.`,
    evidence: [],
  }];
}

const HIDDEN_REASON = {
  invisible: "invisible text",
  transparent: "transparent text",
  tiny: "text too small to read",
  off_page: "text outside the page",
  white_on_white: "white text on a white background",
} as const;

export function checkHiddenText(inv: Invoice): Flag[] {
  const hidden = (inv.page_hidden_text ?? []).flatMap((list, i) => list.map((h) => ({ ...h, page: i + 1 })));
  if (hidden.length === 0) return [];
  const visible = inv.page_text.map(normaliseText);
  const fields = allFields(inv).filter(([path, f]) => {
    if (f.value === null || isEdited(inv, path) || isBlank(f.source_text) || f.page === null) return false;
    const quote = normaliseText(f.source_text!);
    return !visible[f.page - 1]?.includes(quote) && hidden.some((h) => h.page === f.page && normaliseText(h.text).includes(quote));
  });
  const kinds = [...new Set(hidden.map((h) => HIDDEN_REASON[h.reason]))].join(", ");
  const quote = (s: string) => `"${s.length > 80 ? `${s.slice(0, 77)}...` : s}"`;
  const shown = hidden.slice(0, 3).map((h) => quote(h.text)).join(", ");
  const more = hidden.length > 3 ? ` and ${hidden.length - 3} more` : "";
  return [{
    rule: "hidden_text",
    severity: "red",
    message: `The file contains text a person can't see (${kinds}): ${shown}${more}. Hidden text is a common way to mislead automated reading; compare every value with the document as printed.`,
    evidence: fields.map(([path, f]) => ev(path, f)),
  }];
}

export function checkCreditNoteText(inv: Invoice): Flag[] {
  if (inv.document_type !== "invoice") return [];
  const text = inv.page_text.join("\n");
  if (!/\bcredit[\s-]*(notes?|memos?)\b/i.test(text)) return [];
  const headed = /^\s*credit[\s-]*(?:note|memo)\b\s*(?:$|no\b|number\b|#|:|\()/im.test(text);
  return [{
    rule: "credit_note_text",
    severity: headed ? "red" : "amber",
    message: headed
      ? "The document is headed as a credit note, but it was read as an invoice. A credit note must not be approved as a payment."
      : "The document mentions a credit note, but it was read as an invoice. Check it isn't one before approving.",
    evidence: [],
  }];
}

export function checkCurrency(inv: Invoice): Flag[] {
  const c = inv.currency.value?.trim().toUpperCase() ?? null;
  if (c === "GBP" || c === "£") return [];
  return [{
    rule: "currency",
    severity: "amber",
    message: c === null ? "Currency is not shown; assumed GBP but please check." : `Currency is ${inv.currency.value}, not GBP.`,
    evidence: [ev("currency", inv.currency)],
  }];
}

export function checkDateFormat(inv: Invoice): Flag[] {
  const flags: Flag[] = [];
  const dates = [
    ["invoice_date", "Invoice date", inv.invoice_date],
    ["due_date", "Due date", inv.due_date],
  ] as const;
  for (const [path, label, f] of dates) {
    if (isBlank(f.value)) continue;
    const d = parseUkDate(f.value);
    if (!d) {
      flags.push({
        rule: "date_format",
        severity: "amber",
        message: `${label} "${f.value}" is not a valid DD/MM/YYYY date.`,
        evidence: [ev(path, f)],
      });
    } else if (d.day <= 12 && d.month <= 12 && d.day !== d.month) {
      flags.push({
        rule: "date_format",
        severity: "amber",
        message: `${label} "${f.value}" is ambiguous: it could be ${d.day}/${d.month} or ${d.month}/${d.day}. Read as DD/MM/YYYY; please confirm.`,
        evidence: [ev(path, f)],
      });
    }
  }
  return flags;
}

export function checkDueDate(inv: Invoice): Flag[] {
  const issued = parseUkDate(inv.invoice_date.value);
  const due = parseUkDate(inv.due_date.value);
  if (!issued || !due || due.time >= issued.time) return [];
  return [{
    rule: "due_date",
    severity: "amber",
    message: `Due date ${inv.due_date.value} is before the invoice date ${inv.invoice_date.value}.`,
    evidence: [ev("invoice_date", inv.invoice_date), ev("due_date", inv.due_date)],
  }];
}

export function checkDocumentType(inv: Invoice): Flag[] {
  if (inv.document_type === "invoice") return [];
  const message = inv.document_type === "credit_note"
    ? "This is a credit note, not an invoice. It must not be approved as a payment."
    : "This does not look like an invoice. It must not be approved as a payment.";
  return [{ rule: "document_type", severity: "red", message, evidence: [] }];
}

export function checkApprovalThreshold(inv: Invoice, opts: ValidatorOptions = {}): Flag[] {
  const threshold = opts.secondApproverThreshold ?? DEFAULT_SECOND_APPROVER_THRESHOLD;
  const total = inv.grand_total.value;
  if (total === null || toPence(total) <= toPence(threshold)) return [];
  return [{
    rule: "approval_threshold",
    severity: "amber",
    message: `Grand total ${gbp(toPence(total))} is above ${gbp(toPence(threshold))}: a second approver is needed.`,
    evidence: [ev("grand_total", inv.grand_total)],
  }];
}

export function validateInvoice(inv: Invoice, opts: ValidatorOptions = {}): Flag[] {
  const flags = [
    ...checkLineTotals(inv),
    ...checkSubtotal(inv),
    ...checkGrandTotal(inv),
    ...checkVat(inv),
    ...checkRequiredFields(inv),
    ...checkEvidence(inv),
    ...checkSourceMatch(inv),
    ...checkUnverifiedText(inv),
    ...checkCurrency(inv),
    ...checkDateFormat(inv),
    ...checkDueDate(inv),
    ...checkDocumentType(inv),
    ...checkCreditNoteText(inv),
    ...checkHiddenText(inv),
    ...checkApprovalThreshold(inv, opts),
  ];
  return [...flags.filter((f) => f.severity === "red"), ...flags.filter((f) => f.severity === "amber")];
}
