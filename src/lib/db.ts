import { connection } from "next/server";
import { PrismaNeon } from "@prisma/adapter-neon";
import { Prisma, PrismaClient, type InvoiceStatus } from "@/generated/prisma/client";
import { applyEdit, decideApproval, parseEditPath, parseEditValue } from "./approval";
import {
  duplicateFlag,
  duplicateKey,
  findDuplicate,
  FUZZY_WINDOW_DAYS,
  type DuplicateKey,
  type ExistingInvoice,
} from "./duplicates";
import type { Invoice } from "./schema";
import { validateInvoice, type Flag } from "./validators";

export type { InvoiceStatus };

const DAY_MS = 24 * 60 * 60 * 1000;

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };
function db(): PrismaClient {
  if (globalForPrisma.prisma) return globalForPrisma.prisma;
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is not set");
  const client = new PrismaClient({ adapter: new PrismaNeon({ connectionString }) });
  if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = client;
  return client;
}

const toDate = (iso: string | null) => (iso ? new Date(`${iso}T00:00:00Z`) : null);
const toIso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

export function warmUpDatabase(): void {
  db().$queryRaw`SELECT 1`.catch(() => {});
}

type Client = PrismaClient | Prisma.TransactionClient;

export async function findDuplicateCandidates(
  key: DuplicateKey,
  excludeId: number | null = null,
  client: Client = db(),
): Promise<ExistingInvoice[]> {
  const date = toDate(key.invoice_date);
  const sameVendor = key.vendor_normalised
    ? [
        ...(key.invoice_number_normalised
          ? [{ vendorNormalised: key.vendor_normalised, invoiceNumberNormalised: key.invoice_number_normalised }]
          : []),
        ...(key.grand_total_pence !== null && date
          ? [{
              vendorNormalised: key.vendor_normalised,
              grandTotalPence: key.grand_total_pence,
              invoiceDate: {
                gte: new Date(date.getTime() - FUZZY_WINDOW_DAYS * DAY_MS),
                lte: new Date(date.getTime() + FUZZY_WINDOW_DAYS * DAY_MS),
              },
            }]
          : []),
      ]
    : [];

  const rows = await client.invoice.findMany({
    where: {
      ...(excludeId !== null && { id: { not: excludeId } }),
      OR: [{ fileHash: key.file_hash }, ...sameVendor],
    },
    orderBy: { id: "asc" },
    select: {
      id: true,
      fileHash: true,
      vendorNormalised: true,
      invoiceNumberNormalised: true,
      invoiceNumber: true,
      invoiceDate: true,
      grandTotalPence: true,
      status: true,
    },
  });

  return rows.map((r) => ({
    id: r.id,
    file_hash: r.fileHash,
    vendor_normalised: r.vendorNormalised,
    invoice_number_normalised: r.invoiceNumberNormalised,
    invoice_number: r.invoiceNumber,
    invoice_date: toIso(r.invoiceDate),
    grand_total_pence: r.grandTotalPence,
    status: r.status,
  }));
}

export function statusFor(flags: Flag[]): InvoiceStatus {
  return flags.some((f) => f.severity === "red") ? "flagged" : "needs_review";
}

export async function saveInvoice(args: {
  key: DuplicateKey;
  fileName: string;
  invoice: Invoice;
  flags: Flag[];
  duplicateOf: number | null;
  actor: string;
}): Promise<{ id: number; status: InvoiceStatus }> {
  const { key, invoice, flags } = args;
  const status = statusFor(flags);
  return db().invoice.create({
    data: {
      fileHash: key.file_hash,
      fileName: args.fileName,
      documentType: invoice.document_type,
      vendorName: invoice.vendor_name.value,
      vendorNormalised: key.vendor_normalised,
      invoiceNumber: invoice.invoice_number.value,
      invoiceNumberNormalised: key.invoice_number_normalised,
      invoiceDate: toDate(key.invoice_date),
      grandTotalPence: key.grand_total_pence,
      status,
      extracted: invoice,
      flags: flags as unknown as Prisma.InputJsonValue,
      duplicateOfId: args.duplicateOf,
      auditLog: { create: { action: "created", newValue: { status }, actor: args.actor } },
    },
    select: { id: true, status: true },
  });
}

