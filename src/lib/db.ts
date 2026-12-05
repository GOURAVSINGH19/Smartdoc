import { PrismaNeon } from "@prisma/adapter-neon";
import { Prisma, PrismaClient, type InvoiceStatus } from "@/generated/prisma/client";
import { FUZZY_WINDOW_DAYS, type DuplicateKey, type ExistingInvoice } from "./duplicates";
import type { Invoice } from "./schema";
import type { Flag } from "./validators";

// Server-only data access through Prisma (Neon adapter). Schema: prisma/schema.prisma.

export type { InvoiceStatus };

const DAY_MS = 24 * 60 * 60 * 1000;

// One client per server instance; reused across hot reloads in development.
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

/**
 * Invoices that could be duplicates of `key`: same file, or same vendor with
 * the same number, or the same total within the fuzzy date window.
 * findDuplicate() then decides which layer matched.
 * `excludeId` lets the approve-time recheck skip the invoice itself.
 */
export async function findDuplicateCandidates(
  key: DuplicateKey,
  excludeId: number | null = null,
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

  const rows = await db().invoice.findMany({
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

/** Status from the worst flag: any red (including a duplicate) means flagged. */
export function statusFor(flags: Flag[]): InvoiceStatus {
  return flags.some((f) => f.severity === "red") ? "flagged" : "needs_review";
}

/** Saves an extracted invoice with its "created" audit entry (one nested write). */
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
      // Flag evidence values are `unknown` in TypeScript but always JSON data.
      flags: flags as unknown as Prisma.InputJsonValue,
      duplicateOfId: args.duplicateOf,
      auditLog: { create: { action: "created", newValue: { status }, actor: args.actor } },
    },
    select: { id: true, status: true },
  });
}

/** Records a file the model could not read, so a clerk can key it in by hand. */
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
