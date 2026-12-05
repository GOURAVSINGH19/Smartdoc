import type { Metadata } from "next";
import { Uploader } from "./uploader";

export const metadata: Metadata = { title: "Upload" };

export default function UploadPage() {
  return (
    <div className="mx-auto max-w-[664px]">
      <h1 className="text-[22px] leading-[29px]">Upload an invoice</h1>
      <p className="mt-1.5 max-w-[520px] text-[14px] leading-[21px] text-muted">
        The model reads what is printed. Every value is then checked by code: sums, VAT, dates, duplicates,
        and that each value really appears on the page.
      </p>
      <Uploader />
      <p className="mono-label mt-4">PDF, PNG, JPEG or WebP · up to 10 MB · up to 5 pages</p>
    </div>
  );
}
