// SPDX-License-Identifier: Apache-2.0
// The public API stays what packages/cli/api/contract.json says (docs/spec/agent-connector.md,
// Contract snapshot): a change to a tool, parameter, op, field, code or flag shows up here,
// and `bun run api:snapshot` takes it in once the CHANGELOG says so (tools/api-diff.mjs).
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { buildContract } from './api-contract'

// the contract is the published package's, which carries no denoise model: a checkout with the
// denoise pack would otherwise list smartDenoise as runnable here
vi.mock('../src/resources', async (original) => ({
  ...(await original<typeof import('../src/resources')>()),
  denoiseModelDir: () => null,
}))

const FILE = join(import.meta.dirname, '..', 'api', 'contract.json')

it('the public API matches api/contract.json', async () => {
  const text = `${JSON.stringify(await buildContract(), null, 2)}\n`
  if (process.env.GLADOFFICE_API_SNAPSHOT === 'write') writeFileSync(FILE, text)
  const saved = readFileSync(FILE, 'utf8')
  expect(
    text === saved,
    'the public API changed: run `bun run api:snapshot`, then `node tools/api-diff.mjs` for what the CHANGELOG needs',
  ).toBe(true)
}, 120_000)
