import Link from "next/link";
import { formatAmount, formatDateTime, StatusPill } from "@/components/ui";
import type { InvoiceDetail } from "@/lib/db";
import type { Field, Invoice } from "@/lib/schema";
import type { Flag, RuleId, Severity } from "@/lib/validators";
import { approvalCheck } from "@/lib/approval";
import { DecisionPanel, Editable } from "./decision";

const FIELD_LABEL: Record<string, string> = {
  vendor_name: "Supplier name",
  vendor_address: "Supplier address",
  vendor_vat_number: "VAT number",
  invoice_number: "Invoice number",
  invoice_date: "Invoice date",
  due_date: "Due date",
  po_number: "PO number",
  currency: "Currency",
  subtotal: "Subtotal",
  vat_total: "VAT",
  grand_total: "Total",
};
const LINE_LABEL: Record<string, string> = {
  description: "description",
  quantity: "quantity",
  unit_price: "unit price",
  line_total: "total",
  vat_rate: "VAT rate",
};

export function fieldLabel(path: string): string {
  const line = path.match(/^line_items\[(\d+)\]\.(\w+)$/);
  if (line) return `Line ${Number(line[1]) + 1} ${LINE_LABEL[line[2]] ?? line[2]}`;
  return FIELD_LABEL[path] ?? path;
}

const RULE_TITLE: Record<RuleId, string> = {
  duplicate: "Possible duplicate",
  document_type: "Not a payable invoice",
  required_fields: "Required detail missing",
  line_total: "A line doesn't add up",
  subtotal: "Subtotal doesn't match the lines",
  grand_total: "Total doesn't add up",
  vat: "VAT doesn't match the rates",
  evidence: "Values not found on the document",
  source_match: "Values don't match their printed text",
  unverified_text: "Not checked against the file",
  hidden_text: "Hidden text in the file",
  credit_note_text: "Looks like a credit note",
  currency: "Not in pounds",
  date_format: "Date needs checking",
  due_date: "Due date is before the invoice date",
  approval_threshold: "Needs a second approver",
};

export const fieldId = (path: string) => `f-${path.replace(/[[\].]+/g, "-").replace(/-$/, "")}`;

type Problem = { key: string; rule: RuleId; severity: Severity; title: string; detail: string; fields: string[] };

const GROUPED: Partial<Record<RuleId, (n: number) => string>> = {
  evidence: (n) =>
    n === 1
      ? "This value's printed text wasn't found on the page it cites, so it may have been misread or invented. Compare it with the document."
      : `${n} values' printed text wasn't found on the pages they cite, so they may have been misread or invented. Compare them with the document.`,
  source_match: (n) =>
    n === 1
      ? "This value differs from the text it was read from, so it may have been altered. Compare it with the document."
      : `${n} values differ from the text they were read from, so they may have been altered. Compare them with the document.`,
};

function toProblems(flags: Flag[]): Problem[] {
  const problems: Problem[] = [];
  for (const [i, f] of flags.entries()) {
    if (GROUPED[f.rule]) continue;
    problems.push({
      key: `${f.rule}-${i}`,
      rule: f.rule,
      severity: f.severity,
      title: RULE_TITLE[f.rule] ?? f.rule,
      detail: f.message,
      fields: [...new Set(f.evidence.map((e) => e.field))],
    });
  }
  for (const [rule, detail] of Object.entries(GROUPED) as [RuleId, (n: number) => string][]) {
    const group = flags.filter((f) => f.rule === rule);
    if (group.length === 0) continue;
    const fields = [...new Set(group.flatMap((f) => f.evidence.map((e) => e.field)))];
    problems.push({ key: rule, rule, severity: "red", title: RULE_TITLE[rule], detail: detail(fields.length), fields });
  }
  const order = (p: Problem) => (p.rule === "duplicate" ? 0 : p.severity === "red" ? 1 : 2);
  return problems.sort((a, b) => order(a) - order(b));
}

