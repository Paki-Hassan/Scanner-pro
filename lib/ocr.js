import { parseMrzText } from "./mrz.js";

const WHITELIST = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789<";
let workerPromise;

function extensionUrl(path) {
  if (globalThis.chrome?.runtime?.getURL) return chrome.runtime.getURL(path);
  return new URL(`../${path}`, import.meta.url).href;
}

async function getWorker() {
  if (!workerPromise) {
    workerPromise = (async () => {
      const { createWorker, PSM } = await import("../vendor/tesseract.esm.min.js");
      const worker = await createWorker("eng", 1, {
        workerPath: extensionUrl("vendor/worker.min.js"),
        corePath: extensionUrl("vendor/tesseract-core-simd-lstm.wasm.js"),
        langPath: extensionUrl("vendor/lang"),
        workerBlobURL: false,
        gzip: false,
      });
      await worker.setParameters({
        tessedit_char_whitelist: WHITELIST,
        tessedit_pageseg_mode: PSM.SINGLE_BLOCK,
      });
      return worker;
    })().catch((error) => {
      workerPromise = null;
      throw error;
    });
  }
  return workerPromise;
}

function paint(source, cropBottom) {
  const width = source.width || source.videoWidth || source.naturalWidth;
  const height = source.height || source.videoHeight || source.naturalHeight;
  const sourceY = cropBottom ? Math.floor(height * 0.58) : 0;
  const sourceHeight = height - sourceY;
  const scale = 1600 / width;
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(sourceHeight * scale));
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(source, 0, sourceY, width, sourceHeight, 0, 0, canvas.width, canvas.height);
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  const pixels = image.data;
  for (let index = 0; index < pixels.length; index += 4) {
    let tone = pixels[index] * 0.299 + pixels[index + 1] * 0.587 + pixels[index + 2] * 0.114;
    tone = (tone - 128) * 1.7 + 128;
    tone = Math.max(0, Math.min(255, tone));
    pixels[index] = tone;
    pixels[index + 1] = tone;
    pixels[index + 2] = tone;
  }
  context.putImageData(image, 0, 0);
  return canvas;
}

async function canvasesFromImage(file) {
  const bitmap = await createImageBitmap(file);
  try {
    return [paint(bitmap, true), paint(bitmap, false)];
  } finally {
    bitmap.close?.();
  }
}

async function canvasesFromPdf(file) {
  const pdfjs = await import("../vendor/pdf.min.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = extensionUrl("vendor/pdf.worker.min.mjs");
  const data = new Uint8Array(await file.arrayBuffer());
  const document = await pdfjs.getDocument({ data, useSystemFonts: true }).promise;
  const page = await document.getPage(1);
  const viewport = page.getViewport({ scale: 2 });
  const canvas = globalThis.document.createElement("canvas");
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  await page.render({ canvasContext: canvas.getContext("2d"), viewport }).promise;
  return [paint(canvas, true), paint(canvas, false)];
}

function isPdf(file) {
  return file.type === "application/pdf" || /\.pdf$/i.test(file.name || "");
}

export async function readPassportFile(file) {
  const canvases = isPdf(file) ? await canvasesFromPdf(file) : await canvasesFromImage(file);
  const worker = await getWorker();
  let best = null;
  let rawText = "";
  for (const canvas of canvases) {
    const result = await worker.recognize(canvas);
    const text = result?.data?.text || "";
    rawText = `${rawText}\n${text}`.trim();
    const parsed = parseMrzText(text);
    if (parsed && (!best || parsed.score > best.score)) best = parsed;
    if (best?.document?.checks?.composite && best.score >= 8) break;
  }
  return {
    parsed: best,
    rawText,
    previewUrl: canvases[canvases.length - 1].toDataURL("image/jpeg", 0.85),
  };
}

export function likelyCodeText(text) {
  return String(text || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => (line.match(/[A-Z0-9<]/gi) || []).length >= 20)
    .join("\n");
}
