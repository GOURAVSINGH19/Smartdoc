import { createHash } from "node:crypto";
import { requestActor } from "@/lib/auth";
import { findDuplicateCandidates, saveInvoice, saveManualEntry, warmUpDatabase } from "@/lib/db";
import { duplicateFlag, duplicateKey, findDuplicate } from "@/lib/duplicates";
import { checkFile, extractInvoice, geminiCall, type ModelCall } from "@/lib/extract";
import type { ExtractEvent, ExtractStage } from "@/lib/extract-events";
import { mergePageText, readPdf } from "@/lib/pdf-text";
import { validateInvoice } from "@/lib/validators";

export const maxDuration = 60;

type Result = { status: number; body: Record<string, unknown> };

export async function POST(request: Request) {
  const actor = await requestActor(request);
  if (!actor) return Response.json({ error: "Unauthorised" }, { status: 401 });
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

  const run = (emit: (stage: ExtractStage) => void) =>
    processInvoice({ apiKey, file, bytes, actor: actor.label, emit });

  if (!request.headers.get("accept")?.includes("application/x-ndjson")) {
    const { status, body } = await run(() => {});
    return Response.json(body, { status });
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: ExtractEvent) => controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
      try {
        const { status, body } = await run((stage) => send({ type: "stage", stage }));
        send({ type: "done", status, body });
      } catch (e) {
        console.error("extract failed", e);
        send({ type: "done", status: 500, body: { error: "Something went wrong while processing the invoice. Try again." } });
      } finally {
        controller.close();
      }
    },
  });
  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no" },
  });
}

async function processInvoice(args: {
  apiKey: string;
  file: File;
  bytes: Uint8Array;
  actor: string;
  emit: (stage: ExtractStage) => void;
}): Promise<Result> {
  const { apiKey, file, bytes, actor, emit } = args;
  const fileHash = createHash("sha256").update(bytes).digest("hex");
  warmUpDatabase();

  const gemini = geminiCall(apiKey, file.type, Buffer.from(bytes).toString("base64"));
  let attempt = 0;
  const call: ModelCall = (prompt) => {
    emit(++attempt === 1 ? "reading" : "retrying");
    return gemini(prompt);
  };

  const pdfPages = file.type === "application/pdf" ? readPdf(bytes) : Promise.resolve(null);

  const result = await extractInvoice(call);
  if (result.ok) {
    const pages = await pdfPages;
    result.invoice = {
      ...result.invoice,
      ...mergePageText(pages && pages.map((p) => p.text), result.invoice.page_text),
      page_hidden_text: pages ? pages.map((p) => p.hidden) : [],
    };
  }
  if (!result.ok) {
    emit("saving");
    const saved = await saveManualEntry({ fileHash, fileName: file.name, error: result.error, actor });
    return { status: 422, body: { id: saved.id, error: result.error, needs_manual_entry: true } };
  }

  emit("checking");
  const flags = validateInvoice(result.invoice);

  emit("duplicates");
  const key = duplicateKey(result.invoice, fileHash);
  const duplicate = findDuplicate(key, await findDuplicateCandidates(key));
  if (duplicate) flags.unshift(duplicateFlag(duplicate));

  emit("saving");
  const saved = await saveInvoice({
    key,
    fileName: file.name,
    invoice: result.invoice,
    flags,
    duplicateOf: duplicate?.match.id ?? null,
    actor,
  });

  return {
    status: 200,
    body: {
      id: saved.id,
      status: saved.status,
      invoice: result.invoice,
      flags,
      duplicate: duplicate && { layer: duplicate.layer, reason: duplicate.reason, invoice_id: duplicate.match.id },
      attempts: result.attempts,
    },
  };
}
