import { UserButton } from "@clerk/nextjs";
import Link from "next/link";
import { ThemeToggle } from "@/components/theme-toggle";

export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <>
      <header className="sticky top-0 z-10 bg-bg/85 backdrop-blur-md shadow-[inset_0_-1px_0_var(--line)]">
        <div className="mx-auto flex h-14 max-w-[1192px] items-center gap-2 px-4 sm:px-6">
          <Link href="/" className="mr-4 text-[17px] leading-[20.4px] font-medium tracking-[-0.17px] text-title">
            Smartdoc
          </Link>
          <nav aria-label="Main" className="flex items-center gap-0.5">
            <Link href="/" className="nav-link">
              Upload
            </Link>
            <Link href="/invoices" className="nav-link">
              Invoices
            </Link>
          </nav>
          <div className="ml-auto">
            <ThemeToggle />
          </div>
          <div className="flex size-9 items-center justify-center">
            <UserButton />
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-[1192px] flex-1 px-4 pt-10 pb-24 sm:px-6">{children}</main>
    </>
  );
}
