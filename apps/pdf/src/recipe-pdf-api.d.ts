// SPDX-License-Identifier: Apache-2.0
/** The types of `@gladoffice/pdf/recipe-pdf` (recipe-pdf.ts). */
import type { RecipeStep } from '@gladoffice/platform/recipes';

export function recipePdf(
  bytes: Uint8Array,
  steps: readonly RecipeStep[],
  signal?: AbortSignal,
): Promise<{ bytes: Uint8Array; notes: string[] }>;
