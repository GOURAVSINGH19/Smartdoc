"use server";

import { refresh } from "next/cache";
import { currentActor } from "@/lib/auth";
import { approveInvoice, editInvoiceField, rejectInvoice, type ActionResult } from "@/lib/db";

export type { ActionResult };

const validId = (id: number) => Number.isSafeInteger(id) && id > 0;

async function run(id: number, fn: (actor: string) => Promise<ActionResult>): Promise<ActionResult> {
  const actor = await currentActor();
  if (!actor) return { ok: false, error: "Your session has ended. Sign in again." };
  if (!validId(id)) return { ok: false, error: "Invoice not found." };
  try {
    const result = await fn(actor.label);
    if (result.ok) refresh();
    return result;
  } catch (e) {
    console.error("invoice action failed", e);
    return { ok: false, error: "Something went wrong. Nothing was changed; try again." };
  }
}

export async function editField(id: number, path: string, value: string): Promise<ActionResult> {
  return run(id, (actor) => editInvoiceField(id, String(path), String(value), actor));
}

export async function approve(id: number, _prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return run(id, (actor) =>
    approveInvoice(id, {
      actor,
      reason: String(form.get("reason") ?? ""),
      checkedAmbers: form.get("checked") === "on",
    }),
  );
}

export async function reject(id: number, _prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  return run(id, (actor) => rejectInvoice(id, String(form.get("reason") ?? ""), actor));
}