export type InvoiceSummary = {
  id: number;
  fileName: string | null;
  documentType: string | null;
  vendorName: string | null;
  invoiceNumber: string | null;
  invoiceDate: string | null;
  grandTotalPence: number | null;
  status: InvoiceStatus;
  red: number;
  amber: number;
  duplicateOfId: number | null;
  createdAt: Date;
};

const countFlags = (flags: unknown) => {
  const list = Array.isArray(flags) ? (flags as Flag[]) : [];
  return {
    red: list.filter((f) => f.severity === "red").length,
    amber: list.filter((f) => f.severity === "amber").length,
  };
};

const STATUS_ORDER: Record<InvoiceStatus, number> = { flagged: 0, manual_entry: 1, needs_review: 2, approved: 3, rejected: 4 };

export async function listInvoices(): Promise<InvoiceSummary[]> {
  await connection();
  const rows = await db().invoice.findMany({
    orderBy: { id: "desc" },
    take: 500,
    select: {
      id: true, fileName: true, documentType: true, vendorName: true, invoiceNumber: true,
      invoiceDate: true, grandTotalPence: true, status: true, flags: true, duplicateOfId: true, createdAt: true,
    },
  });
  return rows
    .map(({ flags, invoiceDate, ...r }) => ({ ...r, invoiceDate: toIso(invoiceDate), ...countFlags(flags) }))
    .sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status]);
}

export type AuditEntry = {
  id: number;
  action: string;
  field: string | null;
  oldValue: unknown;
  newValue: unknown;
  actor: string;
  at: Date;
};

export type InvoiceDetail = InvoiceSummary & {
  extracted: Invoice | null;
  flags: Flag[];
  approvedBy: string | null;
  approvedAt: Date | null;
  manualEntryError: string | null;
  /** Who gave the first of two approvals since the last edit, if anyone. */
  firstApprovedBy: string | null;
  rejectedReason: string | null;
  history: AuditEntry[];
};

/** A first approval counts only if no value was edited after it. */
export function pendingFirstApproval(history: { action: string; actor: string }[]): string | null {
  let first: string | null = null;
  for (const h of history) {
    if (h.action === "first_approval") first = h.actor;
    else if (h.action === "edited") first = null;
  }
  return first;
}

export async function getInvoice(id: number): Promise<InvoiceDetail | null> {
  await connection();
  const row = await db().invoice.findUnique({
    where: { id },
    include: { auditLog: { orderBy: { id: "asc" } } },
  });
  if (!row) return null;
  const flags = Array.isArray(row.flags) ? (row.flags as unknown as Flag[]) : [];
  const created = row.auditLog.find((h) => h.action === "created")?.newValue as { error?: string } | null | undefined;
  const rejected = row.auditLog.findLast((h) => h.action === "rejected")?.newValue as { reason?: string } | null | undefined;
  return {
    id: row.id,
    fileName: row.fileName,
    documentType: row.documentType,
    vendorName: row.vendorName,
    invoiceNumber: row.invoiceNumber,
    invoiceDate: toIso(row.invoiceDate),
    grandTotalPence: row.grandTotalPence,
    status: row.status,
    duplicateOfId: row.duplicateOfId,
    createdAt: row.createdAt,
    ...countFlags(flags),
    flags,
    extracted: (row.extracted as unknown as Invoice | null) ?? null,
    approvedBy: row.approvedBy,
    approvedAt: row.approvedAt,
    manualEntryError: row.status === "manual_entry" ? (created?.error ?? null) : null,
    firstApprovedBy: row.status === "approved" ? null : pendingFirstApproval(row.auditLog),
    rejectedReason: row.status === "rejected" ? (rejected?.reason ?? null) : null,
    history: row.auditLog.map((h) => ({
      id: h.id, action: h.action, field: h.field, oldValue: h.oldValue, newValue: h.newValue, actor: h.actor, at: h.at,
    })),
  };
}

