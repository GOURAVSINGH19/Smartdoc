import { requestActor } from "@/lib/auth";
import { toCsv } from "@/lib/csv";
import { listApproved } from "@/lib/db";

/** CSV of every approved invoice, for import into the payment system. */
export async function GET(request: Request) {
  const actor = await requestActor(request);
  if (!actor) return Response.json({ error: "Unauthorised" }, { status: 401 });
  const csv = toCsv(await listApproved());
  const date = new Date().toISOString().slice(0, 10);
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="approved-invoices-${date}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
