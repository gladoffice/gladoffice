// SPDX-License-Identifier: Apache-2.0
// The "Show values as" modes a new pivot can be saved with: those of dataField@showDataAs
// (ST_ShowDataAs, ECMA-376 Part 1, 18.18.70). Excel keeps the others in an extension of the
// data field, which is not written yet, and repairs a file that has them in the attribute.
import { z } from 'zod'
import { PIVOT_SHOW_DATA_AS, type PivotShowDataAs } from '../domain/pivot-value-modes'

const SAVED = [
  'percentOfTotal',
  'percentOfRow',
  'percentOfCol',
  'index',
  'percentOf',
  'difference',
  'percentDiff',
  'runTotal',
] as const satisfies readonly PivotShowDataAs[]

/// Typed with every mode: the layout engine computes them all.
export const savedShowDataAs: z.ZodType<PivotShowDataAs, PivotShowDataAs> = z.enum(SAVED, {
  error: ({ input }) =>
    (PIVOT_SHOW_DATA_AS as readonly unknown[]).includes(input)
      ? `A pivot that shows its values as ${String(input)} cannot be saved yet. Use one of: ${SAVED.join(', ')}.`
      : undefined,
})
