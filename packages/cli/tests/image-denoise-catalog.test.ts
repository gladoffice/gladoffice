// SPDX-License-Identifier: Apache-2.0
// smartDenoise is a headless op by design (docs/spec/image-editor.md, Smart Denoise): the
// catalogue lists it on every machine, and a missing model is a refusal when it runs, so the
// catalogue, the API contract and the parity guard never depend on the local denoise pack.
import { expect, it, vi } from 'vitest'

vi.mock('../src/resources', async (original) => ({
  ...(await original<typeof import('../src/resources')>()),
  denoiseModelDir: () => null,
}))

it('the catalogue lists smartDenoise as headless without the denoise pack', async () => {
  const { imageOpCatalog } = await import('../src/formats/image')
  const entry = (await imageOpCatalog()).ops.find((e) => e.op === 'smartDenoise')
  expect(entry).toBeDefined()
  expect(entry!.available).not.toBe(false)
})
