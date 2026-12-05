-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "InvoiceStatus" AS ENUM ('needs_review', 'flagged', 'approved', 'manual_entry');

-- CreateTable
CREATE TABLE "invoices" (
    "id" SERIAL NOT NULL,
    "file_hash" TEXT NOT NULL,
    "file_name" TEXT,
    "document_type" TEXT,
    "vendor_name" TEXT,
    "vendor_normalised" TEXT,
    "invoice_number" TEXT,
    "invoice_number_normalised" TEXT,
    "invoice_date" DATE,
    "grand_total_pence" INTEGER,
    "status" "InvoiceStatus" NOT NULL,
    "extracted" JSONB,
    "flags" JSONB NOT NULL DEFAULT '[]',
    "duplicate_of" INTEGER,
    "approved_by" TEXT,
    "approved_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_log" (
    "id" SERIAL NOT NULL,
    "invoice_id" INTEGER NOT NULL,
    "action" TEXT NOT NULL,
    "field" TEXT,
    "old_value" JSONB,
    "new_value" JSONB,
    "actor" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_log_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "invoices_file_hash_idx" ON "invoices"("file_hash");

-- CreateIndex
CREATE INDEX "invoices_vendor_normalised_invoice_number_normalised_idx" ON "invoices"("vendor_normalised", "invoice_number_normalised");

-- CreateIndex
CREATE INDEX "invoices_vendor_normalised_grand_total_pence_invoice_date_idx" ON "invoices"("vendor_normalised", "grand_total_pence", "invoice_date");

-- CreateIndex
CREATE INDEX "audit_log_invoice_id_at_idx" ON "audit_log"("invoice_id", "at");

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_duplicate_of_fkey" FOREIGN KEY ("duplicate_of") REFERENCES "invoices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

