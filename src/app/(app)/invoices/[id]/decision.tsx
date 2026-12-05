"use client";

import { useActionState, useId, useState, useTransition } from "react";
import { approve, editField, reject, type ActionResult } from "./actions";

/** A value the clerk can correct in place. Saving re-runs every check on the server. */
export function Editable(props: {
  invoiceId: number;
  path: string;
  label: string;
  raw: string | number | null;
  numeric?: boolean;
  canEdit: boolean;
  children: React.ReactNode;
}) {
  const { invoiceId, path, label, raw, numeric, canEdit, children } = props;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const errorId = useId();

  if (!canEdit) return <>{children}</>;

  if (!editing) {
    return (
      <span className="group/edit inline-flex max-w-full items-baseline gap-1.5">
        <span className="min-w-0">{children}</span>
        <button
          type="button"
          onClick={() => {
            setDraft(raw === null ? "" : String(raw));
            setError(null);
            setEditing(true);
          }}
          className="shrink-0 rounded-md px-1 text-[12px] text-subtle underline-offset-2 hover:text-accent hover:underline focus-visible:text-accent"
          aria-label={`Correct ${label}`}
        >
          Edit
        </button>
      </span>
    );
  }

  const save = () =>
    start(async () => {
      const r = await editField(invoiceId, path, draft);
      if (r.ok) setEditing(false);
      else setError(r.error);
    });

  return (
    <span className="flex flex-col items-stretch gap-1 text-left">
      <span className="flex items-center gap-1.5">
        <input
          autoFocus
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") save();
            if (e.key === "Escape") setEditing(false);
          }}
          inputMode={numeric ? "decimal" : undefined}
          aria-label={label}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          placeholder="Empty if not printed"
          className="field !h-8 min-w-0 flex-1 !px-3 font-sans text-[13px]"
          disabled={pending}
        />
        <button type="button" onClick={save} disabled={pending} className="btn btn-primary !h-8 !px-3">
          {pending ? "Saving" : "Save"}
        </button>
        <button type="button" onClick={() => setEditing(false)} disabled={pending} className="btn btn-ghost !h-8 !px-2">
          Cancel
        </button>
      </span>
      {error && (
        <span id={errorId} role="alert" className="text-[12px] text-danger">
          {error}
        </span>
      )}
    </span>
  );
}

export type DecisionProps = {
  invoiceId: number;
  status: "needs_review" | "flagged" | "approved" | "manual_entry" | "rejected";
  hardBlocks: string[];
  overridable: string[];
  amberCount: number;
  needsSecondApprover: boolean;
  firstApprovedBy: string | null;
  approvedBy: string | null;
  approvedAt: string | null;
  rejectedReason: string | null;
};

export function DecisionPanel(p: DecisionProps) {
  const [approveState, approveAction, approving] = useActionState<ActionResult | null, FormData>(approve.bind(null, p.invoiceId), null);
  const [rejectState, rejectAction, rejecting] = useActionState<ActionResult | null, FormData>(reject.bind(null, p.invoiceId), null);
  const [rejectOpen, setRejectOpen] = useState(false);

  if (p.status === "approved") {
    return (
      <section className="card px-5 py-4" aria-labelledby="decision-title">
        <h2 id="decision-title" className="text-[15px] leading-[22px] text-success">✓ Approved</h2>
        <p className="mt-1 text-muted">
          By {p.approvedBy ?? "unknown"}
          {p.approvedAt && <> on {p.approvedAt}</>}. Included in the CSV export.
        </p>
        <a href="/api/export" className="btn btn-secondary mt-3 w-full">Download approved invoices (CSV)</a>
      </section>
    );
  }
  if (p.status === "rejected") {
    return (
      <section className="card px-5 py-4" aria-labelledby="decision-title">
        <h2 id="decision-title" className="text-[15px] leading-[22px] text-title">Rejected</h2>
        <p className="mt-1 text-muted">{p.rejectedReason ?? "No reason recorded."} It won&apos;t be paid.</p>
      </section>
    );
  }

  const blocked = p.hardBlocks.length > 0;
  const message = approveState ?? rejectState;

  return (
    <section className="card px-5 py-4" aria-labelledby="decision-title">
      <h2 id="decision-title" className="text-[15px] leading-[22px] text-title">Decision</h2>

      {blocked ? (
        <div className="mt-2 text-muted">
          <p>Approval is blocked until these are fixed:</p>
          <ul className="mt-1 list-disc pl-5 text-strong">
            {p.hardBlocks.map((b) => <li key={b}>{b}</li>)}
          </ul>
          <p className="mt-2">Correct a misread value with <span className="text-strong">Edit</span>. If the invoice itself is wrong, reject it and contact the supplier.</p>
        </div>
      ) : (
        <form action={approveAction} className="mt-2 flex flex-col gap-3">
          {p.overridable.length > 0 && (
            <label className="flex flex-col gap-1.5">
              <span className="text-strong">
                Not confirmed from the file: {p.overridable.join(", ").toLowerCase()}. Say what you checked:
              </span>
              <textarea name="reason" required minLength={10} rows={2} className="field !h-auto !rounded-xl !py-2" placeholder="e.g. Compared every value with the paper copy" />
            </label>
          )}
          {p.amberCount > 0 && (
            <label className="flex items-start gap-2 text-strong">
              <input type="checkbox" name="checked" required className="mt-0.5 size-4 accent-[var(--accent)]" />
              <span>I&apos;ve checked the {p.amberCount === 1 ? "item" : `${p.amberCount} items`} marked Check.</span>
            </label>
          )}
          {p.needsSecondApprover && (
            <p className="text-muted">
              {p.firstApprovedBy
                ? <>First approved by <span className="text-strong">{p.firstApprovedBy}</span>. A different person must give the second approval.</>
                : "Over the limit: two different people must approve it."}
            </p>
          )}
          <button type="submit" disabled={approving} className="btn btn-primary w-full">
            {approving ? "Approving" : p.needsSecondApprover ? (p.firstApprovedBy ? "Give second approval" : "Give first approval") : "Approve for payment"}
          </button>
        </form>
      )}

      {rejectOpen ? (
        <form action={rejectAction} className="mt-3 flex flex-col gap-2">
          <label className="flex flex-col gap-1.5">
            <span className="text-strong">Why reject it?</span>
            <input name="reason" required minLength={3} className="field" placeholder="e.g. Duplicate of #12, credit note, wrong totals" />
          </label>
          <span className="flex gap-2">
            <button type="submit" disabled={rejecting} className="btn btn-secondary flex-1">{rejecting ? "Rejecting" : "Reject invoice"}</button>
            <button type="button" onClick={() => setRejectOpen(false)} className="btn btn-ghost">Cancel</button>
          </span>
        </form>
      ) : (
        <button type="button" onClick={() => setRejectOpen(true)} className="btn btn-ghost mt-2 w-full">Reject…</button>
      )}

      {message && (
        <p role={message.ok ? "status" : "alert"} className={`mt-3 ${message.ok ? "text-success" : "text-danger"}`}>
          {message.ok ? message.message : message.error}
        </p>
      )}
    </section>
  );
}
