"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { ExtractEvent, ExtractStage } from "@/lib/extract-events";

const ACCEPT = "application/pdf,image/png,image/jpeg,image/webp";
const MAX_BYTES = 10 * 1024 * 1024;
const FALLBACK_LINK_AFTER_MS = 4000;
const timestamp = () => Date.now();

type Step = "uploading" | Exclude<ExtractStage, "retrying"> | "opening";

const STEPS: { id: Step; label: string; hint?: string }[] = [
  { id: "uploading", label: "Upload file" },
  { id: "reading", label: "Read the invoice", hint: "The AI model reads what is printed. This is the slow part, usually 20–40 s." },
  { id: "checking", label: "Check sums, VAT, dates and sources" },
  { id: "duplicates", label: "Look for duplicates" },
  { id: "saving", label: "Save" },
  { id: "opening", label: "Open the invoice" },
];

type Working = {
  kind: "working";
  fileName: string;
  step: Step;
  retried: boolean;
  startedAt: Partial<Record<Step, number>>;
  saved?: { id: number; manual: boolean };
};

type LastUpload = { id: number; fileName: string; manual: boolean };

type Phase = { kind: "idle" } | Working | { kind: "error"; message: string };

export function Uploader() {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [dragging, setDragging] = useState(false);
  const busy = phase.kind === "working";

  const [last, setLast] = useState<LastUpload | null>(null);
  const saved = phase.kind === "working" && phase.saved ? { ...phase.saved, fileName: phase.fileName } : null;
  const savedId = saved?.id;
  const savedName = saved?.fileName;
  const savedManual = saved?.manual;
  useEffect(() => {
    if (savedId === undefined || savedName === undefined) return;
    return () => {
      setLast({ id: savedId, fileName: savedName, manual: savedManual ?? false });
      setPhase({ kind: "idle" });
    };
  }, [savedId, savedName, savedManual]);

  function advance(step: Step, patch: Partial<Working> = {}) {
    const at = timestamp();
    setPhase((p) => {
      if (p.kind !== "working") return p;
      const startedAt = { ...p.startedAt };
      for (const s of STEPS.slice(0, STEPS.findIndex((x) => x.id === step) + 1)) startedAt[s.id] ??= at;
      return { ...p, ...patch, step, startedAt };
    });
  }

  async function upload(file: File) {
    if (!ACCEPT.split(",").includes(file.type)) {
      setPhase({ kind: "error", message: "Only PDF, PNG, JPEG or WebP files are accepted." });
      return;
    }
    if (file.size > MAX_BYTES) {
      setPhase({ kind: "error", message: "File is larger than 10 MB." });
      return;
    }
    const at = timestamp();
    setPhase({ kind: "working", fileName: file.name, step: "uploading", retried: false, startedAt: { uploading: at } });

    const form = new FormData();
    form.append("file", file);
    try {
      const res = await fetch("/api/extract", {
        method: "POST",
        body: form,
        headers: { Accept: "application/x-ndjson" },
      });
      if (res.status === 401) {
        router.push("/sign-in");
        return;
      }

      if (!res.headers.get("content-type")?.includes("application/x-ndjson") || !res.body) {
        const body = await res.json().catch(() => ({}));
        finish(res.status, body);
        return;
      }

      for await (const event of readEvents(res.body)) {
        if (event.type === "stage") {
          if (event.stage === "retrying") advance("reading", { retried: true });
          else advance(event.stage);
        } else {
          finish(event.status, event.body);
          return;
        }
      }
      setPhase({ kind: "error", message: "The connection closed before the invoice was finished. Check the Invoices list, then try again." });
    } catch {
      setPhase({ kind: "error", message: "Could not reach the server. Check your connection and try again." });
    }
  }

  function finish(status: number, body: Record<string, unknown>) {
    if ((status === 200 || status === 422) && typeof body.id === "number") {
      advance("opening", { saved: { id: body.id, manual: status === 422 } });
      router.push(`/invoices/${body.id}`);
      return;
    }
    const message = typeof body.error === "string" ? body.error : `Upload failed (HTTP ${status}).`;
    setPhase({ kind: "error", message });
  }

  function onFiles(files: FileList | null) {
    const file = files?.[0];
    if (file && !busy) void upload(file);
  }

  return (
    <div className="mt-8">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (!busy) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          onFiles(e.dataTransfer.files);
        }}
        className={`card flex min-h-[300px] flex-col items-center justify-center gap-4 px-6 py-10 text-center transition-[background-color,box-shadow] duration-150 ${
          dragging ? "bg-[var(--drop-bg)] shadow-[inset_0_0_0_1px_var(--accent),0_4px_42px_rgba(0,0,0,0.12)]" : ""
        }`}
      >
        {phase.kind === "working" ? (
          <Progress phase={phase} />
        ) : (
          <>
            <UploadIcon />
            <div>
              <p className="text-[14px] leading-[21px] text-title">Drop an invoice here</p>
              <p className="mt-0.5 text-muted">or choose a file from your computer</p>
            </div>
            <button type="button" onClick={() => input.current?.click()} className="btn btn-primary">
              Choose file
            </button>
          </>
        )}
        <input
          ref={input}
          type="file"
          accept={ACCEPT}
          className="sr-only"
          tabIndex={-1}
          aria-label="Invoice file"
          onChange={(e) => {
            onFiles(e.target.files);
            e.target.value = "";
          }}
        />
      </div>
      {last && phase.kind !== "working" && (
        <div className="enter mt-4 flex items-center gap-3 rounded-2xl bg-[var(--fill-1)] px-4 py-3">
          <span
            aria-hidden
            className={`flex size-5 shrink-0 items-center justify-center rounded-full ${
              last.manual ? "bg-[var(--warning-soft)] text-warning" : "bg-[var(--success-soft)] text-success"
            }`}
          >
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
              {last.manual ? <path d="M12 7v6M12 17h.01" /> : <path d="M5 12.5l4.5 4.5L19 7.5" />}
            </svg>
          </span>
          <div className="min-w-0 flex-1">
            <p className="mono-label">Last upload</p>
            <p className="truncate text-title">
              {last.fileName}
              <span className="text-muted"> · invoice #{last.id}{last.manual ? " · needs manual entry" : ""}</span>
            </p>
          </div>
          <Link href={`/invoices/${last.id}`} className="btn btn-secondary shrink-0">
            Open
          </Link>
        </div>
      )}
      {phase.kind === "error" && (
        <p role="alert" className="enter mt-4 rounded-2xl bg-[var(--danger-soft)] px-4 py-3 text-danger">
          {phase.message}
        </p>
      )}
    </div>
  );
}

