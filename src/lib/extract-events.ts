export type ExtractStage = "reading" | "retrying" | "checking" | "duplicates" | "saving";

export type ExtractEvent =
  | { type: "stage"; stage: ExtractStage }
  | { type: "done"; status: number; body: Record<string, unknown> };
