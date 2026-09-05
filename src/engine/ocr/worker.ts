/** tesseract.js driver: PNG in, word boxes out. */
import { createWorker, OEM, type Worker } from 'tesseract.js';

export interface OcrWord {
  text: string;
  /** Pixel box in the recognised image (origin top-left). */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  confidence: number;
}

export interface OcrProgress {
  status: string;
  /** 0..1 */
  progress: number;
}

export interface OcrAssets {
  /** URL of tesseract.js's worker.min.js (browser only). */
  workerPath?: string;
  /** Directory URL holding the tesseract-core*.wasm.js files (browser only). */
  corePath?: string;
  /** Directory (URL or path) with bundled `<lang>.traineddata.gz` files. */
  langPath?: string;
  /** Languages available under `langPath`; others are fetched from the public tessdata CDN. */
  bundledLangs?: string[];
  /** Node only: skip the on-disk cache. */
  cacheMethod?: string;
}

export const REMOTE_LANG_PATH = 'https://tessdata.projectnaptha.com/4.0.0';

/** OCR languages offered in the UI (tessdata codes). */
export const OCR_LANGUAGES: { code: string; name: string }[] = [
  { code: 'eng', name: 'English' },
  { code: 'fra', name: 'Français' },
  { code: 'deu', name: 'Deutsch' },
  { code: 'spa', name: 'Español' },
  { code: 'ita', name: 'Italiano' },
  { code: 'por', name: 'Português' },
  { code: 'nld', name: 'Nederlands' },
  { code: 'rus', name: 'Русский' },
  { code: 'chi_sim', name: '简体中文' },
  { code: 'chi_tra', name: '繁體中文' },
  { code: 'jpn', name: '日本語' },
  { code: 'kor', name: '한국어' },
  { code: 'ara', name: 'العربية' },
  { code: 'hin', name: 'हिन्दी' },
];

export async function createOcrWorker(langs: string[], assets: OcrAssets = {}, onProgress?: (p: OcrProgress) => void): Promise<Worker> {
  const bundled = assets.bundledLangs ?? ['eng'];
  const allBundled = !!assets.langPath && langs.every((l) => bundled.includes(l));
  const options: Record<string, unknown> = {
    gzip: true,
    langPath: allBundled ? assets.langPath : REMOTE_LANG_PATH,
    logger: (msg: { status: string; progress: number }) => onProgress?.({ status: msg.status, progress: msg.progress }),
  };
  if (assets.workerPath) options.workerPath = assets.workerPath;
  if (assets.corePath) options.corePath = assets.corePath;
  if (assets.cacheMethod) options.cacheMethod = assets.cacheMethod;
  return createWorker(langs, OEM.LSTM_ONLY, options);
}

function imageInput(png: Uint8Array): Blob | Buffer {
  if (typeof window !== 'undefined' && typeof Blob !== 'undefined') return new Blob([png as BlobPart], { type: 'image/png' });
  return Buffer.from(png.buffer, png.byteOffset, png.byteLength);
}

/** Recognise a PNG image and return its words. */
export async function recognizeImage(worker: Worker, png: Uint8Array): Promise<OcrWord[]> {
  const { data } = await worker.recognize(imageInput(png) as never, {}, { blocks: true, text: false });
  const words: OcrWord[] = [];
  for (const block of data.blocks ?? []) {
    for (const para of block.paragraphs) {
      for (const line of para.lines) {
        for (const w of line.words) {
          const text = w.text.trim();
          if (!text) continue;
          words.push({ text, x0: w.bbox.x0, y0: w.bbox.y0, x1: w.bbox.x1, y1: w.bbox.y1, confidence: w.confidence });
        }
      }
    }
  }
  return words;
}
