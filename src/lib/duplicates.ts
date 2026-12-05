import type { Invoice } from "./schema";
import { parseUkDate, toPence, type Flag } from "./validators";

// Three-layer duplicate detection, run in order; the first hit wins.
//   1. File hash: the exact same file.
//   2. Vendor + invoice number, both normalised (INV-0042 matches INV42).
//   3. Vendor + grand total + invoice date within 30 days (fuzzy).
// Pure logic only: the database fetches candidates, this decides.

export const FUZZY_WINDOW_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

const COMPANY_SUFFIXES = /\b(ltd|limited|plc|llp|llc|inc|co|company|uk|the)\b/g;

/** "The Acme Supplies Ltd." and "ACME SUPPLIES LIMITED" both become "acme supplies". */
export function normaliseVendor(name: string | null): string | null {
  if (!name) return null;
  const n = name
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(COMPANY_SUFFIXES, " ")
    .replace(/\s+/g, " ")
    .trim();
  return n || null;
}

/** Uppercase, strip non-alphanumerics, strip leading zeros of each number: INV-0042 → INV42. */
export function normaliseInvoiceNumber(num: string | null): string | null {
  if (!num) return null;
  const n = num
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .replace(/(^|[^0-9])0+(?=[0-9])/g, "$1");
  return n || null;
}

/** The fields the duplicate check compares; also the columns stored on `invoices`. */
export type DuplicateKey = {
  file_hash: string;
  vendor_normalised: string | null;
  invoice_number_normalised: string | null;
  invoice_date: string | null; // ISO yyyy-mm-dd
  grand_total_pence: number | null;
};

export function duplicateKey(inv: Invoice, fileHash: string): DuplicateKey {
  const d = parseUkDate(inv.invoice_date.value);
  return {
    file_hash: fileHash,
    vendor_normalised: normaliseVendor(inv.vendor_name.value),
    invoice_number_normalised: normaliseInvoiceNumber(inv.invoice_number.value),
    invoice_date: d ? new Date(d.time).toISOString().slice(0, 10) : null,
    grand_total_pence: inv.grand_total.value === null ? null : toPence(inv.grand_total.value),
  };
}

export type ExistingInvoice = DuplicateKey & {
  id: number;
  invoice_number: string | null;
  status: string;
};

export type DuplicateMatch = {
  layer: 1 | 2 | 3;
  reason: string;
  match: ExistingInvoice;
};

const daysApart = (a: string, b: string) =>
  Math.abs(Date.parse(a) - Date.parse(b)) / DAY_MS;

/** Returns the strongest match among existing invoices, or null. */
export function findDuplicate(key: DuplicateKey, existing: ExistingInvoice[]): DuplicateMatch | null {
  const hash = existing.find((e) => e.file_hash === key.file_hash);
  if (hash) {
    return { layer: 1, reason: `This exact file was already uploaded as invoice #${hash.id}.`, match: hash };
  }

  if (key.vendor_normalised === null) return null; // layers 2 and 3 need a vendor
  const sameVendor = existing.filter((e) => e.vendor_normalised === key.vendor_normalised);

  if (key.invoice_number_normalised !== null) {
    const num = sameVendor.find((e) => e.invoice_number_normalised === key.invoice_number_normalised);
    if (num) {
      return {
        layer: 2,
        reason: `Same supplier and invoice number as invoice #${num.id} (${num.invoice_number ?? num.invoice_number_normalised}).`,
        match: num,
      };
    }
  }

  if (key.grand_total_pence !== null && key.invoice_date !== null) {
    const fuzzy = sameVendor.find(
      (e) =>
        e.grand_total_pence === key.grand_total_pence &&
        e.invoice_date !== null &&
        daysApart(e.invoice_date, key.invoice_date!) <= FUZZY_WINDOW_DAYS,
    );
    if (fuzzy) {
      return {
        layer: 3,
        reason: `Same supplier and total as invoice #${fuzzy.id}, dated within ${FUZZY_WINDOW_DAYS} days. Possibly the same invoice re-numbered.`,
        match: fuzzy,
      };
    }
  }
  return null;
}

/** A duplicate is always red: paying twice is the failure this app exists to stop. */
export function duplicateFlag(d: DuplicateMatch): Flag {
  return {
    rule: "duplicate",
    severity: "red",
    message: `Possible duplicate (layer ${d.layer}): ${d.reason}`,
    evidence: [],
  };
}