function fieldSeverities(flags: Flag[]): Map<string, Severity> {
  const map = new Map<string, Severity>();
  for (const f of flags) {
    const field = f.evidence.at(-1)?.field;
    if (field && map.get(field) !== "red") map.set(field, f.severity);
  }
  return map;
}

export function ReviewView({ inv }: { inv: InvoiceDetail }) {
  const x = inv.extracted;
  return (
    <div className="enter">
      <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <h1 className="text-[22px] leading-[29px] break-words">{inv.vendorName ?? inv.fileName ?? "Unreadable file"}</h1>
          <p className="mt-1 text-muted">
            {inv.invoiceNumber ? <span className="font-mono text-[12px] text-strong">{inv.invoiceNumber}</span> : "No invoice number"}
            <span aria-hidden> · </span>
            {inv.fileName ?? "Unnamed file"}
            <span aria-hidden> · </span>
            uploaded {formatDateTime(inv.createdAt)}
          </p>
        </div>
        <StatusPill status={inv.status} />
      </header>

      {inv.status === "manual_entry" || !x ? <ManualEntry inv={inv} /> : <Extracted inv={inv} x={x} />}
      <History inv={inv} />
    </div>
  );
}

function Extracted({ inv, x }: { inv: InvoiceDetail; x: Invoice }) {
  const problems = toProblems(inv.flags);
  const sev = fieldSeverities(inv.flags);
  const money = (v: number | null) => formatAmount(v, x.currency.value);
  const canEdit = inv.status !== "approved" && inv.status !== "rejected";
  const ed = { invoiceId: inv.id, canEdit };

  return (
    <div className="mt-6 grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px] lg:grid-rows-[auto_auto_auto_1fr] lg:items-start">
      <div className="min-w-0 lg:col-start-1">
        <Verdict inv={inv} problems={problems} />
      </div>
      {problems.length > 0 && (
        <div className="order-1 min-w-0 lg:order-none lg:col-start-1">
          <Problems problems={problems} duplicateOfId={inv.duplicateOfId} />
        </div>
      )}
      <div className="order-2 min-w-0 lg:order-none lg:col-start-1">
        <LineItems x={x} sev={sev} money={money} ed={ed} />
      </div>
      <div className="order-3 min-w-0 lg:order-none lg:col-start-1">
        <Sources x={x} flags={inv.flags} />
      </div>

      <aside className="flex flex-col gap-4 lg:sticky lg:top-20 lg:col-start-2 lg:row-span-4 lg:row-start-1" aria-label="Invoice summary">
        <section className="card px-5 py-5">
          <p className="mono-label">Total to pay</p>
          <p id={fieldId("grand_total")} className={`mt-1 scroll-mt-24 rounded-lg text-[35px] leading-[40px] font-medium tabular-nums target:ring-1 target:ring-[var(--accent)] ${sev.get("grand_total") === "red" ? "text-danger" : "text-title"}`}>
            <Editable {...ed} path="grand_total" label="Total" raw={x.grand_total.value} numeric>
              {money(x.grand_total.value)}
            </Editable>
          </p>
          <dl className="mt-4 flex flex-col gap-0.5">
            <Fact label="Subtotal" path="subtotal" value={money(x.subtotal.value)} raw={x.subtotal.value} sev={sev} ed={ed} numeric />
            <Fact label="VAT" path="vat_total" value={money(x.vat_total.value)} raw={x.vat_total.value} sev={sev} ed={ed} numeric />
          </dl>
        </section>
        <section className="card px-5 py-4" aria-labelledby="details-title">
          <h2 id="details-title" className="sr-only">Details</h2>
          <dl className="flex flex-col gap-0.5">
            <Fact label="Invoice date" path="invoice_date" value={x.invoice_date.value} raw={x.invoice_date.value} sev={sev} ed={ed} required />
            <Fact label="Due date" path="due_date" value={x.due_date.value} raw={x.due_date.value} sev={sev} ed={ed} />
            <Fact label="Invoice no." path="invoice_number" value={x.invoice_number.value} raw={x.invoice_number.value} sev={sev} ed={ed} required mono />
            <Fact label="PO number" path="po_number" value={x.po_number.value} raw={x.po_number.value} sev={sev} ed={ed} mono />
            <div className="my-2 h-px bg-[var(--line)]" />
            <Fact label="Supplier" path="vendor_name" value={x.vendor_name.value} raw={x.vendor_name.value} sev={sev} ed={ed} required />
            <Fact label="Address" path="vendor_address" value={x.vendor_address.value} raw={x.vendor_address.value} sev={sev} ed={ed} />
            <Fact label="VAT number" path="vendor_vat_number" value={x.vendor_vat_number.value} raw={x.vendor_vat_number.value} sev={sev} ed={ed} mono />
            {x.currency.value && x.currency.value.toUpperCase() !== "GBP" && (
              <Fact label="Currency" path="currency" value={x.currency.value} raw={x.currency.value} sev={sev} ed={ed} />
            )}
          </dl>
        </section>
        <DecisionPanel {...decisionProps(inv)} />
      </aside>
    </div>
  );
}

