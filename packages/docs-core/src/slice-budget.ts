// SPDX-License-Identifier: Apache-2.0
/**
 * Main-thread time one slice of chunked Docs work may take (find's scan, the progressive
 * open's appends): short enough that input and painting run between slices.
 */
export const SLICE_BUDGET_MS = 12
