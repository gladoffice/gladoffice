// SPDX-License-Identifier: Apache-2.0
// What the shell and an editor frame's bootstrap can load late, for the service worker's
// precache (docs/spec/architecture.md, Service worker): the build follows their import()s and
// stops at the editors, whose own lists hold their parts.
import type { OutputBundle } from 'rollup'
import { isLang } from '../../../packages/i18n/src/index'
import { chunksFor } from './bundle-files'

interface Rule {
  module: RegExp
  why: string
}

/** not precached: each is stored with its first use */
const LEFT_OUT: Rule[] = [
  {
    module: /\/apps\/web\/src\/tools\/|\/packages\/tools-core\/|\/node_modules\/zxing-wasm\//,
    why: 'the Tools page: the holidays of 247 countries and regions, cities in every language and a code reader; each tool is stored with its first use',
  },
  {
    module: /\/apps\/web\/src\/(?:cloud|content)\/|\/packages\/site-content\//,
    why: 'Google Drive and the content of a website at GitHub: nothing of them opens offline',
  },
  {
    module:
      /\/packages\/ai-web\/src\/|\/apps\/web\/src\/(?:components\/AgentDock\.svelte|agent-|assistant-guide\.ts|page-bridge\.ts|control\.ts|lib\/control-host\.svelte\.ts)/,
    why: 'AI and outside agents: they start with a provider or a connection the user sets up',
  },
  {
    module:
      /\/packages\/(?:artboard\/src\/gallery|stylepick|templates|music-library|pptx-artboard)\/|\/PageThumbnail\.svelte|\/apps\/web\/src\/(?:artboard-thumbnail|stylepick-|components\/(?:MusicLibraryHost|LibraryDialog|HomeMusic|TemplateShelf)\.svelte|lib\/(?:style-service|showcase|library-))|\/apps\/svg\/src\/samples\.ts/,
    why: "the libraries and their thumbnails: the items come from the network (Home's shelf is in the precache by itself)",
  },
  {
    module: /\/apps\/web\/src\/(?:components\/ConvertPage\.svelte|convert\/|office-pdf\.ts)/,
    why: 'conversions: large, with engines of several editors',
  },
  {
    module:
      /\/apps\/web\/src\/(?:quickbar\/|git-folder\/|components\/(?:InstallDialog|AppUpdatesDialog|Update\w+Prompt)\.svelte|lib\/(?:desktop-|workspace\/close-window\.ts))|\/packages\/platform\/src\/desktop-/,
    why: 'the desktop app has its files on disk; installing needs the network',
  },
  {
    module:
      /\/packages\/(?:gladdoc|gladsheet|pptx-engine)\/|\/glad-codec\.ts$|\/packages\/image-editor\/src\/formats\/gladimage\.ts$/,
    why: 'the package-folder formats and a new deck by link: large, for one kind each',
  },
  {
    module: /\/packages\/(?:pdf-text|markdown-docx)\/|\/node_modules\/marked\//,
    why: 'large, and in the lists of the editors that use them',
  },
  {
    module: /\/apps\/web\/src\/chart-film\.ts$/,
    why: "Sheets' Data to video: the artboard's document model and .glad writer; the film opens in the Video editor, whose own code is stored with its first use too",
  },
  {
    module: /\/packages\/ui\/src\/command-search\//,
    why: "command search needs the editor's own half too, which only the lists of Sheets and Audio hold: in the other editors it opens offline only once it was used online",
  },
]

/** precached although larger than `LARGE` */
const KEPT_LARGE: Rule[] = [
  { module: /\/apps\/docs\/src\/web\/protected-file\.ts$/, why: 'opens a file with a password' },
  { module: /\/SettingsDialog\.svelte/, why: 'Settings' },
  { module: /\/HiddenDataDialog\.svelte/, why: 'File › Inspect document' },
  { module: /\/packages\/fonts\/src\/hosted\.ts$/, why: 'the font list an editor opens with' },
]

/** characters of code a late part may add before it needs a line above */
export const LARGE = 40_000

/** another language's texts: stored when that language is shown; English stands in offline */
const otherLanguage = (path: string) => {
  const code = /([\w-]+)\.(?:ts|json|mjs)$/.exec(path)?.[1]?.replace(/^strings-/, '') ?? ''
  return code !== 'en' && isLang(code)
}

const named = (rules: Rule[], id: string) => rules.some((rule) => rule.module.test(id))

/**
 * The scripts and stylesheets `entries` can load late, their own static ones left out, and an
 * error for each large part that neither list names. `editors`: the chunks where the walk stops;
 * `isTarget`: whether some import() names the module.
 */
export function lateShell(
  bundle: OutputBundle,
  entries: string[],
  editors: ReadonlySet<string>,
  isTarget: (id: string) => boolean,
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
      // several import()s may share a chunk: it is left out only when none of theirs is wanted
      const modules = Object.keys(part.modules)
        .filter(isTarget)
        .map((id) => id.replaceAll('\\', '/').split('?')[0]!)
      if (modules.length && modules.every((id) => otherLanguage(id) || named(LEFT_OUT, id)))
        continue
      const added = [...chunksFor(bundle, target)].filter((name) => !kept.has(name))
      const size = added.reduce((sum, name) => sum + (chunkOf(name)?.code.length ?? 0), 0)
      if (size > LARGE && !modules.some((id) => named(KEPT_LARGE, id)))
        errors.push(
          `The shell can load ${modules.join(', ')} late (${target}, ${Math.round(size / 1000)} KB, from ${file}): name it in LEFT_OUT or KEPT_LARGE (apps/web/config/late-shell.ts) with the reason.`,
        )
      for (const name of added) kept.add(name)
    }
  return {
    files: [...kept].filter((name) => !own.has(name) && /\.(?:js|css)$/.test(name)),
    errors,
  }
}