function decisionProps(inv: InvoiceDetail) {
  const check = approvalCheck(inv.flags);
  const titles = (flags: Flag[]) => [...new Set(flags.map((f) => RULE_TITLE[f.rule] ?? f.rule))];
  return {
    invoiceId: inv.id,
    status: inv.status,
    hardBlocks: inv.status === "manual_entry" || !inv.extracted ? ["Nothing was extracted from the file"] : titles(check.hardBlocks),
    overridable: titles(check.overridable),
    amberCount: check.ambers.length,
    needsSecondApprover: check.needsSecondApprover,
    firstApprovedBy: inv.firstApprovedBy,
    approvedBy: inv.approvedBy,
    approvedAt: inv.approvedAt ? formatDateTime(inv.approvedAt) : null,
    rejectedReason: inv.rejectedReason,
  };
}

type Ed = { invoiceId: number; canEdit: boolean };

function Verdict({ inv, problems }: { inv: InvoiceDetail; problems: Problem[] }) {
  const red = problems.filter((p) => p.severity === "red").length;
  const amber = problems.length - red;
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

  let tone: "danger" | "warning" | "success";
  let title: string;
  let body: string;
  if (inv.duplicateOfId !== null) {
    tone = "danger";
    title = "Don't pay yet: this may already be in the system";
    const reason = problems.find((p) => p.rule === "duplicate")?.detail.replace(/^Possible duplicate \(layer \d\):\s*/, "");
    body = `${reason ?? `It matches invoice #${inv.duplicateOfId}.`} Check the two side by side before going any further.`;
  } else if (inv.documentType === "credit_note") {
    tone = "danger";
    title = "This is a credit note, not a bill";
    body = "It reduces what is owed and can't be approved as a payment.";
  } else if (red > 0) {
    tone = "danger";
    title = `${plural(red, "problem")} to fix before approving`;
    body = amber > 0 ? `Plus ${plural(amber, "thing")} to check. Each one links to the value it's about.` : "Each one links to the value it's about.";
  } else if (amber > 0) {
    tone = "warning";
    title = `${plural(amber, "thing")} to check`;
    body = "Nothing is wrong with the maths, but a person should confirm these.";
  } else {
    tone = "success";
    title = "No problems found";
    body = "All checks passed. Glance over the lines and totals against the document, then approve.";
  }

  const styles = {
    danger: ["bg-[var(--danger-soft)]", "text-danger", "!"],
    warning: ["bg-[var(--warning-soft)]", "text-warning", "?"],
    success: ["bg-[var(--success-soft)]", "text-success", "✓"],
  }[tone];

  return (
    <section className={`flex items-start gap-4 rounded-2xl px-5 py-4 ${styles[0]}`} aria-labelledby="verdict-title" role={tone === "danger" ? "alert" : undefined}>
      <span aria-hidden className={`mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-[var(--fill-4)] text-[14px] font-medium ${styles[1]}`}>
        {styles[2]}
      </span>
      <div className="min-w-0 flex-1">
        <h2 id="verdict-title" className={`text-[18px] leading-[23.4px] tracking-[-0.18px] ${styles[1]}`}>{title}</h2>
        <p className="mt-1 text-strong">{body}</p>
      </div>
      {inv.duplicateOfId !== null && (
        <Link href={`/invoices/${inv.duplicateOfId}`} className="btn btn-secondary shrink-0">
          Open #{inv.duplicateOfId}
        </Link>
      )}
    </section>
  );
}

