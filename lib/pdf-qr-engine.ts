import type { PdfQrEngine } from "@/lib/pdf-qr";
import { preprocessAndDecode } from "@/lib/qr-decode";

/**
 * Decoders pdf.js asks for by name when a PDF holds JPEG 2000, JBIG2 or fax
 * images. Without them those images are silently left blank.
 */
const IMAGE_DECODER_URLS: Record<string, string> = {
  "openjpeg.wasm": new URL(
    "pdfjs-dist/wasm/openjpeg.wasm",
    import.meta.url
  ).toString(),
  "jbig2.wasm": new URL(
    "pdfjs-dist/wasm/jbig2.wasm",
    import.meta.url
  ).toString(),
};

async function fetchImageDecoder({
  filename,
}: {
  filename: string;
}): Promise<Uint8Array> {
  const url = IMAGE_DECODER_URLS[filename];
  if (!url) throw new Error(`No bundled file for ${filename}`);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Unable to load ${filename}`);
  return new Uint8Array(await response.arrayBuffer());
}

/** pdf.js calls this with `new`; returning an object replaces the instance */
function BundledBinaryDataFactory() {
  return { fetch: fetchImageDecoder };
}

async function createEngine(): Promise<PdfQrEngine> {
  // The legacy build carries the polyfills older Safari versions need.
  const [pdfjs, zxing] = await Promise.all([
    import("pdfjs-dist/legacy/build/pdf.mjs"),
    import("zxing-wasm/reader"),
  ]);

  pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    "pdfjs-dist/legacy/build/pdf.worker.min.mjs",
    import.meta.url
  ).toString();

  // zxing-wasm loads from a CDN by default; serve our own copy instead.
  const zxingWasmUrl = new URL(
    "zxing-wasm/reader/zxing_reader.wasm",
    import.meta.url
  ).toString();
  await zxing.prepareZXingModule({
    overrides: { locateFile: () => zxingWasmUrl },
    fireImmediately: true,
  });

  return {
    openDocument: (data) =>
      pdfjs.getDocument({
        data,
        useWorkerFetch: false,
        BinaryDataFactory: BundledBinaryDataFactory,
        verbosity: pdfjs.VerbosityLevel.ERRORS,
      }),
    readQrCodes: (image) =>
      zxing.readBarcodes(image, { formats: ["QRCode"], tryHarder: true }),
    createCanvas: (width, height) => {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      return canvas;
    },
    decodeBlurry: (canvas, signal) =>
      preprocessAndDecode(canvas, { full: true, signal }),
  };
}

let enginePromise: Promise<PdfQrEngine> | null = null;

/** Loads about 1 MB on first use, so call it only once a PDF is picked */
export function loadPdfQrEngine(): Promise<PdfQrEngine> {
  enginePromise ??= createEngine().catch((error) => {
    enginePromise = null;
    throw error;
  });
  return enginePromise;
}
