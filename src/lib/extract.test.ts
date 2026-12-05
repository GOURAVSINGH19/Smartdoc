import { describe, expect, it, vi } from "vitest";
import { checkFile, extractInvoice } from "./extract";

const empty = { value: null, source_text: null, page: null };
const good = JSON.stringify({
  document_type: "invoice", vendor_name: empty, vendor_address: empty, vendor_vat_number: empty,
  invoice_number: empty, invoice_date: empty, due_date: empty, po_number: empty, currency: empty,
  line_items: [], subtotal: empty, vat_total: empty, grand_total: empty, page_text: ["x"],
});

describe("extractInvoice", () => {
  it("accepts valid output first time, even inside code fences", async () => {
    const r = await extractInvoice(async () => "```json\n" + good + "\n```");
    expect(r).toMatchObject({ ok: true, attempts: 1 });
  });
  it("retries once with the error, then succeeds", async () => {
    const call = vi.fn().mockResolvedValueOnce("{}").mockResolvedValueOnce(good);
    const r = await extractInvoice(call);
    expect(r).toMatchObject({ ok: true, attempts: 2 });
    expect(call.mock.calls[1][0]).toContain("previous answer was invalid");
  });
  it("gives up after one retry", async () => {
    const call = vi.fn().mockResolvedValue("not json");
    const r = await extractInvoice(call);
    expect(r.ok).toBe(false);
    expect(call).toHaveBeenCalledTimes(2);
  });
  it("treats a thrown model error as a failed attempt", async () => {
    const call = vi.fn().mockRejectedValueOnce(new Error("boom")).mockResolvedValueOnce(good);
    expect((await extractInvoice(call)).ok).toBe(true);
  });
});

describe("checkFile", () => {
  it("rejects bad type, size and empty files", () => {
    expect(checkFile({ type: "text/plain", size: 10 })).toMatch(/Only PDF/);
    expect(checkFile({ type: "image/png", size: 11 * 1024 * 1024 })).toMatch(/10 MB/);
    expect(checkFile({ type: "image/png", size: 0 })).toMatch(/empty/);
  });
  it("rejects PDFs over 5 pages", () => {
    const pdf = new TextEncoder().encode("/Type /Page\n".repeat(6));
    expect(checkFile({ type: "application/pdf", size: pdf.length }, pdf)).toMatch(/5 pages/);
  });
  it("accepts a normal image", () => {
    expect(checkFile({ type: "image/jpeg", size: 1000 })).toBeNull();
  });
});
