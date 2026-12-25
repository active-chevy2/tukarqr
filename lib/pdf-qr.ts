import type { PDFDocumentLoadingTask, PDFPageProxy } from "pdfjs-dist";
import type { ReadResult } from "zxing-wasm/reader";
import { isDuitNowQr } from "@/lib/emvco";

export const MAX_PDF_PAGES = 50;

/** Longest page side in pixels: resolves a ~1.8 cm QR printed on A4 */
const TARGET_LONG_SIDE = 2048;
/** Keeps QR codes readable on long, narrow pages such as receipts */
const MIN_SHORT_SIDE = 1000;
const MAX_CANVAS_SIDE = 8192;
/** Below the ~16.7 MP canvas limit on iOS Safari */
const MAX_CANVAS_AREA = 9_000_000;

/** Crop padding, relative to the QR size, so the preview keeps a quiet zone */
const CROP_PADDING = 0.12;

/** Pixels within which two QR codes count as being on the same row */
const ROW_HEIGHT = 64;

/** The blurry-photo decoder is slow, so it only sees a few smaller pages */
const FALLBACK_MAX_PAGES = 3;
const FALLBACK_LONG_SIDE = 1024;
const FALLBACK_BUDGET_MS = 10_000;

/** Browser-only pieces, injected so the scan logic can be tested in Node */
export interface PdfQrEngine {
  openDocument: (data: Uint8Array) => PDFDocumentLoadingTask;
  readQrCodes: (
    image: ImageData
  ) => Promise<Pick<ReadResult, "text" | "position">[]>;
  createCanvas: (width: number, height: number) => HTMLCanvasElement;
  /** Slow decoder for blurry scans; returns at most one payload */
  decodeBlurry: (
    canvas: HTMLCanvasElement,
    signal: AbortSignal
  ) => Promise<string | null>;
}

export interface PdfQrCode {
  payload: string;
  pageNumber: number;
  /** The QR cropped from its page, or the whole page for blurry scans */
  canvas: HTMLCanvasElement;
}

export type PdfQrResult =
  | {
      status: "found";
      codes: PdfQrCode[];
      /** More DuitNow QR codes exist than `maxCodes` */
      hasMoreCodes: boolean;
      hasSkippedPages: boolean;
    }
  | { status: "notDuitNow"; reason: string }
  | { status: "noQr"; hasSkippedPages: boolean }
  | { status: "password" }
  | { status: "corrupt" }
  | { status: "aborted" };

interface ExtractOptions {
  maxCodes: number;
  signal?: AbortSignal;
}

export function getPageScale(width: number, height: number): number {
  const long = Math.max(width, height);
  const short = Math.min(width, height);
  if (!(short > 0)) return 1;
  return Math.min(
    Math.max(TARGET_LONG_SIDE / long, MIN_SHORT_SIDE / short),
    MAX_CANVAS_SIDE / long,
    Math.sqrt(MAX_CANVAS_AREA / (width * height))
  );
}

async function renderPage(
  page: PDFPageProxy,
  scale: number,
  engine: PdfQrEngine
): Promise<HTMLCanvasElement> {
  const viewport = page.getViewport({ scale });
  const canvas = engine.createCanvas(
    Math.max(1, Math.floor(viewport.width)),
    Math.max(1, Math.floor(viewport.height))
  );
  // "print" renders without requestAnimationFrame, which browsers throttle or
  // pause when the tab is in the background.
  await page.render({ canvas, viewport, intent: "print" }).promise;
  return canvas;
}

/** Top to bottom, then left to right, treating nearly level codes as one row */
function compareReadingOrder(
  a: Pick<ReadResult, "position">,
  b: Pick<ReadResult, "position">
): number {
  const rowOf = ({ position }: Pick<ReadResult, "position">) =>
    Math.round(position.topLeft.y / ROW_HEIGHT);
  return rowOf(a) - rowOf(b) || a.position.topLeft.x - b.position.topLeft.x;
}

function releaseCanvas(canvas: HTMLCanvasElement) {
  canvas.width = 0;
  canvas.height = 0;
}

function cropQr(
  source: HTMLCanvasElement,
  position: ReadResult["position"],
  engine: PdfQrEngine
): HTMLCanvasElement {
  const corners = [
    position.topLeft,
    position.topRight,
    position.bottomLeft,
    position.bottomRight,
  ];
  const xs = corners.map((point) => point.x);
  const ys = corners.map((point) => point.y);
  const left = Math.min(...xs);
  const top = Math.min(...ys);
  const size = Math.max(Math.max(...xs) - left, Math.max(...ys) - top, 1);
  const padding = Math.round(size * CROP_PADDING);
  const side = Math.ceil(size) + padding * 2;

  const canvas = engine.createCanvas(side, side);
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, side, side);
  ctx.drawImage(source, padding - left, padding - top);
  return canvas;
}

