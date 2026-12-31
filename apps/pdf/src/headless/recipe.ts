// SPDX-License-Identifier: Apache-2.0
/**
 * The PDF steps of a batch recipe (docs/spec/conversions.md, 10.9), run by the ops of
 * `applyPdfOps` and by `cleanPdf`: the page (../recipe-pdf.ts) and the command line share it.
 */
import type { RecipeStep } from '@gladoffice/platform/recipes';
import { cleanPdf } from '../engine/pdfdoc/clean-copy';
import type { ImageSource } from '../engine/pdfium/objects';
import { applyPdfOps, type PdfApplyEnv } from './apply';

type Op = Record<string, unknown>;

export interface PdfRecipeEnv extends Omit<
  PdfApplyEnv,
  'readFile' | 'readPicture' | 'decorationPages'
> {
  /** the pixels of a logo's data URL */
  logo(url: string): Promise<ImageSource>;
}

/** The op's words for the places that a recipe names otherwise (it has the picture steps' words). */
const PLACES: Record<string, string> = {
  top: 'top-center',
  left: 'middle-left',
  right: 'middle-right',
  bottom: 'bottom-center',
};

function opOf({ step, options }: RecipeStep, number: number): Op | undefined {
  switch (step) {
    case 'pdf-ocr':
      return { op: 'pdf_ocr', languages: options.languages, skipPagesWithText: true };
    case 'pdf-compress':
      return { op: 'pdf_compress', quality: options.quality };
    case 'pdf-watermark':
      return {
        op: 'pdf_watermark_add',
        ...(options.mark === 'logo'
          ? { file: `the logo of step ${number}`, scale: options.scale }
          : { text: options.text, size: options.size, color: options.color }),
        position: PLACES[options.position as string] ?? options.position,
        rotation: options.angle,
        opacity: (options.opacity as number) / 100,
      };
    default:
      return undefined;
  }
}

/** `bytes` after the recipe's PDF steps, the same bytes when none changed it, and what to tell */
export async function runPdfSteps(
  bytes: Uint8Array,
  steps: readonly RecipeStep[],
  { logo, ...env }: PdfRecipeEnv,
): Promise<{ bytes: Uint8Array; notes: string[] }> {
  let current = bytes;
  const notes: string[] = [];
  let batch: Op[] = [];
  const flush = async () => {
    if (!batch.length) return;
    const result = await applyPdfOps(current, batch, {
      ...env,
      // a recipe cannot name pages, so a long file could not be split
      decorationPages: Infinity,
      // no recipe step names another file
      readFile: () => Promise.reject(new Error('a recipe reads no other file')),
      readPicture: (name) => logo(steps[parseInt(name.slice(-2)) - 1]!.options.logo as string),
    });
    batch = [];
    if (!result.ok) throw new Error(result.failure.error);
    current = result.bytes ?? current;
    notes.push(...result.warnings.map(({ message }) => message.replace(/^op \d+: /, '')));
  };
  for (const [i, step] of steps.entries()) {
    const op = opOf(step, i + 1);
    if (op) batch.push(op);
    else if (step.step === 'pdf-clean') {
      await flush();
      env.signal?.throwIfAborted();
      current = (await cleanPdf(current)).bytes;
    }
  }
  await flush();
  return { bytes: current, notes };
}
