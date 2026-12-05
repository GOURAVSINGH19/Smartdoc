import { getDocument, OPS } from "pdfjs-dist/legacy/build/pdf.mjs";

export const MIN_TEXT_CHARS = 20;

type TextPiece = { str: string; hasEOL: boolean; transform: number[]; width: number };

export function itemsToText(items: TextPiece[]): string {
  let out = "";
  let prevEnd: number | null = null;
  for (const item of items) {
    const x = item.transform[4];
    if (
      prevEnd !== null &&
      item.str !== "" &&
      x - prevEnd > 1 &&
      !/\s$/.test(out) &&
      !/^\s/.test(item.str)
    ) {
      out += " ";
    }
    out += item.str;
    prevEnd = x + item.width;
    if (item.hasEOL) {
      out += "\n";
      prevEnd = null;
    }
  }
  return out.replace(/[ \t]+\n/g, "\n").trim();
}

export type HiddenReason = "invisible" | "transparent" | "tiny" | "off_page" | "white_on_white";
export type HiddenText = { text: string; reason: HiddenReason };
export type PdfPage = { text: string | null; hidden: HiddenText[] };

type Matrix = number[];
type Run = { text: string; reason: HiddenReason; x: number; y: number; width: number };
type Box = [number, number, number, number];
type GState = {
  ctm: Matrix;
  fill: string | null;
  alpha: number;
  mode: number;
  fontSize: number;
  charSpacing: number;
  wordSpacing: number;
  hScale: number;
  leading: number;
  rise: number;
};
type Glyph = { unicode?: string; width?: number; isSpace?: boolean } | number | null;

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];
const MIN_VISIBLE_SIZE = 1;
const FILL_OPS = new Set<number>([OPS.fill, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke]);
const IMAGE_OPS = new Set<number>([OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject, OPS.paintImageXObjectRepeat]);

