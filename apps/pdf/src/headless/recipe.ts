// SPDX-License-Identifier: Apache-2.0
/**
 * The PDF steps of a batch recipe (docs/spec/conversions.md, 10.9), run by the ops of
 * `applyPdfOps` and by `cleanPdf`: the page (../recipe-pdf.ts) and the command line share it.
 */
import type { RecipeStep } from '@gladoffice/platform/recipes';
import { cleanPdf } from '../engine/pdfdoc/clean-copy';
import { applyPdfOps, type PdfApplyEnv } from './apply';

type Op = Record<string, unknown>;

function opOf({ step, options }: RecipeStep): Op | undefined {
  switch (step) {
    case 'pdf-ocr':
      return { op: 'pdf_ocr', languages: options.languages, skipPagesWithText: true };
    case 'pdf-compress':
      return { op: 'pdf_compress', quality: options.quality };
    case 'pdf-watermark':
      return {
        op: 'pdf_watermark_add',
        text: options.text,
        size: options.size,
        rotation: options.angle,
        opacity: (options.opacity as number) / 100,
        color: options.color,
      };
    default:
      return undefined;
  }
}

/** `bytes` after the recipe's PDF steps, the same bytes when none changed it, and what to tell */
export async function runPdfSteps(
  bytes: Uint8Array,
  steps: readonly RecipeStep[],
  env: PdfApplyEnv,
): Promise<{ bytes: Uint8Array; notes: string[] }> {
  let current = bytes;
  const notes: string[] = [];
  let batch: Op[] = [];
  const flush = async () => {
    if (!batch.length) return;
    const result = await applyPdfOps(current, batch, env);
    batch = [];
    if (!result.ok) throw new Error(result.failure.error);
    current = result.bytes ?? current;
    notes.push(...result.warnings.map(({ message }) => message.replace(/^op \d+: /, '')));
  };
  for (const step of steps) {
    const op = opOf(step);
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
