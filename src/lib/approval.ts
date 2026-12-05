import type { Field, Invoice } from "./schema";
import type { Flag, RuleId } from "./validators";


const OVERRIDABLE: ReadonlySet<RuleId> = new Set(["evidence", "source_match", "hidden_text"]);

export const MIN_REASON_LENGTH = 10;

export function duplicateLayer(flag: Flag): number | null {
  if (flag.rule !== "duplicate") return null;
  const m = flag.message.match(/\(layer (\d)\)/);
  return m ? Number(m[1]) : null;
}

export function isOverridable(flag: Flag): boolean {
  if (flag.severity !== "red") return false;
  if (flag.rule === "duplicate") return duplicateLayer(flag) === 3;
  return OVERRIDABLE.has(flag.rule);
}

export type ApprovalCheck = {
  hardBlocks: Flag[];
  overridable: Flag[];
  ambers: Flag[];
  needsSecondApprover: boolean;
};

export function approvalCheck(flags: Flag[]): ApprovalCheck {
  const red = flags.filter((f) => f.severity === "red");
  return {
    hardBlocks: red.filter((f) => !isOverridable(f)),
    overridable: red.filter(isOverridable),
    ambers: flags.filter((f) => f.severity === "amber"),
    needsSecondApprover: flags.some((f) => f.rule === "approval_threshold"),
  };
}

export type ApprovalRequest = {
  actor: string;
  reason: string;
  checkedAmbers: boolean;
  /** Who gave the first approval since the invoice was last edited, if anyone. */
  firstApprovedBy: string | null;
};

export type ApprovalDecision =
  | { ok: false; error: string }
  | { ok: true; outcome: "approved" | "first_approval" };

export function decideApproval(flags: Flag[], req: ApprovalRequest): ApprovalDecision {
  const check = approvalCheck(flags);
  if (check.hardBlocks.length > 0) {
    return {
      ok: false,
      error: `Can't approve: ${check.hardBlocks.length === 1 ? "1 problem needs" : `${check.hardBlocks.length} problems need`} fixing first.`,
    };
  }
  if (check.overridable.length > 0 && req.reason.trim().length < MIN_REASON_LENGTH) {
    return {
      ok: false,
      error: `Write a reason (at least ${MIN_REASON_LENGTH} characters) for approving despite the values that couldn't be confirmed from the file.`,
    };
  }
  if (check.ambers.length > 0 && !req.checkedAmbers) {
    return { ok: false, error: "Confirm you've checked the items marked Check." };
  }
  if (check.needsSecondApprover) {
    if (req.firstApprovedBy === null) return { ok: true, outcome: "first_approval" };
    if (req.firstApprovedBy === req.actor) {
      return { ok: false, error: `You gave the first approval. A different person must give the second.` };
    }
  }
  return { ok: true, outcome: "approved" };
}

// ---------- Editing ----------

const TOP_TEXT = ["vendor_name", "vendor_address", "vendor_vat_number", "invoice_number", "invoice_date", "due_date", "po_number", "currency"] as const;
const TOP_NUMBER = ["subtotal", "vat_total", "grand_total"] as const;
const LINE_TEXT = ["description"] as const;
const LINE_NUMBER = ["quantity", "unit_price", "line_total", "vat_rate"] as const;

export type EditTarget =
  | { kind: "top"; key: (typeof TOP_TEXT)[number] | (typeof TOP_NUMBER)[number]; numeric: boolean }
  | { kind: "line"; index: number; key: (typeof LINE_TEXT)[number] | (typeof LINE_NUMBER)[number]; numeric: boolean };

export function parseEditPath(path: string, lineCount: number): EditTarget | null {
  if ((TOP_TEXT as readonly string[]).includes(path)) return { kind: "top", key: path as (typeof TOP_TEXT)[number], numeric: false };
  if ((TOP_NUMBER as readonly string[]).includes(path)) return { kind: "top", key: path as (typeof TOP_NUMBER)[number], numeric: true };
  const m = path.match(/^line_items\[(\d+)\]\.(\w+)$/);
  if (!m) return null;
  const index = Number(m[1]);
  if (index >= lineCount) return null;
  if ((LINE_TEXT as readonly string[]).includes(m[2])) return { kind: "line", index, key: "description", numeric: false };
  if ((LINE_NUMBER as readonly string[]).includes(m[2])) return { kind: "line", index, key: m[2] as (typeof LINE_NUMBER)[number], numeric: true };
  return null;
}

/** Parses what a clerk typed. Empty means "not on the invoice" (null). */
export function parseEditValue(raw: string, numeric: boolean): { ok: true; value: string | number | null } | { ok: false; error: string } {
  const t = raw.trim();
  if (t === "") return { ok: true, value: null };
  if (!numeric) return { ok: true, value: t.slice(0, 500) };
  const cleaned = t.replace(/^(-)?\s*[£$€]/, "$1").replace(/[,\s%]/g, "");
  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) return { ok: false, error: `"${t}" is not a number.` };
  return { ok: true, value: Number(cleaned) };
}

/** Returns a new invoice with the value replaced and the path marked as checked by a person. */
export function applyEdit(inv: Invoice, target: EditTarget, path: string, value: string | number | null): { invoice: Invoice; oldValue: unknown } {
  const next: Invoice = structuredClone(inv);
  let field: Field<unknown>;
  if (target.kind === "top") field = next[target.key] as Field<unknown>;
  else field = next.line_items[target.index][target.key] as Field<unknown>;
  const oldValue = field.value;
  field.value = value;
  next.edited = [...new Set([...(next.edited ?? []), path])];
  return { invoice: next, oldValue };
}
