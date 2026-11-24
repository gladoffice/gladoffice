// SPDX-License-Identifier: Apache-2.0
// The AI fill's worker (docs/spec/image-editor.md, Content-aware fill, AI mode): the model on the
// build's one onnxruntime-web (@gladoffice/heavy-files/ort), WebGPU first on a real adapter and
// WebAssembly when the GPU cannot open or run it. A stand-in replaces the model.
import { describe, expect, it, vi } from 'vitest'
import { runFill, type AiFillRequest } from '../src/ai-fill.worker'

/** the runtime and the model files, stand-ins: how many sessions were opened and runs made */
const ortCalls = { sessions: 0, runs: 0 }
vi.mock('@gladoffice/heavy-files', () => ({
  readList: async () => ({}),
  downloadBytes: () => 0,
  loadFile: async () => new Uint8Array(1),
}))
vi.mock('@gladoffice/heavy-files/ort', async (original) => ({
  ...(await original<typeof import('@gladoffice/heavy-files/ort')>()),
  readOrt: async () => ({ folder: '', sizes: {} }),
  runtimeBytes: () => 0,
  openOrt: async () => ({
    Tensor: class {
      constructor(
        readonly type: string,
        readonly data: Uint8Array,
      ) {}
    },
    InferenceSession: {
      create: async () => {
        ortCalls.sessions++
        return {
          outputNames: ['out'],
          run: async ({ image }: { image: { data: Uint8Array } }) => {
            ortCalls.runs++
            return { out: { data: image.data } }
          },
        }
      },
    },
  }),
}))

const request: AiFillRequest = {
  folder: 'https://example.test/cutout/abc/',
  ort: 'https://example.test/ort/def/',
  size: 2,
  image: new Uint8Array(12),
  mask: new Uint8Array(4),
}
const answer = new Uint8Array(12).fill(7)

describe('AI fill worker', () => {
  it('runs on WebAssembly without a real GPU adapter', async () => {
    const fill = vi.fn(async () => answer)
    expect(
      await runFill(
        request,
        () => {},
        fill,
        async () => false,
      ),
    ).toBe(answer)
    expect(fill.mock.calls.map((call) => (call as unknown[])[0])).toEqual(['wasm'])
  })

  it('prefers WebGPU on a real adapter', async () => {
    const fill = vi.fn(async () => answer)
    await runFill(
      request,
      () => {},
      fill,
      async () => true,
    )
    expect(fill.mock.calls.map((call) => (call as unknown[])[0])).toEqual(['webgpu'])
  })

  it('falls back to WebAssembly when the GPU cannot open or run the model', async () => {
    const fill = vi.fn(async (backend: string) => {
      if (backend === 'webgpu') throw new Error('unsupported op')
      return answer
    })
    expect(
      await runFill(
        request,
        () => {},
        fill as never,
        async () => true,
      ),
    ).toBe(answer)
    expect(fill.mock.calls.map((call) => call[0])).toEqual(['webgpu', 'wasm'])
  })

  it("passes on WebAssembly's failure", async () => {
    const fill = vi.fn(async () => {
      throw new Error('wasm failed')
    })
    await expect(
      runFill(
        request,
        () => {},
        fill,
        async () => false,
      ),
    ).rejects.toThrow('wasm failed')
  })

  it('the AI fill worker opens the model once for several fills', async () => {
    const fill = () => runFill({ ...request, image: new Uint8Array(12).fill(5) }, () => {}, undefined, async () => false)
    expect(await fill()).toEqual(new Uint8Array(12).fill(5))
    expect(await fill()).toEqual(new Uint8Array(12).fill(5))
    expect(ortCalls).toEqual({ sessions: 1, runs: 2 })
  })
})