function getOpenErrorStatus(error: unknown): "password" | "corrupt" | null {
  const name = error instanceof Error ? error.name : "";
  if (name === "PasswordException") return "password";
  if (name === "InvalidPDFException") return "corrupt";
  return null;
}

/**
 * Find DuitNow QR codes in a PDF. Pages are rendered rather than searched for
 * embedded images, because many QR codes are drawn as vector shapes.
 *
 * Throws when the PDF can't be read for a reason unrelated to its content.
 */
export async function extractQrCodesFromPdf(
  data: Uint8Array,
  engine: PdfQrEngine,
  { maxCodes, signal }: ExtractOptions
): Promise<PdfQrResult> {
  const task = engine.openDocument(data);

  try {
    let document;
    try {
      document = await task.promise;
    } catch (error) {
      const status = getOpenErrorStatus(error);
      if (status) return { status };
      throw error;
    }

    const pageCount = Math.min(document.numPages, MAX_PDF_PAGES);
    const hasSkippedPages = document.numPages > pageCount;
    const codes: PdfQrCode[] = [];
    const seenPayloads = new Set<string>();
    let rejectedReason: string | null = null;
    let failedPages = 0;

    /** Returns false once `maxCodes` is exceeded */
    function collect(
      payload: string,
      pageNumber: number,
      createImage: () => HTMLCanvasElement
    ): boolean {
      if (seenPayloads.has(payload)) return true;
      seenPayloads.add(payload);
      const validation = isDuitNowQr(payload);
      if (!validation.valid) {
        rejectedReason ??= validation.reason ?? "";
        return true;
      }
      if (codes.length >= maxCodes) return false;
      codes.push({ payload, pageNumber, canvas: createImage() });
      return true;
    }

    function toFound(hasMoreCodes: boolean): PdfQrResult {
      return {
        status: "found",
        codes,
        hasMoreCodes,
        // When the list is already full, unchecked pages make no difference.
        hasSkippedPages: hasSkippedPages && !hasMoreCodes,
      };
    }

    for (let pageNumber = 1; pageNumber <= pageCount; pageNumber++) {
      if (signal?.aborted) return { status: "aborted" };

      let canvas: HTMLCanvasElement | null = null;
      try {
        const page = await document.getPage(pageNumber);
        const { width, height } = page.getViewport({ scale: 1 });
        canvas = await renderPage(page, getPageScale(width, height), engine);
        page.cleanup();
      } catch {
        // One damaged page should not hide the QR codes on the others.
        failedPages++;
        continue;
      }

      const ctx = canvas.getContext("2d");
      const results = ctx
        ? await engine.readQrCodes(
            ctx.getImageData(0, 0, canvas.width, canvas.height)
          )
        : [];
      const sorted = [...results].sort(compareReadingOrder);
      for (const { text, position } of sorted) {
        const source = canvas;
        const hasRoom = collect(text, pageNumber, () =>
          cropQr(source, position, engine)
        );
        if (!hasRoom) {
          releaseCanvas(canvas);
          return toFound(true);
        }
      }
      releaseCanvas(canvas);
    }

    if (signal?.aborted) return { status: "aborted" };
    if (codes.length > 0) return toFound(false);
    if (rejectedReason !== null)
      return { status: "notDuitNow", reason: rejectedReason };
    if (failedPages === pageCount) return { status: "corrupt" };

    const budget = new AbortController();
    const abortBudget = () => budget.abort();
    const timer = setTimeout(abortBudget, FALLBACK_BUDGET_MS);
    signal?.addEventListener("abort", abortBudget);
    try {
      const fallbackPages = Math.min(pageCount, FALLBACK_MAX_PAGES);
      for (let pageNumber = 1; pageNumber <= fallbackPages; pageNumber++) {
        if (budget.signal.aborted) break;
        const page = await document.getPage(pageNumber).catch(() => null);
        if (!page) continue;
        const { width, height } = page.getViewport({ scale: 1 });
        const canvas = await renderPage(
          page,
          FALLBACK_LONG_SIDE / Math.max(width, height, 1),
          engine
        ).catch(() => null);
        if (!canvas) continue;
        const payload = await engine.decodeBlurry(canvas, budget.signal);
        if (payload) collect(payload, pageNumber, () => canvas);
        if (codes.length > 0) return toFound(false);
        releaseCanvas(canvas);
      }
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", abortBudget);
    }

    if (signal?.aborted) return { status: "aborted" };
    return rejectedReason !== null
      ? { status: "notDuitNow", reason: rejectedReason }
      : { status: "noQr", hasSkippedPages };
  } finally {
    await task.destroy();
  }
}
