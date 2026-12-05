import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { FlagCounts, formatIsoDate, formatPence, StatusPill } from "@/components/ui";
import { listInvoices } from "@/lib/db";

export const metadata: Metadata = { title: "Invoices" };

export default function InvoicesPage() {
  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[22px] leading-[29px]">Invoices</h1>
          <p className="mt-1.5 text-[14px] leading-[21px] text-muted">Flagged and manual-entry invoices are listed first. The export holds approved invoices only.</p>
        </div>
        <div className="flex gap-2">
          <a href="/api/export" className="btn btn-secondary" download>
            Export approved (CSV)
          </a>
          <Link href="/" className="btn btn-primary">
            Upload invoice
          </Link>
        </div>
      </div>
      <Suspense fallback={<TableSkeleton />}>
        <InvoiceTable />
      </Suspense>
    </div>
  );
}

async function InvoiceTable() {
  const invoices = await listInvoices();
  if (invoices.length === 0) {
    return (
      <div className="card enter mt-6 flex flex-col items-center gap-3 px-6 py-16 text-center">
        <p className="text-[14px] leading-[21px] text-title">No invoices yet</p>
        <p className="text-muted">Upload one to see it here.</p>
        <Link href="/" className="btn btn-secondary mt-1">
          Upload invoice
        </Link>
      </div>
    );
  }

  return (
    <div className="card enter mt-6 overflow-x-auto">
      <table className="w-full min-w-[760px] text-left">
        <caption className="sr-only">Invoices, flagged first</caption>
        <thead>
          <tr className="mono-label">
            <th scope="col" className="px-5 py-3 font-normal">#</th>
            <th scope="col" className="px-3 py-3 font-normal">Supplier</th>
            <th scope="col" className="px-3 py-3 font-normal">Invoice no.</th>
            <th scope="col" className="px-3 py-3 font-normal">Date</th>
            <th scope="col" className="px-3 py-3 text-right font-normal">Total</th>
            <th scope="col" className="px-3 py-3 font-normal">Status</th>
            <th scope="col" className="px-5 py-3 font-normal">Checks</th>
          </tr>
        </thead>
        <tbody>
          {invoices.map((inv) => (
            <tr key={inv.id} className="group relative shadow-[inset_0_1px_0_var(--line)] transition-colors duration-150 hover:bg-[var(--fill-1)]">
              <td className="px-5 py-3.5 font-mono text-[12px] text-subtle">{inv.id}</td>
              <td className="px-3 py-3.5">
                <Link href={`/invoices/${inv.id}`} className="text-title after:absolute after:inset-0 after:content-['']">
                  {inv.vendorName ?? inv.fileName ?? "Unreadable file"}
                </Link>
                {inv.documentType === "credit_note" && <span className="pill pill-amber ml-2">Credit note</span>}
              </td>
              <td className="px-3 py-3.5 font-mono text-[12px] text-strong">{inv.invoiceNumber ?? "—"}</td>
              <td className="px-3 py-3.5 text-muted">{formatIsoDate(inv.invoiceDate)}</td>
              <td className="px-3 py-3.5 text-right tabular-nums text-strong">{formatPence(inv.grandTotalPence)}</td>
              <td className="px-3 py-3.5">
                <StatusPill status={inv.status} />
              </td>
              <td className="px-5 py-3.5">
                <span className="flex flex-wrap items-center gap-1.5">
                  {inv.duplicateOfId !== null && <span className="pill pill-red">Duplicate of #{inv.duplicateOfId}</span>}
                  {inv.status !== "manual_entry" && <FlagCounts red={inv.red} amber={inv.amber} />}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function TableSkeleton() {
  return (
    <div className="card mt-6 flex flex-col gap-3 px-5 py-5" aria-busy="true" aria-label="Loading invoices">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="h-5 animate-pulse rounded-full bg-[var(--fill-2)]" style={{ width: `${90 - i * 12}%` }} />
      ))}
    </div>
  );
}
