"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  startTransition,
} from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { toast } from "sonner";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { Button, actionButtonClassName } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useMediaQuery } from "@/hooks/use-media-query";
import { useT } from "@/lib/i18n";
import { LanguageSwitcher } from "@/components/language-switcher";
import { ResponsiveModal } from "@/components/responsive-modal";
import { HowToStart } from "@/components/onboarding/how-to-start";
import { PrivacyPolicy } from "@/components/onboarding/privacy-policy";
import { ExportRatingPrompt, type RatingContentPhase } from "@/components/export-rating-prompt";
import { hasSubmittedRating } from "@/lib/export-rating";
import { trackQrDecode, trackQrDecodeFail } from "@/lib/analytics";
import {
  QrUploadZone,
  type UploadItem,
} from "@/components/qr-upload-zone";
import { QrResultList } from "@/components/qr-result-card";
import { QrResultCardSingle } from "@/components/qr-result-card-single";
import { QrExportConfigForm } from "@/components/qr-export-config-form";
import {
  MAX_FILE_SIZE_BYTES,
  MAX_IMAGE_DIMENSION,
  MAX_IMAGE_DIMENSION_HARD,
  SUPPORTED_MIME_TYPES,
  SUPPORTED_EXTENSIONS,
  isHeicFile,
  isPdfFile,
  convertHeicToJpeg,
} from "@/lib/image-validation";
import { preprocessAndDecode } from "@/lib/qr-decode";
import {
  MAX_PDF_PAGES,
  extractQrCodesFromPdf,
  type PdfQrCode,
  type PdfQrResult,
} from "@/lib/pdf-qr";
import { loadPdfQrEngine } from "@/lib/pdf-qr-engine";
import {
  isDuitNowQr,
  parseEmvCoMerchantName,
  parseEmvCoBankName,
} from "@/lib/emvco";
import {
  getPrimaryColor,
  buildPlainRenderOptions,
  buildDuitnowRenderOptions,
  type QrExportLayout,
} from "@/lib/qr-render";
import {
  loadExportSettings,
  saveExportSettings,
  loadSkipExportSettingsPrompt,
  saveSkipExportSettingsPrompt,
} from "@/lib/export-settings";
import { Checkbox } from "@/components/ui/checkbox";
import {
  runQrExportAction,
  type QrExportAction,
} from "@/lib/qr-export-actions";

const MAX_BATCH_SIZE = 10;
const CONCURRENCY_LIMIT_DESKTOP = 2;
const CONCURRENCY_LIMIT_MOBILE = 1;
const YIELD_BETWEEN_CHUNKS_MS = 16;

