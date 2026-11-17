// SPDX-License-Identifier: Apache-2.0
// Where the UI sweep writes (docs/testing/ui-sweep.md, Run it): GLADOFFICE_SWEEP_OUT, else
// ../tmp/ui-sweep/<YYYY-MM-DD>/ next to the checkout.
import { resolve } from 'node:path'

const repoRoot = resolve(__dirname, '../..')

export const today = () => new Date().toISOString().slice(0, 10)

export function outDir(): string {
  const env = process.env.GLADOFFICE_SWEEP_OUT
  return env ? resolve(env) : resolve(repoRoot, '..', 'tmp', 'ui-sweep', today())
}

export const testUrl = () => process.env.GLADOFFICE_TEST_URL ?? 'http://127.0.0.1:4174'
