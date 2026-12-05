import { checkFile, extractInvoice, geminiCall } from "@/lib/extract";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: Request) {
  const expected = process.env.DEMO_PASSWORD;
  if (!expected || request.headers.get("x-demo-password") !== expected) {
    return Response.json({ error: "Unauthorised" }, { status: 401 });
  }
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return Response.json({ error: "Server not configured" }, { status: 500 });

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) {
    return Response.json({ error: "Attach a file in the 'file' field." }, { status: 400 });
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const problem = checkFile(file, bytes);
  if (problem) return Response.json({ error: problem }, { status: 400 });

  const result = await extractInvoice(
    geminiCall(apiKey, file.type, Buffer.from(bytes).toString("base64")),
  );
  if (!result.ok) return Response.json({ error: result.error, needs_manual_entry: true }, { status: 422 });
  return Response.json({ invoice: result.invoice, attempts: result.attempts });
}
