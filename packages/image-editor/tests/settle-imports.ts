// SPDX-License-Identifier: Apache-2.0
// The editor loads parts on use from its first render (tool options, Pixel art mode, a tool's
// module); a file whose last test never waits for one would end with the load still under
// way, and Vitest reports it as an error once the environment is torn down.
import { afterAll, vi } from 'vitest'

afterAll(() => vi.dynamicImportSettled())
