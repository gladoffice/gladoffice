// SPDX-License-Identifier: Apache-2.0
import type { Plugin } from 'vite'

type Preload = (load: () => Promise<unknown>, deps?: string[], from?: string) => Promise<unknown>

/**
 * Vite's helper around the page's every `import()`, once a document opens: a part is imported
 * only when its files are there. A browser keeps an `import()` that failed as failed until the
 * page is loaded again, also under another address when a file it imports was the one missing,
 * so a Save that lost the connection, or an opening's Try again, could never work
 * (docs/spec/shell.md, No editor before the first open). `gladofficeArrived`: the files that
 * are; an opening (src/prefetch.ts) or a frame's mounted editor (src/editor-runtime.ts) starts
 * it. Written into the build as text: it uses nothing from outside, and stays small, as every
 * first open loads it.
 */
export function importWhole(preload: Preload): Preload {
  const arrive = async (url: string) => {
    const { gladofficeArrived: arrived } = globalThis as { gladofficeArrived?: Set<string> }
    if (!arrived || arrived.has(url)) return
    const file = await fetch(url)
      .then((answer): unknown => answer.ok && answer.blob())
      .catch(() => false)
    if (!file) throw new TypeError(`Failed to fetch dynamically imported module: ${url}`)
    arrived.add(url)
  }
  return (load, deps = [], from) => {
    // Vite lists no file for a part that needs only itself: its name is in the `import()`
    const files = deps.length ? deps : (`${load}`.match(/\.\.?\/[^"'`]+/) ?? [])
    const all = () => Promise.all(files.map((file) => arrive(new URL(file, from).href)))
    // through the helper too, which reports a failure (`vite:preloadError`)
    return preload(all, [], from).then(() => preload(load, deps, from))
  }
}

export function wholeImports(): Plugin {
  const helper = 'export const __vitePreload ='
  return {
    name: 'gladoffice-whole-imports',
    apply: 'build',
    transform(code, id) {
      if (id !== '\0vite/preload-helper.js') return undefined
      if (!code.includes(helper)) throw new Error("Vite's preload helper has changed")
      const wrap = `;export const __vitePreload = (${importWhole.toString()})(preloadPart)`
      return code.replace(helper, 'const preloadPart =') + wrap
    },
  }
}