async function* readEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<ExtractEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    buffer += decoder.decode(value, { stream: !done });
    let newline: number;
    while ((newline = buffer.indexOf("\n")) !== -1) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      if (line) yield JSON.parse(line) as ExtractEvent;
    }
    if (done) return;
  }
}

function Progress({ phase }: { phase: Working }) {
  const [now, setNow] = useState(phase.startedAt.uploading ?? 0);
  useEffect(() => {
    const tick = () => setNow(timestamp());
    tick();
    const t = setInterval(tick, 500);
    return () => clearInterval(t);
  }, []);

  const current = STEPS.findIndex((s) => s.id === phase.step);
  const total = Math.max(0, Math.floor((now - (phase.startedAt.uploading ?? now)) / 1000));
  const showFallback = phase.saved && now - (phase.startedAt.opening ?? now) > FALLBACK_LINK_AFTER_MS;

  const secondsFor = (i: number) => {
    const start = phase.startedAt[STEPS[i].id];
    if (start === undefined) return null;
    const end = i < current ? (phase.startedAt[STEPS[i + 1].id] ?? now) : now;
    return Math.max(0, Math.floor((end - start) / 1000));
  };

  const labelFor = (s: (typeof STEPS)[number]) => {
    if (s.id === "reading" && phase.retried) return "Read the invoice again";
    if (s.id === "opening" && phase.saved?.manual) return "Open it for manual entry";
    return s.label;
  };

  return (
    <div className="enter w-full max-w-[420px] text-left">
      <div className="flex items-center gap-3">
        <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[var(--fill-4)]">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--icon)" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
            <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
            <path d="M14 3v5h5M9 13h6M9 17h4" />
          </svg>
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[14px] leading-[20px] text-title">{phase.fileName}</p>
          <p className="text-[12px] leading-[16px] text-muted">
            Step {current + 1} of {STEPS.length}
          </p>
        </div>
        <span
          className="rounded-full bg-[var(--fill-3)] px-2.5 py-1 font-mono text-[12px] leading-[14px] text-strong tabular-nums"
          aria-label={`${total} seconds elapsed`}
        >
          {formatSeconds(total)}
        </span>
      </div>

      <div className="mt-4 flex gap-1" aria-hidden>
        {STEPS.map((s, i) => (
          <span
            key={s.id}
            className={`h-1 flex-1 rounded-full transition-colors duration-300 ${
              i < current ? "bg-[var(--success)]" : i === current ? "animate-pulse bg-[var(--accent)]" : "bg-[var(--fill-4)]"
            }`}
          />
        ))}
      </div>

      <ol className="mt-5" aria-live="polite">
        {STEPS.map((s, i) => {
          const state = i < current ? "done" : i === current ? "active" : "pending";
          const secs = secondsFor(i);
          const last = i === STEPS.length - 1;
          return (
            <li key={s.id} className="relative flex gap-3 pb-4 last:pb-0" aria-current={state === "active" ? "step" : undefined}>
              {!last && (
                <span
                  aria-hidden
                  className={`absolute top-[22px] bottom-[2px] left-[9.5px] w-px transition-colors duration-300 ${
                    state === "done" ? "bg-[var(--success)] opacity-50" : "bg-[var(--line)]"
                  }`}
                />
              )}
              <StepNode state={state} />
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-3">
                  <span
                    className={
                      state === "active" ? "text-title" : state === "done" ? "text-strong" : "text-subtle"
                    }
                  >
                    {labelFor(s)}
                    {state === "done" && <span className="sr-only"> (done)</span>}
                  </span>
                  {state !== "pending" && secs !== null && (
                    <span className="shrink-0 font-mono text-[11px] text-subtle tabular-nums">{formatSeconds(secs)}</span>
                  )}
                </div>
                {state === "active" && s.id === "reading" && phase.retried && (
                  <p className="mt-1 text-[12px] leading-[17px] text-warning">
                    The first answer didn&apos;t pass validation, so the model is reading it once more.
                  </p>
                )}
                {state === "active" && s.hint && !(s.id === "reading" && phase.retried) && (
                  <p className="mt-1 text-[12px] leading-[17px] text-muted">{s.hint}</p>
                )}
                {state === "active" && showFallback && phase.saved && (
                  <Link href={`/invoices/${phase.saved.id}`} className="btn btn-secondary enter mt-2">
                    Open invoice #{phase.saved.id}
                  </Link>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function StepNode({ state }: { state: "done" | "active" | "pending" }) {
  if (state === "done") {
    return (
      <span className="relative z-10 flex size-5 shrink-0 items-center justify-center rounded-full bg-[var(--success-soft)] text-success">
        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M5 12.5l4.5 4.5L19 7.5" />
        </svg>
      </span>
    );
  }
  if (state === "active") {
    return (
      <span className="relative z-10 flex size-5 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)]">
        <Spinner />
      </span>
    );
  }
  return (
    <span className="relative z-10 flex size-5 shrink-0 items-center justify-center" aria-hidden>
      <span className="size-2 rounded-full shadow-[inset_0_0_0_1.5px_var(--fill-6)]" />
    </span>
  );
}

function formatSeconds(s: number) {
  return s < 1 ? "<1s" : s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s`;
}

function Spinner() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-label="in progress" className="animate-spin">
      <circle cx="12" cy="12" r="9" stroke="var(--fill-6)" strokeWidth="3" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="var(--accent)" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

function UploadIcon() {
  return (
    <span className="flex size-11 items-center justify-center rounded-full bg-[var(--fill-4)]" aria-hidden>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--icon)" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 16V4M7 9l5-5 5 5M4 16v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
      </svg>
    </span>
  );
}