function Problems({ problems, duplicateOfId }: { problems: Problem[]; duplicateOfId: number | null }) {
  const list = problems.filter((p) => !(p.rule === "duplicate" && duplicateOfId !== null));
  if (list.length === 0) return null;
  return (
    <section className="card px-2 py-2" aria-label="Problems">
      <ul>
        {list.map((p, i) => (
          <li key={p.key} className={`flex gap-3 rounded-xl px-3 py-3 ${i > 0 ? "shadow-[inset_0_1px_0_var(--line)]" : ""}`}>
            <span className={`pill mt-[-3px] w-[62px] shrink-0 justify-center ${p.severity === "red" ? "pill-red" : "pill-amber"}`}>
              {p.severity === "red" ? "Fix" : "Check"}
            </span>
            <div className="min-w-0">
              <p className="font-medium text-title">{p.title}</p>
              <p className="mt-0.5 text-muted">{p.detail}</p>
              {p.fields.length > 0 && (
                <p className="mt-2 flex flex-wrap gap-1.5">
                  {p.fields.map((f) => (
                    <a key={f} href={`#${fieldId(f)}`} className="inline-flex h-6 items-center rounded-full bg-[var(--fill-3)] px-2.5 text-[12px] font-medium text-strong transition-colors duration-150 hover:bg-[var(--fill-5)]">
                      {fieldLabel(f)} <span aria-hidden className="ml-1 text-subtle">↓</span>
                    </a>
                  ))}
                </p>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

const tint: Record<Severity, string> = {
  red: "bg-[var(--danger-soft)]",
  amber: "bg-[var(--warning-soft)]",
};

function Fact(props: {
  label: string;
  path: string;
  value: string | null;
  raw: string | number | null;
  sev: Map<string, Severity>;
  ed: Ed;
  required?: boolean;
  mono?: boolean;
  numeric?: boolean;
}) {
  const { label, path, value, raw, sev, ed, required, mono, numeric } = props;
  if (value === null && !required && !ed.canEdit) return null;
  const s = sev.get(path);
  return (
    <div id={fieldId(path)} className={`-mx-2 grid scroll-mt-24 grid-cols-[96px_minmax(0,1fr)] gap-3 rounded-lg px-2 py-1.5 target:ring-1 target:ring-[var(--accent)] ${s ? tint[s] : ""}`}>
      <dt className="text-muted">{label}</dt>
      <dd className={`min-w-0 break-words text-right ${mono ? "font-mono text-[12px]" : ""} ${value === null ? (required ? "text-danger" : "text-subtle") : "text-title"}`}>
        <Editable {...ed} path={path} label={label} raw={raw} numeric={numeric}>
          {value ?? (required ? "Missing" : "—")}
        </Editable>
        {s && <span className="sr-only"> ({s === "red" ? "problem" : "check"})</span>}
      </dd>
    </div>
  );
}

function LineItems({ x, sev, money, ed }: { x: Invoice; sev: Map<string, Severity>; money: (v: number | null) => string; ed: Ed }) {
  const cell = (i: number, key: keyof Invoice["line_items"][number], content: string, extra = "") => {
    const path = `line_items[${i}].${key}`;
    const s = sev.get(path);
    return (
      <td id={fieldId(path)} className={`scroll-mt-24 px-2 py-2.5 first:pl-3 last:pr-3 target:ring-1 target:ring-[var(--accent)] ${s ? tint[s] : ""} ${extra}`}>
        <Editable {...ed} path={path} label={fieldLabel(path)} raw={x.line_items[i][key].value} numeric={key !== "description"}>
          {content}
        </Editable>
        {s && <span className="sr-only"> ({s === "red" ? "problem" : "check"})</span>}
      </td>
    );
  };
  return (
    <section className="card px-3 py-3" aria-labelledby="lines-title">
      <h2 id="lines-title" className="px-2 pt-1 text-[15px] leading-[22px]">
        {x.line_items.length === 1 ? "1 line" : `${x.line_items.length} lines`}
      </h2>
      {x.line_items.length === 0 ? (
        <p className="px-2 py-2 text-subtle">No line items were found on this invoice.</p>
      ) : (
        <div className="mt-1 overflow-x-auto">
          <table className="w-full tabular-nums">
            <thead>
              <tr className="mono-label text-right">
                <th scope="col" className="px-2 py-2 pl-3 text-left font-normal">Item</th>
                <th scope="col" className="px-2 py-2 font-normal">Qty</th>
                <th scope="col" className="hidden px-2 py-2 font-normal sm:table-cell">Price</th>
                <th scope="col" className="hidden px-2 py-2 font-normal sm:table-cell">VAT</th>
                <th scope="col" className="px-2 py-2 pr-3 font-normal">Total</th>
              </tr>
            </thead>
            <tbody className="text-right text-title">
              {x.line_items.map((l, i) => (
                <tr key={i} className="shadow-[inset_0_1px_0_var(--line)]">
                  {cell(i, "description", l.description.value ?? "—", "text-left")}
                  {cell(i, "quantity", l.quantity.value === null ? "—" : String(l.quantity.value))}
                  {cell(i, "unit_price", money(l.unit_price.value), "hidden sm:table-cell")}
                  {cell(i, "vat_rate", l.vat_rate.value === null ? "—" : `${l.vat_rate.value}%`, "hidden text-muted sm:table-cell")}
                  {cell(i, "line_total", money(l.line_total.value))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

type SourceRow = { path: string; label: string; shown: string; f: Field<unknown> };
type SourceGroup = { title: string; rows: SourceRow[] };

const AMOUNT_KEYS = new Set(["unit_price", "line_total", "subtotal", "vat_total", "grand_total"]);

function sourceGroups(x: Invoice): SourceGroup[] {
  const shown = (key: string, v: unknown) =>
    AMOUNT_KEYS.has(key) && typeof v === "number" ? formatAmount(v, x.currency.value) : key === "vat_rate" ? `${v}%` : String(v);
  const row = (path: string, key: string, label: string, f: Field<unknown>): SourceRow => ({ path, label, shown: shown(key, f.value), f });
  const top = (keys: (keyof Invoice)[]) =>
    keys.map((k) => row(k, k, FIELD_LABEL[k] ?? k, x[k] as Field<unknown>));
  const groups: SourceGroup[] = [
    { title: "Supplier", rows: top(["vendor_name", "vendor_address", "vendor_vat_number"]) },
    { title: "Invoice", rows: top(["invoice_number", "invoice_date", "due_date", "po_number", "currency"]) },
    ...x.line_items.map((l, i) => ({
      title: `Line ${i + 1}`,
      rows: (["description", "quantity", "unit_price", "vat_rate", "line_total"] as const).map((k) => {
        const label = LINE_LABEL[k];
        return row(`line_items[${i}].${k}`, k, label[0].toUpperCase() + label.slice(1), l[k]);
      }),
    })),
    { title: "Totals", rows: top(["subtotal", "vat_total", "grand_total"]) },
  ];
  return groups
    .map((g) => ({ ...g, rows: g.rows.filter((r) => r.f.value !== null) }))
    .filter((g) => g.rows.length > 0);
}

function Sources({ x, flags }: { x: Invoice; flags: Flag[] }) {
  const groups = sourceGroups(x);
  const count = groups.reduce((n, g) => n + g.rows.length, 0);
  const notFound = new Set(flags.filter((f) => f.rule === "evidence").flatMap((f) => f.evidence.map((e) => e.field)));
  const pages = x.page_text.length;
  const multiPage = pages > 1;
  const hint = notFound.size > 0 ? `${notFound.size} of ${count} not found on the page` : `All ${count} found on the document`;

  return (
    <section className="card" aria-label="Where the values came from">
      <Disclosure title="Where each value came from" hint={hint}>
        <p className="mb-3 max-w-[560px] text-muted">
          Each value next to the exact text printed on the invoice. Code checked that the text really appears
          {multiPage ? " on the page shown" : ` on the document (${pages === 1 ? "1 page" : "no pages"})`}
          {textSourceNote(x)}
        </p>
        <div className="overflow-hidden rounded-xl shadow-[inset_0_0_0_1px_var(--line)]">
          <table className="w-full text-left">
            <thead>
              <tr className="mono-label bg-[var(--fill-1)]">
                <th scope="col" className="w-[30%] px-4 py-2.5 font-normal">Field</th>
                <th scope="col" className="hidden px-3 py-2.5 font-normal sm:table-cell">Value</th>
                <th scope="col" className="px-3 py-2.5 font-normal">Printed on invoice</th>
                <th scope="col" className="w-[1%] px-4 py-2.5 text-right font-normal whitespace-nowrap">{multiPage ? "Found on" : "Found"}</th>
              </tr>
            </thead>
            {groups.map((g) => (
              <tbody key={g.title}>
                <tr>
                  <th scope="rowgroup" colSpan={4} className="bg-[var(--stage)] px-4 pt-3 pb-1.5 text-[12px] leading-[14px] font-medium text-label shadow-[inset_0_1px_0_var(--line)]">
                    {g.title}
                  </th>
                </tr>
                {g.rows.map((r) => {
                  const missing = notFound.has(r.path) || !r.f.source_text;
                  return (
                    <tr key={r.path} className="align-top shadow-[inset_0_1px_0_var(--line)]">
                      <th scope="row" className="px-4 py-2.5 font-normal text-muted">{r.label}</th>
                      <td className="hidden px-3 py-2.5 break-words text-title sm:table-cell">{r.shown}</td>
                      <td className="px-3 py-2.5">
                        {r.f.source_text ? (
                          <span className={`inline-block max-w-full rounded-md px-1.5 py-0.5 font-mono text-[12px] leading-[18px] break-words ${missing ? "bg-[var(--danger-soft)] text-danger" : "bg-[var(--fill-3)] text-strong"}`}>
                            {r.f.source_text}
                          </span>
                        ) : (
                          <span className="text-danger">No printed text given</span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        {missing ? (
                          <span className="text-danger">✕ Not found</span>
                        ) : (
                          <span className="text-success">
                            ✓ {multiPage && r.f.page !== null ? `Page ${r.f.page}` : "Yes"}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            ))}
          </table>
        </div>
      </Disclosure>
      <div className="h-px bg-[var(--line)]" />
      <Disclosure title="Document text" hint={`${pages === 1 ? "1 page" : `${pages} pages`}, ${textSourceHint(x)}`}>
        <DocumentText x={x} />
      </Disclosure>
    </section>
  );
}

const pageSources = (x: Invoice) => x.page_text.map((_, i) => x.page_text_source?.[i] ?? "model");

function textSourceNote(x: Invoice): string {
  const src = pageSources(x);
  if (src.length === 0) return ".";
  if (src.every((s) => s === "pdf")) return ", using the text stored in the PDF itself.";
  if (src.every((s) => s === "model")) return ". The document text is the model's own reading (no text layer in the file), so this confirms the quote matches that reading, not the file.";
  const modelPages = src.flatMap((s, i) => (s === "model" ? [i + 1] : []));
  return `, using the text stored in the PDF. Page${modelPages.length > 1 ? "s" : ""} ${modelPages.join(", ")} had no text layer, so the model's reading was used there.`;
}

function textSourceHint(x: Invoice): string {
  const src = pageSources(x);
  if (src.length > 0 && src.every((s) => s === "pdf")) return "from the PDF";
  if (src.every((s) => s === "model")) return "as the model read it";
  return "from the PDF, scanned pages as the model read them";
}

function DocumentText({ x }: { x: Invoice }) {
  if (x.page_text.length === 0) return <p className="text-subtle">No page text was returned.</p>;
  const snippetsByPage = new Map<number, string[]>();
  for (const g of sourceGroups(x)) {
    for (const r of g.rows) {
      if (!r.f.source_text || r.f.page === null || r.f.source_text.trim().length < 2) continue;
      const list = snippetsByPage.get(r.f.page) ?? [];
      list.push(r.f.source_text.trim());
      snippetsByPage.set(r.f.page, list);
    }
  }
  return (
    <div className="flex flex-col gap-3">
      <p className="flex items-center gap-2 text-muted">
        <mark className="rounded-sm bg-[var(--accent-soft)] px-1 text-accent">Highlighted</mark> text was used for a value above.
      </p>
      {x.page_text.map((text, i) => {
        const snippets = [...new Set(snippetsByPage.get(i + 1) ?? [])].sort((a, b) => b.length - a.length);
        const lines = text.split(/\r?\n/).filter((l, j, all) => l.trim() !== "" || (j > 0 && all[j - 1].trim() !== ""));
        return (
          <figure key={i} className="overflow-hidden rounded-xl bg-[var(--stage)] shadow-[inset_0_0_0_1px_var(--line)]">
            <figcaption className="flex items-center justify-between bg-[var(--fill-1)] px-4 py-2.5 shadow-[inset_0_-1px_0_var(--line)]">
              <span className="text-[12px] leading-[14px] font-medium text-label">Page {i + 1} of {x.page_text.length}</span>
              <span className="mono-label">{lines.length} lines</span>
            </figcaption>
            <ol className="max-h-[480px] overflow-y-auto py-2">
              {lines.map((line, j) => (
                <li key={j} className="grid grid-cols-[40px_minmax(0,1fr)] gap-2 px-2 py-[3px] hover:bg-[var(--fill-1)]">
                  <span aria-hidden className="text-right font-mono text-[11px] leading-[20px] text-subtle select-none">{j + 1}</span>
                  <span className="text-[13px] leading-[20px] break-words text-strong">{highlight(line, snippets)}</span>
                </li>
              ))}
            </ol>
          </figure>
        );
      })}
    </div>
  );
}

function highlight(line: string, snippets: string[]): React.ReactNode[] {
  const lower = line.toLowerCase();
  const taken: [number, number][] = [];
  for (const s of snippets) {
    const needle = s.toLowerCase();
    for (let at = lower.indexOf(needle); at !== -1; at = lower.indexOf(needle, at + needle.length)) {
      const end = at + needle.length;
      if (taken.every(([a, b]) => end <= a || at >= b)) taken.push([at, end]);
    }
  }
  taken.sort((a, b) => a[0] - b[0]);
  const out: React.ReactNode[] = [];
  let pos = 0;
  for (const [a, b] of taken) {
    if (a > pos) out.push(line.slice(pos, a));
    out.push(<mark key={a} className="rounded-sm bg-[var(--accent-soft)] px-0.5 text-title">{line.slice(a, b)}</mark>);
    pos = b;
  }
  if (pos < line.length) out.push(line.slice(pos));
  return out.length ? out : [line || " "];
}

function Disclosure({ title, hint, children }: { title: string; hint: string; children: React.ReactNode }) {
  return (
    <details className="group">
      <summary className="flex cursor-pointer list-none items-center gap-3 rounded-2xl px-5 py-3.5 transition-colors duration-150 hover:bg-[var(--fill-1)] [&::-webkit-details-marker]:hidden">
        <span aria-hidden className="text-subtle transition-transform duration-150 group-open:rotate-90">›</span>
        <span className="font-medium text-title">{title}</span>
        <span className="ml-auto hidden text-subtle sm:inline">{hint}</span>
      </summary>
      <div className="px-5 pb-4">{children}</div>
    </details>
  );
}

function ManualEntry({ inv }: { inv: InvoiceDetail }) {
  return (
    <div className="mt-6 grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start">
    <section className="mt-6 flex items-start gap-4 rounded-2xl bg-[var(--warning-soft)] px-5 py-4" aria-labelledby="manual-title">
      <span aria-hidden className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-[var(--fill-4)] text-[14px] font-medium text-warning">
        ?
      </span>
      <div className="min-w-0">
        <h2 id="manual-title" className="text-[18px] leading-[23.4px] text-warning">Couldn&apos;t read this file</h2>
        <p className="mt-1 max-w-[620px] text-strong">
          Nothing was extracted, so key this invoice in by hand from the original document.
        </p>
        {inv.manualEntryError && (
          <details className="mt-2">
            <summary className="cursor-pointer text-muted">Technical detail</summary>
            <p className="mono-label mt-1 break-words">{inv.manualEntryError}</p>
          </details>
        )}
      </div>
    </section>
    <DecisionPanel {...decisionProps(inv)} />
    </div>
  );
}

const ACTION_LABEL: Record<string, string> = {
  created: "Uploaded",
  edited: "Corrected",
  first_approval: "First approval",
  approved: "Approved",
  rejected: "Rejected",
};

const show = (v: unknown) => (v === null || v === undefined ? "empty" : typeof v === "string" ? `"${v}"` : String(v));

function History({ inv }: { inv: InvoiceDetail }) {
  if (inv.history.length === 0) return null;
  return (
    <section className="card mt-4" aria-label="History">
      <Disclosure title="History" hint={`${inv.history.length} ${inv.history.length === 1 ? "entry" : "entries"}, kept for audit`}>
        <ol className="flex flex-col">
          {inv.history.map((h) => {
            const nv = h.newValue as { reason?: string | null; status?: string } | null;
            let detail = "";
            if (h.action === "edited") detail = `${fieldLabel(h.field ?? "")}: ${show(h.oldValue)} → ${show(h.newValue)}`;
            else if (h.action === "created") detail = nv?.status ? `as ${nv.status.replace("_", " ")}` : "";
            else if (nv?.reason) detail = `Reason: ${nv.reason}`;
            return (
              <li key={h.id} className="grid grid-cols-[110px_minmax(0,1fr)] gap-3 py-2 shadow-[inset_0_1px_0_var(--line)] first:shadow-none sm:grid-cols-[130px_120px_minmax(0,1fr)]">
                <span className="text-muted tabular-nums">{formatDateTime(h.at)}</span>
                <span className="font-medium text-title">{ACTION_LABEL[h.action] ?? h.action}</span>
                <span className="col-span-2 min-w-0 break-words text-strong sm:col-span-1">
                  {detail && <>{detail} · </>}
                  <span className="text-muted">{h.actor}</span>
                </span>
              </li>
            );
          })}
        </ol>
      </Disclosure>
    </section>
  );
}
