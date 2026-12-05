import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { getInvoice } from "@/lib/db";
import { ReviewView } from "./review-view";

export const metadata: Metadata = { title: "Review invoice" };

export default function InvoicePage({ params }: PageProps<"/invoices/[id]">) {
  return (
    <div>
      <Link href="/invoices" className="btn btn-ghost -ml-3 mb-3">
        <span aria-hidden>←</span> Invoices
      </Link>
      <Suspense fallback={<ReviewSkeleton />}>
        <Review params={params} />
      </Suspense>
    </div>
  );
}

async function Review({ params }: { params: PageProps<"/invoices/[id]">["params"] }) {
  const { id } = await params;
  const num = Number(id);
  if (!Number.isSafeInteger(num) || num < 1) notFound();
  const inv = await getInvoice(num);
  if (!inv) notFound();
  return <ReviewView inv={inv} />;
}

function ReviewSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading invoice" className="flex flex-col gap-4">
      <div className="h-7 w-72 animate-pulse rounded-full bg-[var(--fill-2)]" />
      <div className="mt-2 grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex flex-col gap-4">
          <div className="h-20 animate-pulse rounded-2xl bg-[var(--fill-1)]" />
          <div className="card h-56 animate-pulse" />
        </div>
        <div className="card h-72 animate-pulse" />
      </div>
    </div>
  );
}
