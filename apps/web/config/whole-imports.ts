// SPDX-License-Identifier: Apache-2.0
import type { Plugin } from 'vite'

type Preload = (load: () => Promise<unknown>, deps?: string[], from?: string) => Promise<unknown>

/**
 * Vite's helper around the page's every `import()`, for a page with an editor open: a part is
 * imported only once its files are there. A browser keeps an `import()` that failed as failed
 * until the page is loaded again, also under another address when a file it imports was the one
 * missing, so a Save that lost the connection could never work again (docs/spec/shell.md, No
 * editor before the first open). Written into the build as text: it uses nothing from outside.
 */
export function importWhole(preload: Preload): Preload {
  const here = new Set<string>()
  return async (load, deps = [], from) => {
    // Vite lists no file for a part that needs only itself: its name is in the `import()`
    const own = /\bimport\(\s*["'`](\.[^"'`]+)/.exec(String(load))?.[1]
    const files = new Set((own ? [own, ...deps] : deps).map((file) => new URL(file, from).href))
    let lost: Error | undefined
    if ('gladofficeEditing' in globalThis)
      await Promise.all(
        [...files].map(async (url) => {
          if (here.has(url)) return
          try {
            const answer = await fetch(url)
            if (!answer.ok) throw answer
            await answer.arrayBuffer()
          } catch {
            lost = new TypeError(`Failed to fetch dynamically imported module: ${url}`)
          }
        }),
      )
    // through the helper too, which reports it (`vite:preloadError`)
    if (lost) return preload(() => Promise.reject(lost), [], from)
    const part = await preload(load, deps, from)
    for (const url of files) here.add(url)
    return part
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
