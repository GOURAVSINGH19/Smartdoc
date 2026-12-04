import { z } from "zod";

export function field<T extends z.ZodTypeAny>(value: T) {
  return z.object({
    value: value.nullable(),
    source_text: z.string().nullable(),
    page: z.number().int().min(1).nullable(),
  });
}

const text = field(z.string());
const amount = field(z.number());

export const LineItemSchema = z.object({
  description: text,
  quantity: amount,
  unit_price: amount,
  line_total: amount,
  vat_rate: amount,
});

export const DocumentTypeSchema = z.enum([
  "invoice",
  "credit_note",
  "not_an_invoice",
]);

export const InvoiceSchema = z.object({
  document_type: DocumentTypeSchema,

  vendor_name: text,
  vendor_address: text,
  vendor_vat_number: text,

  invoice_number: text,
  invoice_date: text,
  due_date: text,
  po_number: text,

  currency: text,

  line_items: z.array(LineItemSchema),

  subtotal: amount,
  vat_total: amount,
  grand_total: amount,
  page_text: z.array(z.string()),
});

export type Field<T> = {
  value: T | null;
  source_text: string | null;
  page: number | null;
};
export type LineItem = z.infer<typeof LineItemSchema>;
export type DocumentType = z.infer<typeof DocumentTypeSchema>;
export type Invoice = z.infer<typeof InvoiceSchema>;

export function parseInvoice(data: unknown) {
  return InvoiceSchema.safeParse(data);
}
