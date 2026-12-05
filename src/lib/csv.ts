import { parseUkDate } from "./validators";
import type { Invoice } from "./schema";

export const CSV_HEADERS = [
  "smartdoc_id",
  "supplier",
  "supplier_vat_number",
  "invoice_number",
  "invoice_date",
  "due_date",
  "po_number",
  "currency",
  "net",
  "vat",
  "gross",
  "approved_by",
  "approved_at",
] as const;

/**
 * One CSV cell. Text that a spreadsheet would run as a formula (= + - @, tab, CR) is
 * prefixed with an apostrophe: invoice text comes from suppliers and is untrusted.
 */
export function csvCell(v: string | number | null): string {
  if (v === null) return "";
  if (typeof v === "number") return v.toFixed(2);
  const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

const isoDate = (s: string | null) => {
  const d = parseUkDate(s);
  return d ? new Date(d.time).toISOString().slice(0, 10) : s;
};

export function toCsv(rows: { id: number; invoice: Invoice; approvedBy: string | null; approvedAt: Date | null }[]): string {
  const lines = [CSV_HEADERS.join(",")];
  for (const { id, invoice: x, approvedBy, approvedAt } of rows) {
    lines.push(
      [
        String(id),
        x.vendor_name.value,
        x.vendor_vat_number.value,
        x.invoice_number.value,
        isoDate(x.invoice_date.value),
        isoDate(x.due_date.value),
        x.po_number.value,
        x.currency.value ?? "GBP",
        x.subtotal.value,
        x.vat_total.value,
        x.grand_total.value,
        approvedBy,
        approvedAt?.toISOString() ?? null,
      ]
        .map(csvCell)
        .join(","),
    );
  }
  return `${lines.join("\r\n")}\r\n`;
}
