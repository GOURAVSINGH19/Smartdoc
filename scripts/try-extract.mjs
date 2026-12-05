// Uploads PDFs to /api/extract and prints a short summary of each result.
// Usage: node scripts/try-extract.mjs [baseUrl] file1.pdf file2.pdf ...
//   e.g. node scripts/try-extract.mjs http://localhost:3000 test-pdfs/01-clean.pdf test-pdfs/06-duplicate.pdf
// Reads DEMO_PASSWORD from .env.local. Files are sent in order, so upload an
// original before its duplicate.
import { readFileSync } from "node:fs";
import { basename } from "node:path";

try {
  process.loadEnvFile(".env.local");
} catch {}

const args = process.argv.slice(2);
const base = args[0]?.startsWith("http") ? args.shift() : "http://localhost:3000";
const password = process.env.DEMO_PASSWORD;
if (!password) {
  console.error("DEMO_PASSWORD is not set in .env.local");
  process.exit(1);
}
if (args.length === 0) {
  console.error("Give at least one PDF path.");
  process.exit(1);
}

for (const path of args) {
  const form = new FormData();
  form.append("file", new Blob([readFileSync(path)], { type: "application/pdf" }), basename(path));
  const started = Date.now();
  const res = await fetch(`${base}/api/extract`, {
    method: "POST",
    headers: { "x-demo-password": password },
    body: form,
  });
  const body = await res.json().catch(() => ({ error: "Response was not JSON" }));
  console.log(`\n=== ${basename(path)}  HTTP ${res.status}  ${((Date.now() - started) / 1000).toFixed(1)}s`);
  if (!res.ok) {
    console.log("error:", body.error, body.needs_manual_entry ? "(saved for manual entry, id " + body.id + ")" : "");
    continue;
  }
  const inv = body.invoice;
  console.log(`id ${body.id}  status ${body.status}  attempts ${body.attempts}`);
  console.log(
    `vendor "${inv.vendor_name.value}"  number "${inv.invoice_number.value}"  date ${inv.invoice_date.value}  total ${inv.grand_total.value}`,
  );
  console.log(body.duplicate ? `DUPLICATE layer ${body.duplicate.layer} of #${body.duplicate.invoice_id}` : "no duplicate");
  if (body.flags.length === 0) console.log("flags: none");
  for (const f of body.flags) console.log(`  [${f.severity}] ${f.rule}: ${f.message}`);
}
