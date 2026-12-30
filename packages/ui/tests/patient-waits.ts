// SPDX-License-Identifier: Apache-2.0
// Vitest gives up on a `vi.waitFor` after 1 s, which a loaded machine passes with the code
// right (docs/testing/e2e.md, Timing in tests). A wait ends as soon as it holds, so a longer
// limit costs time only where the test fails anyway. A wait with a limit of its own keeps it.
import { vi } from 'vitest'

export const PATIENCE = 10_000

const waitFor = vi.waitFor
vi.waitFor = ((callback, options) =>
  waitFor(
    callback,
    typeof options === 'number' ? options : { timeout: PATIENCE, ...options },
  )) as typeof vi.waitFor