const mul = (a: Matrix, b: Matrix): Matrix => [
  a[0] * b[0] + a[2] * b[1],
  a[1] * b[0] + a[3] * b[1],
  a[0] * b[2] + a[2] * b[3],
  a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4],
  a[1] * b[4] + a[3] * b[5] + a[5],
];
const apply = (m: Matrix, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

function boxOf(m: Matrix, x0: number, y0: number, x1: number, y1: number): Box {
  const pts = [apply(m, x0, y0), apply(m, x1, y0), apply(m, x0, y1), apply(m, x1, y1)];
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

const isNearWhite = (hex: string) =>
  /^#[0-9a-f]{6}$/i.test(hex) && [1, 3, 5].every((i) => parseInt(hex.slice(i, i + 2), 16) >= 0xf0);

export function findHiddenRuns(fnArray: number[], argsArray: unknown[][], view: number[]): Run[] {
  let gs: GState = { ctm: IDENTITY, fill: "#000000", alpha: 1, mode: 0, fontSize: 0, charSpacing: 0, wordSpacing: 0, hScale: 1, leading: 0, rise: 0 };
  const stack: GState[] = [];
  let tm = IDENTITY;
  let tlm = IDENTITY;
  const covers: Box[] = [];
  const runs: Run[] = [];
  const moveText = (x: number, y: number) => {
    tlm = mul(tlm, [1, 0, 0, 1, x, y]);
    tm = tlm;
  };

  fnArray.forEach((fn, i) => {
    const args = (argsArray[i] ?? []) as unknown[];
    switch (fn) {
      case OPS.save:
        stack.push({ ...gs });
        break;
      case OPS.restore:
        gs = stack.pop() ?? gs;
        break;
      case OPS.paintFormXObjectBegin:
        stack.push({ ...gs });
        if (args[0]) gs.ctm = mul(gs.ctm, Array.from(args[0] as ArrayLike<number>));
        break;
      case OPS.paintFormXObjectEnd:
        gs = stack.pop() ?? gs;
        break;
      case OPS.transform:
        gs.ctm = mul(gs.ctm, args as number[]);
        break;
      case OPS.setFillRGBColor:
        gs.fill = String(args[0]);
        break;
      case OPS.setFillTransparent:
        gs.fill = null;
        break;
      case OPS.setGState:
        for (const [key, value] of (args[0] ?? []) as [string, unknown][]) {
          if (key === "ca" && typeof value === "number") gs.alpha = value;
          if (key === "Font" && Array.isArray(value) && typeof value[1] === "number") gs.fontSize = value[1];
        }
        break;
      case OPS.setTextRenderingMode:
        gs.mode = Number(args[0]);
        break;
      case OPS.setFont:
        gs.fontSize = Number(args[1]);
        break;
      case OPS.setCharSpacing:
        gs.charSpacing = Number(args[0]);
        break;
      case OPS.setWordSpacing:
        gs.wordSpacing = Number(args[0]);
        break;
      case OPS.setHScale:
        gs.hScale = Number(args[0]) / 100;
        break;
      case OPS.setLeading:
        gs.leading = Number(args[0]);
        break;
      case OPS.setTextRise:
        gs.rise = Number(args[0]);
        break;
      case OPS.beginText:
        tm = tlm = IDENTITY;
        break;
      case OPS.setTextMatrix:
        tm = tlm = Array.from((Array.isArray(args[0]) || ArrayBuffer.isView(args[0]) ? args[0] : args) as ArrayLike<number>);
        break;
      case OPS.moveText:
        moveText(Number(args[0]), Number(args[1]));
        break;
      case OPS.setLeadingMoveText:
        gs.leading = -Number(args[1]);
        moveText(Number(args[0]), Number(args[1]));
        break;
      case OPS.nextLine:
        moveText(0, -gs.leading);
        break;
      case OPS.constructPath: {
        const minMax = args[2] as ArrayLike<number> | null;
        if (FILL_OPS.has(Number(args[0])) && minMax && gs.fill && !isNearWhite(gs.fill) && gs.alpha > 0.1) {
          covers.push(boxOf(gs.ctm, minMax[0], minMax[1], minMax[2], minMax[3]));
        }
        break;
      }
      case OPS.showText: {
        const glyphs = (args[0] ?? []) as Glyph[];
        const size = gs.fontSize;
        let advance = 0;
        let text = "";
        for (const g of glyphs) {
          if (typeof g === "number") {
            advance -= (g / 1000) * size;
            if (g < -200) text += " ";
          } else if (g) {
            text += g.unicode ?? "";
            advance += ((g.width ?? 0) / 1000) * size + gs.charSpacing + (g.isSpace ? gs.wordSpacing : 0);
          }
        }
        advance *= gs.hScale;
        const m = mul(gs.ctm, tm);
        const [x, y] = apply(m, 0, gs.rise);
        const width = advance * Math.hypot(m[0], m[1]);
        const height = size * Math.hypot(m[2], m[3]);
        tm = mul(tm, [1, 0, 0, 1, advance, 0]);
        if (text.trim() === "") break;

        const fills = gs.mode !== 1 && gs.mode !== 5;
        let reason: HiddenReason | null = null;
        if (gs.mode === 3 || gs.mode === 7) reason = "invisible";
        else if (fills && (gs.fill === null || gs.alpha < 0.1)) reason = "transparent";
        else if (height < MIN_VISIBLE_SIZE) reason = "tiny";
        else if (x + width < view[0] || x > view[2] || y + height < view[1] || y > view[3]) reason = "off_page";
        else if (fills && gs.fill && isNearWhite(gs.fill)) {
          const cx = x + width / 2;
          const cy = y + height / 3;
          const covered = covers.some(([x0, y0, x1, y1]) => cx >= x0 && cx <= x1 && cy >= y0 && cy <= y1);
          if (!covered) reason = "white_on_white";
        }
        if (reason) runs.push({ text, reason, x, y, width });
        break;
      }
      default:
        if (IMAGE_OPS.has(fn)) covers.push(boxOf(gs.ctm, 0, 0, 1, 1));
    }
  });
  return runs;
}

export function groupHidden(runs: Run[]): HiddenText[] {
  const out: HiddenText[] = [];
  for (const r of runs) {
    const last = out.at(-1);
    if (last && last.reason === r.reason) last.text = `${last.text} ${r.text.trim()}`;
    else out.push({ text: r.text.trim(), reason: r.reason });
  }
  return out;
}

const isHiddenItem = (item: TextPiece, runs: Run[]) =>
  runs.some((r) => Math.abs(item.transform[5] - r.y) < 0.5 && item.transform[4] >= r.x - 0.5 && item.transform[4] <= r.x + r.width + 0.5);

export async function readPdf(bytes: Uint8Array): Promise<PdfPage[] | null> {
  const task = getDocument({
    data: bytes.slice(),
    verbosity: 0,
    disableFontFace: true,
    useSystemFonts: false,
  });
  try {
    const doc = await task.promise;
    const pages: PdfPage[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const ops = await page.getOperatorList();
      const runs = findHiddenRuns(ops.fnArray, ops.argsArray, page.view);
      const content = await page.getTextContent();
      const items = content.items.filter((i): i is TextPiece & typeof i => "str" in i && !isHiddenItem(i as TextPiece, runs));
      const text = itemsToText(items);
      pages.push({
        text: text.replace(/\s/g, "").length >= MIN_TEXT_CHARS ? text : null,
        hidden: groupHidden(runs),
      });
      page.cleanup();
    }
    return pages;
  } catch {
    return null;
  } finally {
    await task.destroy();
  }
}

export async function readPdfText(bytes: Uint8Array): Promise<(string | null)[] | null> {
  const pages = await readPdf(bytes);
  return pages && pages.map((p) => p.text);
}

export type PageTextSource = "pdf" | "model";

export function mergePageText(
  pdfPages: (string | null)[] | null,
  modelPages: string[],
): { page_text: string[]; page_text_source: PageTextSource[] } {
  if (!pdfPages) {
    return { page_text: modelPages, page_text_source: modelPages.map(() => "model") };
  }
  const page_text: string[] = [];
  const page_text_source: PageTextSource[] = [];
  pdfPages.forEach((text, i) => {
    if (text !== null) {
      page_text.push(text);
      page_text_source.push("pdf");
    } else {
      page_text.push(modelPages[i] ?? "");
      page_text_source.push("model");
    }
  });
  return { page_text, page_text_source };
}
