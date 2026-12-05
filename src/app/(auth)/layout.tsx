import { ThemeToggle } from "@/components/theme-toggle";

export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <main className="grid flex-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <section className="relative hidden flex-col justify-between overflow-hidden bg-[var(--stage)] px-12 py-10 shadow-[inset_-1px_0_0_var(--line)] lg:flex">
        <p className="text-[17px] leading-[20.4px] font-medium tracking-[-0.17px] text-title">Smartdoc</p>
        <div className="enter max-w-[440px]">
          <h1 className="text-[35px] leading-[40px]">Invoices in. Every number checked.</h1>
          <p className="mt-4 text-[15px] leading-[22px] text-muted">
            The model reads what is printed. Code checks the maths, VAT, dates and duplicates, and proves each
            value appears on the page, before anything is approved.
          </p>
          <ul className="mt-8 flex flex-col gap-3">
            {[
              ["15", "deterministic checks on every invoice"],
              ["3", "layers of duplicate detection"],
              ["2", "people to approve anything over £10,000"],
            ].map(([n, label]) => (
              <li key={label} className="flex items-baseline gap-3">
                <span className="w-8 font-mono text-[13px] text-accent">{n}</span>
                <span className="text-strong">{label}</span>
              </li>
            ))}
          </ul>
        </div>
        <p className="mono-label">Synthetic data only · UK council demo</p>
      </section>
      <section className="relative flex flex-col items-center justify-center gap-6 px-4 py-12">
        <div className="absolute top-4 right-4">
          <ThemeToggle />
        </div>
        <p className="text-[17px] leading-[20.4px] font-medium tracking-[-0.17px] text-title lg:hidden">Smartdoc</p>
        <div className="enter">{children}</div>
      </section>
    </main>
  );
}
