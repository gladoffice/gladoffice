// SPDX-License-Identifier: Apache-2.0
// What the shell and an editor frame's bootstrap can load late, for the service worker's
// precache (docs/spec/architecture.md, Service worker): the build follows their import()s and
// stops at the editors, whose own lists hold their parts.
import type { OutputBundle, OutputChunk } from 'rollup'
import { isLang } from '../../../packages/i18n/src/index'
import { chunksFor } from './bundle-files'

interface Rule {
  module: RegExp
  why: string
}

/** not precached: each is stored with its first use */
export const LEFT_OUT: Rule[] = [
  {
    module:
      /\/packages\/ai-web\/src\/|\/apps\/web\/src\/(?:components\/AgentDock\.svelte|agent-|page-bridge\.ts|control\.ts|lib\/control-host\.svelte\.ts)/,
    why: 'AI and outside agents: they start with a provider or a connection the user sets up',
  },
  {
    module:
      /\/packages\/(?:artboard\/src\/gallery|stylepick|templates|music-library|pptx-artboard)\/|\/PageThumbnail\.svelte|\/apps\/web\/src\/(?:artboard-thumbnail|stylepick-|components\/(?:MusicLibraryHost|LibraryDialog|HomeMusic)\.svelte|lib\/(?:style-service|showcase|library-))|\/apps\/svg\/src\/samples\.ts/,
    why: 'the libraries and their thumbnails: the items come from the network',
  },
  {
    module: /\/apps\/web\/src\/(?:components\/ConvertPage\.svelte|convert\/|office-pdf\.ts)/,
    why: 'conversions: large, with engines of several editors',
  },
  {
    module:
      /\/apps\/web\/src\/(?:quickbar\/|components\/(?:InstallDialog|AppUpdatesDialog)\.svelte|lib\/desktop-)|\/packages\/platform\/src\/desktop-/,
    why: 'the desktop app has its files on disk; installing needs the network',
  },
  {
    module: /\/packages\/(?:gladdoc|gladsheet|pptx-engine)\/|\/glad-codec\.ts$/,
    why: 'the package-folder formats and a new deck by link: large, for one kind each',
  },
  {
    module:
      /\/packages\/(?:pdf-text|markdown-docx|ui\/src\/command-search|ooxml-repair\/src\/hidden-data)\//,
    why: 'large, and in the lists of the editors that use them',
  },
]

/** precached although larger than `LARGE` */
export const KEPT_LARGE: Rule[] = [
  { module: /\/apps\/docs\/src\/web\/protected-file\.ts$/, why: 'opens a file with a password' },
  { module: /\/SettingsDialog\.svelte/, why: 'Settings' },
  { module: /\/packages\/fonts\/src\/hosted\.ts$/, why: 'the font list an editor opens with' },
]

/** characters of code a late part may add before it needs a line above */
export const LARGE = 40_000

/** another language's texts: stored when that language is shown; English stands in offline */
const otherLanguage = (path: string) => {
  const code = /([\w-]+)\.(?:ts|json|mjs)$/.exec(path)?.[1]?.replace(/^strings-/, '') ?? ''
  return code !== 'en' && isLang(code)
}

/** the module an import() names, or every module of a chunk several were put into */
const modulesOf = (chunk: OutputChunk) =>
  (chunk.facadeModuleId ? [chunk.facadeModuleId] : Object.keys(chunk.modules)).map(
    (id) => id.replaceAll('\\', '/').split('?')[0]!,
  )

/**
 * The scripts and stylesheets `entries` can load late, their own static ones left out, and an
 * error for each large part that neither list names. `editors`: the chunks where the walk stops.
 */
export function lateShell(
  bundle: OutputBundle,
  entries: string[],
  editors: ReadonlySet<string>,
): { files: string[]; errors: string[] } {
  const own = new Set(entries.flatMap((entry) => [...chunksFor(bundle, entry)]))
  const kept = new Set(own)
  const errors: string[] = []
  const chunkOf = (file: string) => {
    const output = bundle[file]
    return output?.type === 'chunk' ? output : undefined
  }
  for (const file of kept)
    for (const target of chunkOf(file)?.dynamicImports ?? []) {
      const part = chunkOf(target)
      if (!part || kept.has(target) || editors.has(target)) continue
      const modules = modulesOf(part)
      const listed = (rules: Rule[]) =>
        rules.some((rule) => modules.some((id) => rule.module.test(id)))
      if (modules.every(otherLanguage) || listed(LEFT_OUT)) continue
      const added = [...chunksFor(bundle, target)].filter((name) => !kept.has(name))
      const size = added.reduce((sum, name) => sum + (chunkOf(name)?.code.length ?? 0), 0)
      if (size > LARGE && !listed(KEPT_LARGE))
        errors.push(
          `The shell can load ${modules[0]} late (${target}, ${Math.round(size / 1000)} KB, from ${file}): name it in LEFT_OUT or KEPT_LARGE (apps/web/config/late-shell.ts) with the reason.`,
        )
      for (const name of added) kept.add(name)
    }
  return {
    files: [...kept].filter((name) => !own.has(name) && /\.(?:js|css)$/.test(name)),
    errors,
  }
}