function createItem(
  file: File,
  source: "upload" | "camera" = "upload"
): UploadItem & { payload?: string } {
  return {
    id: `${file.name}-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    file,
    status: "pending",
    progress: 0,
    source,
  };
}

/** Turn a QR found in a PDF into a finished item, previewed as its crop */
async function createPdfResultItem(
  pdf: File,
  { payload, pageNumber, canvas }: PdfQrCode
): Promise<UploadItem & { payload: string }> {
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/png")
  );
  if (!blob) throw new Error("Unable to create the QR preview");
  const baseName = pdf.name.replace(/\.pdf$/i, "");
  const file = new File([blob], `${baseName}-p${pageNumber}.png`, {
    type: "image/png",
  });
  return { ...createItem(file), status: "success", progress: 100, payload };
}

function isPageScrollable(): boolean {
  if (typeof window === "undefined") return false;
  return document.documentElement.scrollHeight > window.innerHeight + 1;
}

function scrollToResultCard(
  resultCardRef: React.RefObject<HTMLDivElement | null>
) {
  if (!isPageScrollable()) return;
  const el = resultCardRef.current;
  if (!el) return;

  requestAnimationFrame(() => {
    const top = el.getBoundingClientRect().top + window.scrollY;
    window.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
    el.focus({ preventScroll: true });
  });
}

function mapDecodeErrorToMessage(
  raw: string,
  t: (key: string, params?: Record<string, string | number>) => string
): string {
  if (raw.includes("30MB")) return t("errors.decode.tooLargeSize");
  if (raw.includes("4096px")) return t("errors.decode.tooLargeResolution");
  if (
    raw.includes("Format imej tidak disokong") ||
    raw.includes("Unsupported file")
  )
    return t("errors.decode.unsupportedFormat");
  if (
    raw.includes("Gagal memuatkan imej") ||
    raw.includes("Gagal menukar HEIC")
  )
    return t("errors.decode.corruptFile");
  if (raw.includes("Tiada QR dikesan")) return t("errors.decode.noQr");
  if (
    raw.includes("bukan DuitNow QR pembayaran") ||
    raw.includes("Hanya kod DuitNow") ||
    raw.includes("not a DuitNow")
  )
    return t("errors.duitnow.notDuitNow");
  if (
    raw.includes("Kod DuitNow QR tidak sah atau rosak") ||
    raw.includes("invalid or damaged")
  )
    return t("errors.duitnow.invalidOrCorruptHint");
  if (
    raw.includes("Format DuitNow QR tidak sah") ||
    raw.includes("Invalid DuitNow QR")
  )
    return t("errors.duitnow.invalidFormatHint");
  if (
    raw.includes("tidak jelas") ||
    raw.includes("berkilat") ||
    raw.includes("kabur") ||
    raw.includes("Ralat semasa dekod") ||
    raw.includes("blurry")
  )
    return t("errors.decode.blurry");
  return raw;
}

export function QrApp() {
  const t = useT();
  const pathname = usePathname();
  const router = useRouter();
  const isDownloadRoute = pathname === "/download";
  const isHomeRoute = pathname === "/";

  const [activeTab, setActiveTab] = useState("upload");
  const [results, setResults] = useState<
    (UploadItem & { payload?: string })[]
  >([]);
  const [qrFgColor, setQrFgColor] = useState("#000000");
  const [configOpen, setConfigOpen] = useState(false);
  const [configMode, setConfigMode] = useState<"manual" | "export">("manual");
  const [skipExportPromptChecked, setSkipExportPromptChecked] = useState(false);
  const [exportSheetOpen, setExportSheetOpen] = useState(false);
  const [exportSheetTarget, setExportSheetTarget] = useState<
    "single" | string | null
  >(null);
  const [alertDismissed, setAlertDismissed] = useState(false);
  const [howToStartOpen, setHowToStartOpen] = useState(false);
  const [privacyPolicyOpen, setPrivacyPolicyOpen] = useState(false);
  const [ratingOpen, setRatingOpen] = useState(false);
  const [ratingContentPhase, setRatingContentPhase] =
    useState<RatingContentPhase>("initial");
  const [qrStyle, setQrStyle] = useState<"classic" | "rounded">("classic");
  const [showBankName, setShowBankName] = useState(true);
  const [outerBg, setOuterBg] = useState<"white" | "transparent">("white");
  const [exportRatio, setExportRatio] = useState<"1:1" | "3:4">("1:1");
  const [exportLayout, setExportLayout] = useState<QrExportLayout>("duitnow");
  const [exportLoadingAction, setExportLoadingAction] =
    useState<QrExportAction | null>(null);

  const isDesktop = useMediaQuery("(min-width: 768px)");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const decodeAbortRef = useRef<AbortController | null>(null);
  const resultCardRef = useRef<HTMLDivElement>(null);
  const singleQrSvgRef = useRef<SVGSVGElement | null>(null);
  const processingRef = useRef(false);
  const successBaselineRef = useRef(0);
  const skipSettingsSaveRef = useRef(true);
  const prevPathnameRef = useRef(pathname);
  const skipDownloadNavRef = useRef(false);

  useEffect(() => {
    setQrFgColor(getPrimaryColor());
    const settings = loadExportSettings();
    setExportLayout(settings.exportLayout);
    setQrStyle(settings.qrStyle);
    setShowBankName(settings.showBankName);
    setOuterBg(settings.outerBg);
    setExportRatio(settings.exportRatio);
  }, []);

  useEffect(() => {
    if (skipSettingsSaveRef.current) {
      skipSettingsSaveRef.current = false;
      return;
    }
    saveExportSettings({
      exportLayout,
      qrStyle,
      showBankName,
      outerBg,
      exportRatio,
    });
  }, [exportLayout, qrStyle, showBankName, outerBg, exportRatio]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const stored = localStorage.getItem("qrkita-alert-dismissed");
    if (stored === "true") setAlertDismissed(true);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const completed = localStorage.getItem("qrkita-onboarding-completed");
    if (completed !== "true") setHowToStartOpen(true);
  }, []);

  const prevResultsLengthRef = useRef(results.length);
  useEffect(() => {
    if (prevResultsLengthRef.current > 0 && results.length === 0) {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
    prevResultsLengthRef.current = results.length;
  }, [results.length]);

  function dismissAlert() {
    setAlertDismissed(true);
    if (typeof window !== "undefined") {
      localStorage.setItem("qrkita-alert-dismissed", "true");
    }
  }

  function openManualConfig() {
    setConfigMode("manual");
    setConfigOpen(true);
  }

  function openExportConfig(target: "single" | string) {
    setExportSheetTarget(target);
    if (loadSkipExportSettingsPrompt()) {
      setExportSheetOpen(true);
      return;
    }
    setConfigMode("export");
    setSkipExportPromptChecked(false);
    setConfigOpen(true);
  }

  function handleConfigOpenChange(open: boolean) {
    setConfigOpen(open);
    if (!open) {
      setConfigMode("manual");
      setSkipExportPromptChecked(false);
    }
  }

  function handleConfigNext() {
    if (skipExportPromptChecked) saveSkipExportSettingsPrompt(true);
    setConfigOpen(false);
    setConfigMode("manual");
    setSkipExportPromptChecked(false);
    setExportSheetOpen(true);
  }

  function handleExportSheetOpenChange(open: boolean) {
    setExportSheetOpen(open);
    if (!open) setExportSheetTarget(null);
  }

  function handleExportLayoutChange(layout: QrExportLayout) {
    setExportLayout(layout);
    if (layout === "plain") {
      setExportRatio("1:1");
      setOuterBg("white");
    }
  }

  function maybeOpenRatingPrompt() {
    if (!hasSubmittedRating()) {
      setRatingContentPhase("initial");
      setRatingOpen(true);
    }
  }

  function handleRatingOpenChange(open: boolean) {
    setRatingOpen(open);
    if (!open) setRatingContentPhase("initial");
  }

  async function handleSingleExportAction(action: QrExportAction) {
    const svg = singleQrSvgRef.current;
    if (!svg || !singleResult || exportLoadingAction) return;

    const merchantName = parseEmvCoMerchantName(singleResult.payload);
    const bankName = parseEmvCoBankName(singleResult.payload);
    const renderOptions =
      exportLayout === "plain"
        ? buildPlainRenderOptions()
        : buildDuitnowRenderOptions(
            merchantName,
            bankName,
            showBankName,
            exportRatio,
            outerBg
          );

    setExportLoadingAction(action);

    try {
      await runQrExportAction(action, svg, renderOptions, merchantName);
      maybeOpenRatingPrompt();
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      if (action === "copy") {
        toast.error(t("export.toast.copyFail.title"), {
          description: t("export.toast.copyFail.description"),
        });
      } else if (action === "share") {
        toast.error(t("export.toast.shareFail.title"), {
          description: t("export.toast.shareFail.description"),
        });
      }
    } finally {
      setExportLoadingAction(null);
    }
  }

  function handleHowToStartNext() {
    setHowToStartOpen(false);
    setPrivacyPolicyOpen(true);
  }

  function handlePrivacyPolicyDone() {
    setPrivacyPolicyOpen(false);
    if (typeof window !== "undefined") {
      localStorage.setItem("qrkita-onboarding-completed", "true");
    }
  }

  const updateItem = useCallback(
    (id: string, updates: Partial<UploadItem & { payload?: string }>) => {
      setResults((prev) =>
        prev.map((r) => (r.id === id ? { ...r, ...updates } : r))
      );
    },
    []
  );

  const processSingleFile = useCallback(
    async (
      item: UploadItem & { payload?: string },
      fromCamera: boolean,
      signal: AbortSignal,
      canvasOverride?: HTMLCanvasElement | null,
      preloaded?: { img: HTMLImageElement; url: string },
      batchSize = 1
    ): Promise<boolean> => {
      const { id, file } = item;

      const isFormatValid =
        (file.type && SUPPORTED_MIME_TYPES.includes(file.type)) ||
        SUPPORTED_EXTENSIONS.test(file.name);
      if (!isFormatValid) {
        const err = mapDecodeErrorToMessage("Format imej tidak disokong.", t);
        updateItem(id, {
          status: "failed",
          progress: 100,
          error: err,
        });
        if (batchSize <= 1) toast.error(err);
        return false;
      }

      if (file.size > MAX_FILE_SIZE_BYTES) {
        const err = mapDecodeErrorToMessage(
          "Imej terlalu besar (maks 30MB).",
          t
        );
        updateItem(id, {
          status: "failed",
          progress: 100,
          error: err,
        });
        if (batchSize <= 1) toast.error(err);
        return false;
      }

      updateItem(id, { status: "decoding", progress: 0 });

      const runDecode = async (img: HTMLImageElement, cleanup: () => void) => {
        let progressInterval: ReturnType<typeof setInterval> | null = null;
        try {
          const canvas = canvasOverride ?? canvasRef.current;
          if (!canvas || signal.aborted) {
            cleanup();
            return false;
          }

          updateItem(id, { progress: 25 });

          let w = img.width;
          let h = img.height;

          if (w > MAX_IMAGE_DIMENSION_HARD || h > MAX_IMAGE_DIMENSION_HARD) {
            const err = mapDecodeErrorToMessage(
              "Imej terlalu besar (maks 4096px).",
              t
            );
            updateItem(id, {
              status: "failed",
              progress: 100,
              error: err,
            });
            if (batchSize <= 1) toast.error(err);
            cleanup();
            return false;
          }

          if (w > MAX_IMAGE_DIMENSION || h > MAX_IMAGE_DIMENSION) {
            const ratio = Math.min(
              MAX_IMAGE_DIMENSION / w,
              MAX_IMAGE_DIMENSION / h
            );
            w = Math.round(w * ratio);
            h = Math.round(h * ratio);
          }

          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext("2d");
          if (!ctx) {
            cleanup();
            return false;
          }

          ctx.drawImage(img, 0, 0, w, h);
          updateItem(id, { progress: 45 });

          const progressIntervalMs = batchSize >= 5 ? 300 : 200;
          progressInterval = setInterval(() => {
            if (signal.aborted) return;
            startTransition(() => {
              setResults((prev) =>
                prev.map((r) => {
                  if (r.id !== id || r.status !== "decoding") return r;
                  const next = Math.min(90, r.progress + 10);
                  return { ...r, progress: next };
                })
              );
            });
          }, progressIntervalMs);

          let payload: string | null = null;
          if (fromCamera) {
            payload = await preprocessAndDecode(canvas, {
              full: false,
              signal,
            });
            if (!payload) {
              payload = await preprocessAndDecode(canvas, {
                full: true,
                signal,
              });
            }
          } else {
            payload = await preprocessAndDecode(canvas, {
              full: true,
              signal,
            });
          }

          if (progressInterval) clearInterval(progressInterval);
          cleanup();

          if (signal.aborted) return false;

          if (payload) {
            const validation = isDuitNowQr(payload);
            if (validation.valid) {
              updateItem(id, {
                status: "success",
                progress: 100,
                payload,
              });
              return true;
            }
            const err = mapDecodeErrorToMessage(validation.reason ?? "", t);
            updateItem(id, {
              status: "failed",
              progress: 100,
              error: err,
            });
            if (batchSize <= 1) toast.error(err);
            return false;
          }
          const err = mapDecodeErrorToMessage("Tiada QR dikesan.", t);
          updateItem(id, {
            status: "failed",
            progress: 100,
            error: err,
          });
          if (batchSize <= 1) toast.error(err);
          return false;
        } catch {
          if (progressInterval) clearInterval(progressInterval);
          if (!signal.aborted) {
            const err = mapDecodeErrorToMessage("Ralat semasa dekod.", t);
            updateItem(id, {
              status: "failed",
              progress: 100,
              error: err,
            });
            if (batchSize <= 1) toast.error(err);
          }
          return false;
        }
      };

      if (preloaded) {
        return runDecode(preloaded.img, () =>
          URL.revokeObjectURL(preloaded!.url)
        );
      }

      let blobToUse: Blob = file;
      if (isHeicFile(file)) {
        try {
          blobToUse = await convertHeicToJpeg(file);
        } catch {
          const err = mapDecodeErrorToMessage("Gagal menukar HEIC.", t);
          updateItem(id, {
            status: "failed",
            progress: 100,
            error: err,
          });
          if (batchSize <= 1) toast.error(err);
          return false;
        }
      }

      updateItem(id, { progress: 10 });
      const imageUrl = URL.createObjectURL(blobToUse);
      const img = new Image();

      const cleanup = () => {
        URL.revokeObjectURL(imageUrl);
      };

      return new Promise<boolean>((resolve) => {
        img.onerror = () => {
          cleanup();
          const err = mapDecodeErrorToMessage("Gagal memuatkan imej.", t);
          updateItem(id, {
            status: "failed",
            progress: 100,
            error: err,
          });
          if (batchSize <= 1) toast.error(err);
          resolve(false);
        };

        img.onload = async () => {
          const ok = await runDecode(img, cleanup);
          resolve(ok);
        };

        img.src = imageUrl;
      });
    },
    [updateItem, t]
  );

  const processPdf = useCallback(
    async (
      item: UploadItem & { payload?: string },
      signal: AbortSignal,
      maxCodes: number,
      batchSize: number
    ): Promise<number> => {
      const { id, file } = item;

      function fail(error: string): number {
        updateItem(id, { status: "failed", progress: 100, error });
        if (batchSize <= 1) toast.error(error);
        return 0;
      }

      updateItem(id, { status: "decoding", progress: 0 });

      let result: PdfQrResult;
      let items: (UploadItem & { payload: string })[] = [];
      try {
        const [engine, buffer] = await Promise.all([
          loadPdfQrEngine(),
          file.arrayBuffer(),
        ]);
        result = await extractQrCodesFromPdf(new Uint8Array(buffer), engine, {
          maxCodes,
          signal,
        });
        if (result.status === "found") {
          items = await Promise.all(
            result.codes.map((code) => createPdfResultItem(file, code))
          );
        }
      } catch {
        return signal.aborted ? 0 : fail(t("errors.pdf.readFail"));
      }
      if (signal.aborted) return 0;

      switch (result.status) {
        case "aborted":
          return 0;
        case "password":
          return fail(t("errors.pdf.password"));
        case "corrupt":
          return fail(t("errors.pdf.corrupt"));
        case "notDuitNow":
          return fail(mapDecodeErrorToMessage(result.reason, t));
        case "noQr":
          if (result.hasSkippedPages)
            toast.warning(t("upload.toast.pdfPageLimit", { n: MAX_PDF_PAGES }));
          return fail(t("errors.pdf.noQr"));
        case "found":
          setResults((prev) =>
            prev.flatMap((r) => (r.id === id ? items : [r]))
          );
          if (result.hasMoreCodes)
            toast.warning(t("upload.toast.pdfCodeLimit", { n: MAX_BATCH_SIZE }));
          if (result.hasSkippedPages)
            toast.warning(t("upload.toast.pdfPageLimit", { n: MAX_PDF_PAGES }));
          return items.length;
      }
    },
    [updateItem, t]
  );

  const processQueue = useCallback(
    async (currentResults: (UploadItem & { payload?: string })[]) => {
      if (processingRef.current) return;

      const allPending = currentResults.filter((r) => r.status === "pending");
      if (allPending.length === 0) return;
      const pendingPdfs = allPending.filter((r) => isPdfFile(r.file));
      const pending = allPending.filter((r) => !isPdfFile(r.file));

      processingRef.current = true;
      decodeAbortRef.current?.abort();
      decodeAbortRef.current = new AbortController();
      const signal = decodeAbortRef.current.signal;

      let pdfSuccess = 0;
      let pdfFail = 0;
      let itemCount = currentResults.length;
      for (const item of pendingPdfs) {
        if (signal.aborted) break;
        // The PDF's own slot is freed when its QR codes take its place.
        const found = await processPdf(
          item,
          signal,
          Math.max(1, MAX_BATCH_SIZE - itemCount + 1),
          allPending.length
        );
        if (signal.aborted) break;
        if (found > 0) {
          pdfSuccess += found;
          itemCount += found - 1;
        } else {
          pdfFail += 1;
        }
      }

      const isMobile = typeof window !== "undefined" && window.innerWidth < 768;
      const concurrency = isMobile
        ? CONCURRENCY_LIMIT_MOBILE
        : CONCURRENCY_LIMIT_DESKTOP;

      const canvasPool = Array.from(
        { length: Math.min(concurrency, pending.length) },
        () => document.createElement("canvas")
      );

      async function preloadChunk(
        items: (UploadItem & { payload?: string })[]
      ): Promise<{ img: HTMLImageElement; url: string }[] | null> {
        if (signal.aborted || !items.length) return null;
        const results: { img: HTMLImageElement; url: string }[] = [];
        for (const item of items) {
          if (signal.aborted) {
            results.forEach((r) => URL.revokeObjectURL(r.url));
            return null;
          }
          let blob: Blob = item.file;
          if (isHeicFile(item.file)) {
            try {
              blob = await convertHeicToJpeg(item.file);
            } catch {
              results.forEach((r) => URL.revokeObjectURL(r.url));
              return null;
            }
          }
          const url = URL.createObjectURL(blob);
          const img = new Image();
          try {
            await new Promise<void>((resolve, reject) => {
              img.onload = () => resolve();
              img.onerror = () => reject(new Error("Load failed"));
              img.src = url;
            });
            if (signal.aborted) {
              URL.revokeObjectURL(url);
              results.forEach((r) => URL.revokeObjectURL(r.url));
              return null;
            }
            results.push({ img, url });
          } catch {
            URL.revokeObjectURL(url);
            results.forEach((r) => URL.revokeObjectURL(r.url));
            return null;
          }
        }
        return results;
      }

      let uploadSuccess = 0;
      let cameraSuccess = 0;
      let uploadFail = 0;
      let cameraFail = 0;
      let nextPreload: Promise<{ img: HTMLImageElement; url: string }[] | null> =
        pending.length > concurrency
          ? preloadChunk(
              pending.slice(concurrency, 2 * concurrency)
            )
          : Promise.resolve(null);
      let preloadedForCurrent: { img: HTMLImageElement; url: string }[] | null =
        null;

      for (let i = 0; i < pending.length; i += concurrency) {
        if (signal.aborted) break;
        const chunk = pending.slice(i, i + concurrency);
        const preloaded = await nextPreload;
        nextPreload =
          i + 2 * concurrency < pending.length
            ? preloadChunk(
                pending.slice(
                  i + 2 * concurrency,
                  i + 3 * concurrency
                )
              )
            : Promise.resolve(null);
        const toUse = preloadedForCurrent;
        preloadedForCurrent = preloaded;
        const outcomes = await Promise.all(
          chunk.map((item, j) =>
            processSingleFile(
              item,
              item.source === "camera",
              signal,
              canvasPool[j] ?? undefined,
              toUse?.[j],
              allPending.length
            )
          )
        );
        if (toUse) {
          toUse.forEach((p) => URL.revokeObjectURL(p.url));
        }
        outcomes.forEach((ok, index) => {
          const isCamera = chunk[index]?.source === "camera";
          if (ok) {
            if (isCamera) cameraSuccess += 1;
            else uploadSuccess += 1;
            return;
          }
          if (isCamera) cameraFail += 1;
          else uploadFail += 1;
        });
        await new Promise<void>((resolve) =>
          setTimeout(resolve, YIELD_BETWEEN_CHUNKS_MS)
        );
      }

      processingRef.current = false;
      // Files added while this batch ran, or cut off when it was aborted, are
      // still waiting. A new array re-runs the effect that starts the queue.
      const wasAborted = signal.aborted;
      setResults((prev) => {
        const isWaiting = (r: UploadItem) =>
          r.status === "pending" || (wasAborted && r.status === "decoding");
        if (!prev.some(isWaiting)) return prev;
        return prev.map((r) =>
          isWaiting(r) ? { ...r, status: "pending", progress: 0 } : r
        );
      });

      const successCount = uploadSuccess + cameraSuccess + pdfSuccess;
      if (uploadSuccess > 0) {
        trackQrDecode({ count: uploadSuccess, source: "upload" });
      }
      if (cameraSuccess > 0) {
        trackQrDecode({ count: cameraSuccess, source: "camera" });
      }
      if (pdfSuccess > 0) {
        trackQrDecode({ count: pdfSuccess, source: "pdf" });
      }
      if (pdfFail > 0) {
        trackQrDecodeFail({ count: pdfFail, source: "pdf" });
      }
      if (uploadFail > 0) {
        trackQrDecodeFail({ count: uploadFail, source: "upload" });
      }
      if (cameraFail > 0) {
        trackQrDecodeFail({ count: cameraFail, source: "camera" });
      }
      if (successCount > 0) {
        toast.success(t("upload.toast.decodeSuccess", { n: successCount }));
      }
    },
    [processSingleFile, processPdf, t]
  );

  useEffect(() => {
    const hasPending = results.some((r) => r.status === "pending");
    if (hasPending && !processingRef.current) {
      processQueue(results);
    }
  }, [results, processQueue]);

  function handleFilesSelect(
    files: File[],
    source: "upload" | "camera" = "upload"
  ) {
    if (!files.length) return;

    const validFiles = files.filter((f) => {
      const valid =
        (f.type && SUPPORTED_MIME_TYPES.includes(f.type)) ||
        SUPPORTED_EXTENSIONS.test(f.name);
      if (!valid) {
        toast.error(t("upload.toast.unsupportedFormat"));
        return false;
      }
      if (f.size > MAX_FILE_SIZE_BYTES) {
        toast.error(
          mapDecodeErrorToMessage("Imej terlalu besar (maks 30MB).", t)
        );
        return false;
      }
      return true;
    });

    if (!validFiles.length) return;

    const freeSlots = Math.max(0, MAX_BATCH_SIZE - results.length);
    const toAdd = validFiles
      .slice(0, freeSlots)
      .map((file) => createItem(file, source));

    if (validFiles.length > freeSlots) {
      toast.error(t("upload.toast.batchLimit", { n: MAX_BATCH_SIZE }));
    }

    successBaselineRef.current = results.filter(
      (r) => r.status === "success" && r.payload
    ).length;
    setResults((prev) => [...prev, ...toAdd]);
  }

  function handleDragOver(e: React.DragEvent) {
    e.preventDefault();
  }

  function handleReset() {
    decodeAbortRef.current?.abort();
    successBaselineRef.current = 0;
    setResults([]);
    if (fileInputRef.current) fileInputRef.current.value = "";
    if (cameraInputRef.current) cameraInputRef.current.value = "";
  }

  function handleRemoveItem(id: string) {
    const item = results.find((r) => r.id === id);
    if (item?.status === "decoding") {
      decodeAbortRef.current?.abort();
    }
    setResults((prev) => prev.filter((r) => r.id !== id));
  }

  const successfulResults = results.filter(
    (r): r is UploadItem & { payload: string } =>
      r.status === "success" && !!r.payload
  );
  const isProcessingComplete =
    results.length > 0 &&
    !results.some((r) => r.status === "pending" || r.status === "decoding");
  const isSingleMode = results.length === 1;
  const singleResult = successfulResults.length === 1 ? successfulResults[0] : null;

  const isDecoding = results.some(
    (r) => r.status === "pending" || r.status === "decoding"
  );

  useEffect(() => {
    const prevPathname = prevPathnameRef.current;
    prevPathnameRef.current = pathname;
    if (prevPathname === "/download" && pathname === "/" && results.length > 0) {
      skipDownloadNavRef.current = true;
      handleReset();
    }
  }, [pathname, results.length]);

  useEffect(() => {
    if (skipDownloadNavRef.current) {
      skipDownloadNavRef.current = false;
      return;
    }
    if (
      isHomeRoute &&
      isProcessingComplete &&
      successfulResults.length > 0
    ) {
      router.push("/download");
    }
  }, [isHomeRoute, isProcessingComplete, successfulResults.length, router]);

  useEffect(() => {
    if (isDownloadRoute && results.length === 0) {
      router.replace("/");
    }
  }, [isDownloadRoute, results.length, router]);

  useEffect(() => {
    if (!isDownloadRoute || !isProcessingComplete) return;
    if (successfulResults.length <= successBaselineRef.current) return;

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        scrollToResultCard(resultCardRef);
        successBaselineRef.current = successfulResults.length;
      });
    });
  }, [isDownloadRoute, isProcessingComplete, successfulResults.length]);

  return (
    <main className="bg-background flex min-h-dvh flex-col px-4 py-8 sm:py-12">
      <div className="mx-auto flex w-full max-w-[800px] flex-1 flex-col gap-6">
        {!isDownloadRoute && (
          <div className="text-center space-y-2">
            <h1 className="inline-flex items-center justify-center rounded-full bg-primary px-5 py-2 text-[22px] md:text-[26px] font-semibold leading-[1.25] tracking-[-0.015em] text-primary-foreground">
              {t("hero.brand")}
            </h1>
            <p className="text-[14px] md:text-[16px] leading-[1.6] text-muted-foreground text-balance">
              {t("hero.tagline")}
            </p>
          </div>
        )}

        {isDownloadRoute && singleResult && isSingleMode && isProcessingComplete && (
            <QrResultCardSingle
              resultCardRef={resultCardRef}
              qrPayload={singleResult.payload}
              qrFgColor={qrFgColor}
              qrStyle={qrStyle}
              showBankName={showBankName}
              outerBg={outerBg}
              exportRatio={exportRatio}
              exportLayout={exportLayout}
              alertDismissed={alertDismissed}
              onDismissAlert={dismissAlert}
              onDownload={() => handleSingleExportAction("download")}
              onCopy={() => handleSingleExportAction("copy")}
              onShare={() => handleSingleExportAction("share")}
              onConfigOpen={openManualConfig}
              onRequestExport={() => openExportConfig("single")}
              exportSheetOpen={
                exportSheetTarget === "single" && exportSheetOpen
              }
              onExportSheetOpenChange={handleExportSheetOpenChange}
              isLoading={exportLoadingAction !== null}
              loadingAction={exportLoadingAction}
              svgRefCallback={(el) => {
                singleQrSvgRef.current = el;
              }}
              disabled={isDecoding}
            />
          )}

        {isDownloadRoute && results.length > 1 && successfulResults.length >= 1 && (
            <QrResultList
              resultCardRef={resultCardRef}
              results={successfulResults}
              qrFgColor={qrFgColor}
              qrStyle={qrStyle}
              showBankName={showBankName}
              outerBg={outerBg}
              exportRatio={exportRatio}
              exportLayout={exportLayout}
              alertDismissed={alertDismissed}
              onDismissAlert={dismissAlert}
              onConfigOpen={openManualConfig}
              onRequestExport={openExportConfig}
              exportSheetTarget={exportSheetTarget}
              exportSheetOpen={exportSheetOpen}
              onExportSheetOpenChange={handleExportSheetOpenChange}
              disabled={isDecoding}
              onExportSuccess={maybeOpenRatingPrompt}
            />
          )}

        <QrUploadZone
          fileInputRef={fileInputRef}
          cameraInputRef={cameraInputRef}
          activeTab={activeTab}
          onTabChange={(val) => {
            setActiveTab(val);
            handleReset();
          }}
          onFilesSelect={handleFilesSelect}
          onDragOver={handleDragOver}
          items={results}
          onReset={handleReset}
          onRemoveItem={handleRemoveItem}
          defaultCollapsed={isProcessingComplete && !isSingleMode}
          isSingleMode={isSingleMode}
        />

        <canvas ref={canvasRef} className="hidden" />

        {isDesktop ? (
          <Dialog open={configOpen} onOpenChange={handleConfigOpenChange}>
            <DialogContent className="sm:max-w-[425px]">
              <DialogHeader>
                <DialogTitle>{t("export.settings.title")}</DialogTitle>
                <DialogDescription>
                  {t("export.settings.description")}
                </DialogDescription>
              </DialogHeader>
              <QrExportConfigForm
                exportLayout={exportLayout}
                onExportLayoutChange={handleExportLayoutChange}
                qrStyle={qrStyle}
                onQrStyleChange={setQrStyle}
                showBankName={showBankName}
                onShowBankNameChange={setShowBankName}
                outerBg={outerBg}
                onOuterBgChange={setOuterBg}
                exportRatio={exportRatio}
                onExportRatioChange={setExportRatio}
              />
              {configMode === "export" && (
                <DialogFooter className="flex-col gap-3 sm:flex-col">
                  <label
                    htmlFor="skip-export-settings-dialog"
                    className="flex w-full cursor-pointer items-center gap-2 text-sm text-foreground"
                  >
                    <Checkbox
                      id="skip-export-settings-dialog"
                      checked={skipExportPromptChecked}
                      onCheckedChange={(checked) =>
                        setSkipExportPromptChecked(checked === true)
                      }
                    />
                    {t("export.settings.skipPrompt")}
                  </label>
                  <Button
                    size="lg"
                    onClick={handleConfigNext}
                    className={cn(
                      actionButtonClassName,
                      "w-full focus:outline-none focus-visible:outline-none focus-visible:ring-0"
                    )}
                  >
                    {t("export.settings.next")}
                  </Button>
                </DialogFooter>
              )}
            </DialogContent>
          </Dialog>
        ) : (
          <Drawer open={configOpen} onOpenChange={handleConfigOpenChange}>
            <DrawerContent className="h-auto overflow-hidden !max-h-[min(92dvh,100%)] data-[vaul-drawer-direction=bottom]:!max-h-[min(92dvh,100%)]">
              <div className="mx-auto flex min-h-0 w-full max-w-lg flex-1 flex-col overflow-y-auto overscroll-contain pb-[env(safe-area-inset-bottom)]">
                <DrawerHeader>
                  <DrawerTitle>{t("export.settings.title")}</DrawerTitle>
                  <DrawerDescription>
                    {t("export.settings.description")}
                  </DrawerDescription>
                </DrawerHeader>
                <div className="px-4 pb-2">
                  <QrExportConfigForm
                    exportLayout={exportLayout}
                    onExportLayoutChange={handleExportLayoutChange}
                    qrStyle={qrStyle}
                    onQrStyleChange={setQrStyle}
                    showBankName={showBankName}
                    onShowBankNameChange={setShowBankName}
                    outerBg={outerBg}
                    onOuterBgChange={setOuterBg}
                    exportRatio={exportRatio}
                    onExportRatioChange={setExportRatio}
                    showBankNameId="show-bank-name-drawer"
                  />
                </div>
                {configMode === "export" && (
                  <DrawerFooter className="gap-3 pt-2">
                    <label
                      htmlFor="skip-export-settings-drawer"
                      className="flex w-full cursor-pointer items-center gap-2 text-sm text-foreground"
                    >
                      <Checkbox
                        id="skip-export-settings-drawer"
                        checked={skipExportPromptChecked}
                        onCheckedChange={(checked) =>
                          setSkipExportPromptChecked(checked === true)
                        }
                      />
                      {t("export.settings.skipPrompt")}
                    </label>
                    <Button
                      size="lg"
                      onClick={handleConfigNext}
                      className={cn(
                        actionButtonClassName,
                        "w-full focus:outline-none focus-visible:outline-none focus-visible:ring-0"
                      )}
                    >
                      {t("export.settings.next")}
                    </Button>
                  </DrawerFooter>
                )}
              </div>
            </DrawerContent>
          </Drawer>
        )}

        <ResponsiveModal
          open={howToStartOpen}
          onOpenChange={setHowToStartOpen}
          title={t("onboarding.howTo.title")}
          description={t("onboarding.howTo.description")}
        >
          <HowToStart onNext={handleHowToStartNext} />
        </ResponsiveModal>

        <ResponsiveModal
          open={privacyPolicyOpen}
          onOpenChange={setPrivacyPolicyOpen}
          title={t("onboarding.privacy.title")}
          description={t("onboarding.privacy.description")}
        >
          <PrivacyPolicy onDone={handlePrivacyPolicyDone} />
        </ResponsiveModal>

        <ResponsiveModal
          open={ratingOpen}
          onOpenChange={handleRatingOpenChange}
          title={t("rating.modal.title")}
          description={t("rating.modal.description")}
          keyboardAware={ratingContentPhase === "feedback"}
          fitContent={ratingContentPhase !== "feedback"}
        >
          <ExportRatingPrompt
            onClose={() => handleRatingOpenChange(false)}
            onContentPhaseChange={setRatingContentPhase}
          />
        </ResponsiveModal>

      </div>

      {!isDownloadRoute && (
        <footer className="mx-auto mt-8 flex w-full max-w-[800px] flex-wrap items-center justify-center gap-2">
          <nav aria-label={t("nav.footer.ariaLabel")} className="flex items-center">
            <Button variant="ghost" asChild>
              <Link href="/about">{t("nav.footer.about")}</Link>
            </Button>
            <Button variant="ghost" asChild>
              <Link href="/list">{t("nav.footer.list")}</Link>
            </Button>
          </nav>
          <LanguageSwitcher />
        </footer>
      )}
    </main>
  );
}
