import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createCanvas } from "@napi-rs/canvas";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import QRCode from "qrcode";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { prepareZXingModule, readBarcodes } from "zxing-wasm/reader";
import {
  MAX_PDF_PAGES,
  extractQrCodesFromPdf,
  getPageScale,
  type PdfQrEngine,
  type PdfQrResult,
} from "../pdf-qr";

const A4 = { width: 595, height: 842 };

function tlv(tag: string, value: string): string {
  return tag + String(value.length).padStart(2, "0") + value;
}

function crc16(text: string): string {
  let crc = 0xffff;
  for (const char of text) {
    crc ^= char.charCodeAt(0) << 8;
    for (let i = 0; i < 8; i++)
      crc = (crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

function duitNowPayload(id: number): string {
  const body =
    tlv("00", "02") +
    tlv("01", "11") +
    tlv(
      "26",
      tlv("00", "A0000006150001") +
        tlv("01", "890087") +
        tlv("02", String(id).padStart(20, "0"))
    ) +
    tlv("52", "0000") +
    tlv("53", "458") +
    tlv("58", "MY") +
    tlv("59", `KEDAI TEST ${id}`) +
    tlv("60", "MY") +
    "6304";
  return body + crc16(body);
}

interface QrPlacement {
  text: string;
  x: number;
  y: number;
  size: number;
}

/** Draw a QR as filled rectangles, the way design tools export it */
function vectorQr({ text, x, y, size }: QrPlacement): string {
  const { modules } = QRCode.create(text, { errorCorrectionLevel: "M" });
  const cell = size / modules.size;
  let ops = "0 g\n";
  for (let row = 0; row < modules.size; row++)
    for (let col = 0; col < modules.size; col++)
      if (modules.get(row, col))
        ops += `${x + col * cell} ${y + size - (row + 1) * cell} ${cell} ${cell} re f\n`;
  return ops;
}

/** Draw a QR as an inline grayscale bitmap, like a pasted screenshot */
function bitmapQr({ text, x, y, size }: QrPlacement): string {
  const { modules } = QRCode.create(text, { errorCorrectionLevel: "M" });
  const scale = 4;
  const side = modules.size * scale;
  let hex = "";
  for (let row = 0; row < side; row++)
    for (let col = 0; col < side; col++)
      hex += modules.get(Math.floor(row / scale), Math.floor(col / scale))
        ? "00"
        : "FF";
  return `q ${size} 0 0 ${size} ${x} ${y} cm BI /W ${side} /H ${side} /CS /G /BPC 8 /F /AHx ID ${hex}> EI Q\n`;
}

function buildPdf(pages: string[], { width, height } = A4): Uint8Array {
  const kids = pages.map((_, i) => `${3 + i * 2} 0 R`).join(" ");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Count ${pages.length} /Kids [${kids}] >>`,
    ...pages.flatMap((content, i) => [
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Resources << >> /Contents ${4 + i * 2} 0 R >>`,
      `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    ]),
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = objects.map((body, i) => {
    const offset = pdf.length;
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return offset;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  pdf += offsets
    .map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`)
    .join("");
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new TextEncoder().encode(pdf);
}

function createEngine(overrides?: Partial<PdfQrEngine>): PdfQrEngine {
  return {
    openDocument: (data) => pdfjs.getDocument({ data, verbosity: 0 }),
    readQrCodes: (image) =>
      readBarcodes(image, { formats: ["QRCode"], tryHarder: true }),
    createCanvas: (width, height) =>
      createCanvas(width, height) as unknown as HTMLCanvasElement,
    decodeBlurry: async () => null,
    ...overrides,
  };
}

function extract(
  data: Uint8Array,
  { maxCodes = 10, engine = createEngine(), signal = undefined as AbortSignal | undefined } = {}
): Promise<PdfQrResult> {
  return extractQrCodesFromPdf(data, engine, { maxCodes, signal });
}

function getPayloads(result: PdfQrResult): string[] {
  return result.status === "found" ? result.codes.map((c) => c.payload) : [];
}

beforeAll(async () => {
  const wasm = readFileSync(
    createRequire(import.meta.url).resolve("zxing-wasm/reader/zxing_reader.wasm")
  );
  await prepareZXingModule({
    overrides: { wasmBinary: new Uint8Array(wasm).buffer },
    fireImmediately: true,
  });
});

describe("getPageScale", () => {
  it("renders A4 with a 2048px long side", () => {
    expect(getPageScale(595, 842) * 842).toBeCloseTo(2048);
  });

  it("enlarges long receipts so their QR stays readable", () => {
    expect(getPageScale(226, 1200) * 226).toBeCloseTo(1000);
  });

  it("keeps extreme pages within canvas limits", () => {
    for (const [w, h] of [[10, 14400], [14400, 14400], [1, 1]]) {
      const scale = getPageScale(w, h);
      expect(Math.max(w, h) * scale).toBeLessThanOrEqual(8192.001);
      expect(w * h * scale * scale).toBeLessThanOrEqual(9_000_001);
    }
  });

  it("falls back to 1 for empty pages", () => {
    expect(getPageScale(0, 0)).toBe(1);
  });
});

describe("extractQrCodesFromPdf", () => {
  it("reads a small vector QR in a page corner", async () => {
    const text = duitNowPayload(1);
    const pdf = buildPdf([vectorQr({ text, x: 480, y: 60, size: 50 })]);
    expect(getPayloads(await extract(pdf))).toEqual([text]);
  });

  it("reads a bitmap QR", async () => {
    const text = duitNowPayload(2);
    const pdf = buildPdf([bitmapQr({ text, x: 60, y: 60, size: 90 })]);
    expect(getPayloads(await extract(pdf))).toEqual([text]);
  });

  it("returns every QR on a page in reading order", async () => {
    const texts = [1, 2, 3, 4].map(duitNowPayload);
    const page = texts
      .map((text, i) =>
        vectorQr({
          text,
          x: 60 + (i % 2) * 260,
          y: 450 - Math.floor(i / 2) * 300,
          size: 180,
        })
      )
      .join("");
    expect(getPayloads(await extract(buildPdf([page])))).toEqual(texts);
  });

  it("reports page numbers and drops repeats across pages", async () => {
    const [first, second] = [1, 2].map(duitNowPayload);
    const at = { x: 200, y: 300, size: 150 };
    const result = await extract(
      buildPdf([
        "",
        vectorQr({ text: first, ...at }),
        vectorQr({ text: first, ...at }),
        vectorQr({ text: second, ...at }),
      ])
    );
    expect(
      result.status === "found" &&
        result.codes.map((c) => [c.pageNumber, c.payload])
    ).toEqual([
      [2, first],
      [4, second],
    ]);
  });

  it("returns a crop that still decodes to the same payload", async () => {
    const text = duitNowPayload(3);
    const result = await extract(
      buildPdf([vectorQr({ text, x: 0, y: 742, size: 100 })])
    );
    if (result.status !== "found") throw new Error(result.status);
    const { canvas } = result.codes[0];
    expect(canvas.width).toBe(canvas.height);
    expect(canvas.width).toBeLessThan(400);
    const image = canvas
      .getContext("2d")!
      .getImageData(0, 0, canvas.width, canvas.height);
    const [crop] = await readBarcodes(image, { formats: ["QRCode"] });
    expect(crop.text).toBe(text);
  });

  it("ignores other QR codes next to a DuitNow QR", async () => {
    const text = duitNowPayload(6);
    const pdf = buildPdf([
      vectorQr({ text: "https://example.com/invoice", x: 60, y: 60, size: 90 }) +
        vectorQr({ text, x: 420, y: 60, size: 90 }),
    ]);
    expect(getPayloads(await extract(pdf))).toEqual([text]);
  });

  it("says so when the only QR is not DuitNow", async () => {
    const pdf = buildPdf([
      vectorQr({ text: "https://example.com", x: 60, y: 60, size: 90 }),
    ]);
    expect((await extract(pdf)).status).toBe("notDuitNow");
  });

  it("stops at maxCodes and reports that more exist", async () => {
    const pdf = buildPdf(
      [1, 2, 3].map((id) =>
        vectorQr({ text: duitNowPayload(id), x: 200, y: 300, size: 150 })
      )
    );
    const limited = await extract(pdf.slice(), { maxCodes: 2 });
    expect(limited).toMatchObject({ status: "found", hasMoreCodes: true });
    expect(getPayloads(limited)).toHaveLength(2);

    const exact = await extract(pdf.slice(), { maxCodes: 3 });
    expect(exact).toMatchObject({ status: "found", hasMoreCodes: false });
  });

  it("tries the blurry decoder only when no QR is found", async () => {
    const text = duitNowPayload(8);
    const decodeBlurry = vi.fn(async () => text);
    const engine = createEngine({ decodeBlurry });

    const clear = buildPdf([vectorQr({ text, x: 200, y: 300, size: 150 })]);
    await extract(clear, { engine });
    expect(decodeBlurry).not.toHaveBeenCalled();

    expect(getPayloads(await extract(buildPdf([""]), { engine }))).toEqual([text]);
    expect(decodeBlurry).toHaveBeenCalledTimes(1);
  });

  it("limits the blurry decoder to the first pages", async () => {
    const decodeBlurry = vi.fn(async () => null);
    const result = await extract(buildPdf(Array(5).fill("")), {
      engine: createEngine({ decodeBlurry }),
    });
    expect(result).toEqual({ status: "noQr", hasSkippedPages: false });
    expect(decodeBlurry).toHaveBeenCalledTimes(3);
  });

  it("flags pages beyond the limit as skipped", async () => {
    const readQrCodes = vi.fn(async () => []);
    const result = await extract(buildPdf(Array(MAX_PDF_PAGES + 1).fill("")), {
      engine: createEngine({ readQrCodes }),
    });
    expect(result).toEqual({ status: "noQr", hasSkippedPages: true });
    expect(readQrCodes).toHaveBeenCalledTimes(MAX_PDF_PAGES);
  }, 30_000);

  it("recognises password-protected PDFs", async () => {
    const locked = readFileSync(
      new URL("./fixtures/password-protected.pdf", import.meta.url)
    );
    expect(await extract(new Uint8Array(locked))).toEqual({ status: "password" });
  });

  it("recognises files that are not really PDFs", async () => {
    const data = new TextEncoder().encode("%PDF-1.7 garbage");
    expect(await extract(data)).toEqual({ status: "corrupt" });
  });

  it("stops when aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    const pdf = buildPdf([
      vectorQr({ text: duitNowPayload(1), x: 200, y: 300, size: 150 }),
    ]);
    expect(await extract(pdf, { signal: controller.signal })).toEqual({
      status: "aborted",
    });
  });
});
