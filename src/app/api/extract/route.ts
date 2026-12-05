import { createHash } from "node:crypto";
import { findDuplicateCandidates, saveInvoice, saveManualEntry } from "@/lib/db";
import { duplicateFlag, duplicateKey, findDuplicate } from "@/lib/duplicates";
import { checkFile, extractInvoice, geminiCall } from "@/lib/extract";
import { validateInvoice } from "@/lib/validators";

export const maxDuration = 60;
const ACTOR = "shared-password-user";

export async function POST(request: Request) {
  const expected = process.env.DEMO_PASSWORD;
  if (!expected || request.headers.get("x-demo-password") !== expected) {
    return Response.json({ error: "Unauthorised" }, { status: 401 });
  }
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || !process.env.DATABASE_URL) {
    return Response.json({ error: "Server not configured" }, { status: 500 });
  }

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) {
    return Response.json({ error: "Attach a file in the 'file' field." }, { status: 400 });
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const problem = checkFile(file, bytes);
  if (problem) return Response.json({ error: problem }, { status: 400 });

  const fileHash = createHash("sha256").update(bytes).digest("hex");

  const result = await extractInvoice(
    geminiCall(apiKey, file.type, Buffer.from(bytes).toString("base64")),
  );
  if (!result.ok) {
    const saved = await saveManualEntry({ fileHash, fileName: file.name, error: result.error, actor: ACTOR });
    return Response.json(
      { id: saved.id, error: result.error, needs_manual_entry: true },
      { status: 422 },
    );
  }

  const key = duplicateKey(result.invoice, fileHash);
  const duplicate = findDuplicate(key, await findDuplicateCandidates(key));
  const flags = validateInvoice(result.invoice);
  if (duplicate) flags.unshift(duplicateFlag(duplicate));

  const saved = await saveInvoice({
    key,
    fileName: file.name,
    invoice: result.invoice,
    flags,
    duplicateOf: duplicate?.match.id ?? null,
    actor: ACTOR,
  });

  return Response.json({
    id: saved.id,
    status: saved.status,
    invoice: result.invoice,
    flags,
    duplicate: duplicate && { layer: duplicate.layer, reason: duplicate.reason, invoice_id: duplicate.match.id },
    attempts: result.attempts,
  });
}
