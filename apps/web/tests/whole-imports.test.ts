// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { importWhole, wholeImports } from '../config/whole-imports'
import { isStaleChunkError } from '../src/stale-build'

afterEach(() => vi.unstubAllGlobals())

const from = 'https://gladoffice.test/assets/docs.js'
const at = (file: string) => `https://gladoffice.test/assets/${file}`
// a part as the build writes it, with the files Vite lists: itself and what it imports, or none
// when it needs only itself
const lists = { alone: [], 'with others': ['./save.js', './shared.js'] }
const part = Object.assign(async () => undefined, {
  toString: () => 'async()=>{const{save:e}=await import("./save.js").then(t=>t.s);return{save:e}}',
})

/** A page that keeps a failed `import()` as failed, as every browser does, below Vite's helper. */
function page(files: string[] = []) {
  const [host, asked, failed] = [{ down: '' }, [] as string[], new Set<string>()]
  vi.stubGlobal('fetch', async (url: string) => {
    asked.push(url)
    if (url === host.down) throw new TypeError('Failed to fetch')
    return new Response('export {}')
  })
  const load = importWhole(async (run) => {
    if (run !== part) return run()
    if (host.down) failed.add(host.down)
    if (failed.size) throw new Error('kept as failed')
    return 'the part'
  })
  return { host, asked, load: () => load(part, files, from) }
}

it.each([
  ['save.js', lists.alone],
  ['save.js', lists['with others']],
  ['shared.js', lists['with others']],
])(
  'a part whose %s does not arrive is not imported, and loads once the connection is back',
  async (file, files) => {
    vi.stubGlobal('gladofficeEditing', true)
    const { host, asked, load } = page(files)
    host.down = at(file)
    const lost = await load().catch((error: unknown) => error)
    expect(isStaleChunkError(lost)).toBe(true)
    expect(String(lost)).toContain(at(file))
    host.down = ''
    expect(await load()).toBe('the part')
    // a part the page has is not asked for again, the connection gone or not
    asked.length = 0
    expect(await load()).toBe('the part')
    expect(asked).toEqual([])
  },
)

it('before an editor has opened a part is imported at once', async () => {
  const { asked, load } = page()
  expect(await load()).toBe('the part')
  expect(asked).toEqual([])
})

it('a file asked for before an editor opened is still checked by the first part that needs it after', async () => {
  const { host, load } = page(lists['with others'])
  await load()
  vi.stubGlobal('gladofficeEditing', true)
  host.down = at('shared.js')
  expect(isStaleChunkError(await load().catch((error: unknown) => error))).toBe(true)
  host.down = ''
  expect(await load()).toBe('the part')
})

it("the build puts it around Vite's own helper", async () => {
  const { transform } = wholeImports() as unknown as {
    transform: (code: string, id: string) => string | undefined
  }
  const helper =
    'const seen = {};export const __vitePreload = function preload(run) { return run() }'
  const code = transform(helper, '\0vite/preload-helper.js')!
  const { __vitePreload } = await import(`data:text/javascript,${encodeURIComponent(code)}`)
  expect(await __vitePreload(async () => 'the part', [], from)).toBe('the part')
  expect(transform(helper, '/src/other.js')).toBeUndefined()
  expect(() => transform('export {}', '\0vite/preload-helper.js')).toThrow(/preload helper/)
})