export async function saveManualEntry(args: {
  fileHash: string;
  fileName: string;
  error: string;
  actor: string;
}): Promise<{ id: number }> {
  return db().invoice.create({
    data: {
      fileHash: args.fileHash,
      fileName: args.fileName,
      status: "manual_entry",
      auditLog: {
        create: { action: "created", newValue: { status: "manual_entry", error: args.error }, actor: args.actor },
      },
    },
    select: { id: true },
  });
}

// ---------- Clerk decisions ----------

export type ActionResult = { ok: true; message: string } | { ok: false; error: string };

const fail = (error: string): ActionResult => ({ ok: false, error });

/**
 * Runs `fn` in a transaction that holds a lock for the supplier and the invoice row,
 * so two clerks can't approve the same invoice (or two copies of it) at the same time.
 */
async function withInvoiceLock<T>(id: number, fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  return db().$transaction(
    async (tx) => {
      const head = await tx.invoice.findUnique({ where: { id }, select: { vendorNormalised: true } });
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${head?.vendorNormalised ?? `invoice:${id}`}))`;
      await tx.$queryRaw`SELECT id FROM invoices WHERE id = ${id} FOR UPDATE`;
      return fn(tx);
    },
    { maxWait: 10_000, timeout: 20_000 },
  );
}

/**
 * Duplicate check used after upload. It compares against invoices uploaded earlier and any
 * already-approved invoice, ignoring rejected ones, so the original of a pair isn't blocked
 * by the later copy.
 */
async function recheckDuplicate(tx: Prisma.TransactionClient, inv: Invoice, fileHash: string, selfId: number) {
  const key = duplicateKey(inv, fileHash);
  const candidates = (await findDuplicateCandidates(key, selfId, tx)).filter(
    (c) => c.status !== "rejected" && (c.id < selfId || c.status === "approved"),
  );
  return { key, match: findDuplicate(key, candidates) };
}

export async function editInvoiceField(id: number, path: string, raw: string, actor: string): Promise<ActionResult> {
  return withInvoiceLock(id, async (tx) => {
    const row = await tx.invoice.findUnique({ where: { id } });
    if (!row || !row.extracted) return fail("Invoice not found.");
    if (row.status === "approved" || row.status === "rejected") return fail(`This invoice is ${row.status}; it can't be edited.`);

    const inv = row.extracted as unknown as Invoice;
    const target = parseEditPath(path, inv.line_items.length);
    if (!target) return fail("That field can't be edited.");
    const parsed = parseEditValue(raw, target.numeric);
    if (!parsed.ok) return fail(parsed.error);

    const { invoice, oldValue } = applyEdit(inv, target, path, parsed.value);
    const flags = validateInvoice(invoice);
    const { key, match } = await recheckDuplicate(tx, invoice, row.fileHash, id);
    if (match) flags.unshift(duplicateFlag(match));
    const status = statusFor(flags);

    await tx.invoice.update({
      where: { id },
      data: {
        extracted: invoice as unknown as Prisma.InputJsonValue,
        flags: flags as unknown as Prisma.InputJsonValue,
        status,
        vendorName: invoice.vendor_name.value,
        vendorNormalised: key.vendor_normalised,
        invoiceNumber: invoice.invoice_number.value,
        invoiceNumberNormalised: key.invoice_number_normalised,
        invoiceDate: toDate(key.invoice_date),
        grandTotalPence: key.grand_total_pence,
        duplicateOfId: match?.match.id ?? null,
        auditLog: {
          create: {
            action: "edited",
            field: path,
            oldValue: (oldValue ?? Prisma.JsonNull) as Prisma.InputJsonValue,
            newValue: (parsed.value ?? Prisma.JsonNull) as Prisma.InputJsonValue,
            actor,
          },
        },
      },
    });
    return { ok: true, message: "Saved. Checks re-run." };
  });
}

