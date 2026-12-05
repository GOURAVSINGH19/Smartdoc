import type { InvoiceStatus } from "@/lib/db";

export const STATUS_LABEL: Record<InvoiceStatus, string> = {
  needs_review: "Needs review",
  flagged: "Flagged",
  approved: "Approved",
  manual_entry: "Manual entry",
  rejected: "Rejected",
};

const STATUS_CLASS: Record<InvoiceStatus, string> = {
  needs_review: "pill-blue",
  flagged: "pill-red",
  approved: "pill-green",
  manual_entry: "pill-amber",
  rejected: "",
};

export function StatusPill({ status }: { status: InvoiceStatus }) {
  return (
    <span className={`pill ${STATUS_CLASS[status]}`}>
      <Dot />
      {STATUS_LABEL[status]}
    </span>
  );
}

export function FlagCounts({ red, amber }: { red: number; amber: number }) {
  if (red === 0 && amber === 0) return <span className="text-subtle">No flags</span>;
  return (
    <span className="inline-flex flex-wrap gap-1.5">
      {red > 0 && <span className="pill pill-red">{red} red</span>}
      {amber > 0 && <span className="pill pill-amber">{amber} amber</span>}
    </span>
  );
}

export function Dot() {
  return <span aria-hidden className="size-1.5 rounded-full bg-current" />;
}

export function formatPence(pence: number | null): string {
  if (pence === null) return "—";
  return new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" }).format(pence / 100);
}

export function formatAmount(value: number | null, currency: string | null): string {
  if (value === null) return "—";
  const code = currency && /^[A-Z]{3}$/.test(currency) ? currency : "GBP";
  try {
    return new Intl.NumberFormat("en-GB", { style: "currency", currency: code }).format(value);
  } catch {
    return value.toFixed(2);
  }
}

export function formatIsoDate(iso: string | null): string {
  if (!iso) return "—";
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function formatDateTime(d: Date): string {
  return d.toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" });
}