export async function approveInvoice(
  id: number,
  args: { actor: string; reason: string; checkedAmbers: boolean },
): Promise<ActionResult> {
  return withInvoiceLock(id, async (tx) => {
    const row = await tx.invoice.findUnique({ where: { id }, include: { auditLog: { orderBy: { id: "asc" } } } });
    if (!row) return fail("Invoice not found.");
    if (row.status === "approved") return fail("This invoice is already approved.");
    if (row.status === "rejected") return fail("This invoice was rejected.");
    if (row.status === "manual_entry" || !row.extracted) return fail("Nothing was extracted from this file; key it in by hand.");

    const inv = row.extracted as unknown as Invoice;
    // Re-run every check now: data may have changed since upload, and another clerk may
    // have approved a copy of this invoice in the meantime.
    const flags = validateInvoice(inv);
    const { match } = await recheckDuplicate(tx, inv, row.fileHash, id);
    if (match) flags.unshift(duplicateFlag(match));
    if (match?.match.status === "approved") {
      return fail(`Invoice #${match.match.id} from this supplier is already approved: ${match.reason}`);
    }

    const decision = decideApproval(flags, {
      actor: args.actor,
      reason: args.reason,
      checkedAmbers: args.checkedAmbers,
      firstApprovedBy: pendingFirstApproval(row.auditLog),
    });
    if (!decision.ok) return decision;

    const snapshot = {
      reason: args.reason.trim() || null,
      flags: flags.map((f) => ({ rule: f.rule, severity: f.severity })),
    };
    if (decision.outcome === "first_approval") {
      await tx.auditLog.create({ data: { invoiceId: id, action: "first_approval", newValue: snapshot, actor: args.actor } });
      return { ok: true, message: "First approval recorded. A second person must now approve it." };
    }
    await tx.invoice.update({
      where: { id },
      data: {
        status: "approved",
        approvedBy: args.actor,
        approvedAt: new Date(),
        auditLog: { create: { action: "approved", newValue: snapshot, actor: args.actor } },
      },
    });
    return { ok: true, message: "Approved. It will be in the next payment export." };
  });
}

export async function rejectInvoice(id: number, reason: string, actor: string): Promise<ActionResult> {
  if (reason.trim().length < 3) return fail("Say why it's being rejected.");
  return withInvoiceLock(id, async (tx) => {
    const row = await tx.invoice.findUnique({ where: { id }, select: { status: true } });
    if (!row) return fail("Invoice not found.");
    if (row.status === "approved") return fail("This invoice is already approved.");
    if (row.status === "rejected") return fail("This invoice is already rejected.");
    await tx.invoice.update({
      where: { id },
      data: {
        status: "rejected",
        auditLog: { create: { action: "rejected", oldValue: { status: row.status }, newValue: { reason: reason.trim().slice(0, 500) }, actor } },
      },
    });
    return { ok: true, message: "Rejected. It won't be paid." };
  });
}

export type ExportRow = {
  id: number;
  invoice: Invoice;
  approvedBy: string | null;
  approvedAt: Date | null;
};

export async function listApproved(): Promise<ExportRow[]> {
  const rows = await db().invoice.findMany({
    where: { status: "approved" },
    orderBy: { approvedAt: "asc" },
    select: { id: true, extracted: true, approvedBy: true, approvedAt: true },
  });
  return rows
    .filter((r) => r.extracted)
    .map((r) => ({ id: r.id, invoice: r.extracted as unknown as Invoice, approvedBy: r.approvedBy, approvedAt: r.approvedAt }));
}
