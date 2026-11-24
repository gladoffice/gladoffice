// SPDX-License-Identifier: Apache-2.0
// What the app itself says about its apps and formats (docs/spec/knowledge-site.md, Never
// disagrees with the app): read from apps/web/src/file-kind.ts, new-links.ts and the shell's
// dictionaries (its names of the apps in every language). It imports the app's modules, so it runs in a build script
// (scripts/knowledge-data.ts writes it to .cache/knowledge.json) and in the tests, never in a
// page.
import {
  editorChoiceFor,
  editors,
  fileKind,
  homeCategories,
  viewerKinds,
} from '@gladoffice/web/src/file-kind'
import { conversions, openWith } from '@gladoffice/platform/conversions'
import { en as shell } from '@gladoffice/web/src/i18n/en'
import { newRoute } from '@gladoffice/web/src/new-links'

export interface AppData {
  /** each kind's extensions, as file-kind lists them */
  editors: Record<
    string,
    {
      extensions: string[]
      typical: number
      saves?: string
      openOnly?: string[]
      aliases?: string[]
      viewer?: boolean
      alsoExports?: string[]
    }
  >
  viewerKinds: string[]
  /** Home's cards: what each opens, saves and exports (shell.md, Format bubbles) */
  homeCategories: {
    id: string
    kind: string
    opens: string[]
    saves: string[]
    exports: string[]
  }[]
  /** the shell's English names, by kind and by Home card (`label_<id>`) */
  labels: Record<string, string>
  /** the same names in every other language the shell has (Languages, App names) */
  labelsIn: Record<string, Record<string, string>>
  /** a new-link type → the Home card or viewer it opens */
  newLinks: Record<string, string>
  /** an extension → the kinds that open it, the default first (fileKind, editorChoiceFor) */
  opensIn: Record<string, string[]>
  /**
   * every conversion the app does in the Alpha build (3D off; @gladoffice/platform/conversions):
   * a source extension, a written one and the kind that does it, the default editor first
   */
  conversions: Capability[]
  /** every format some kind writes, its own file's format included (Alpha switches) */
  writes: string[]
}

/** one conversion of the capability table (raw extensions; `docKind`: only for that .glad kind) */
export interface Capability {
  from: string
  to: string
  kind: string
  docKind?: string[]
}

/** the Alpha build's switches (architecture.md, Feature switches) */
const ALPHA = { '3d': false, svg: true, video: true } as const

/**
 * The conversion table as pairs (Conversion diagrams): each kind's sources (what it opens and the
 * formats Open with gives it) to each target its lists allow for that source. Export "images"
 * (Docs' and PDF's pages as pictures) writes one PNG, or a ZIP of them, so it counts as PNG too.
 */
function readCapabilities(): Capability[] {
  const out: Capability[] = []
  const seen = new Set<string>()
  // the default editor of a format first: Open with's order, then the kinds in table order
  // a kind's sources: what it opens, what Open with gives it, and what a target names beyond
  // those (the PDF editor's Combine files takes office files and pictures)
  const opened = (entry: (typeof conversions)[number]) => [
    ...entry.opens,
    ...openWith.filter((c) => c.editors.includes(entry.kind)).flatMap((c) => c.extensions),
  ]
  const sources = (entry: (typeof conversions)[number]) => [
    ...opened(entry),
    ...entry.targets.flatMap((t) => t.from ?? []),
  ]
  const rank = (ext: string, kind: string) => {
    const choice = openWith.find((c) => c.extensions.includes(ext))
    return choice ? Math.max(0, choice.editors.indexOf(kind as never)) : 0
  }
  const all: [number, Capability][] = []
  for (const entry of conversions) {
    if (entry.feature && !ALPHA[entry.feature]) continue
    const own = new Set(opened(entry))
    for (const from of new Set(sources(entry)))
      for (const t of entry.targets) {
        // a file the kind does not open reaches only the targets that name it
        if (t.from ? !t.from.includes(from) : !own.has(from)) continue
        // pictures to PDF is the PDF editor's converter, whichever editor lists it
        const kind = t.via === 'pictures-to-pdf' ? 'pdf' : entry.kind
        for (const to of t.id === 'images' ? [t.ext, 'png'] : [t.file ?? t.ext]) {
          if (to === from) continue
          all.push([
            rank(from, kind),
            { from, to, kind, ...(t.docKind ? { docKind: [...t.docKind] } : {}) },
          ])
        }
      }
  }
  for (const [, c] of all.sort((a, b) => a[0] - b[0])) {
    const key = `${c.from}>${c.to}>${c.kind}>${c.docKind?.join() ?? ''}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push(c)
  }
  return out
}

/** a shell dictionary's app names (`label_<id>` → id) */
function labelsOf(dictionary: Record<string, unknown>): Record<string, string> {
  const labels: Record<string, string> = {}
  for (const [key, value] of Object.entries(dictionary))
    if (key.startsWith('label_') && typeof value === 'string') labels[key.slice(6)] = value
  return labels
}

/** the shell's dictionaries of these languages (apps/web/src/i18n/<lang>.ts) */
export async function shellDictionaries(
  langs: readonly string[],
): Promise<Record<string, Record<string, unknown>>> {
  const entries = await Promise.all(
    langs
      .filter((lang) => lang !== 'en')
      .map(async (lang) => {
        const module = (await import(`@gladoffice/web/src/i18n/${lang}.ts`)) as {
          default: Record<string, unknown>
        }
        return [lang, module.default] as const
      }),
  )
  return Object.fromEntries(entries)
}

/** the app's data; `shells`: the shell's other dictionaries by language (shellDictionaries) */
export function readAppData(
  newLinkTypes: readonly string[],
  shells: Record<string, Record<string, unknown>> = {},
): AppData {
  const labels = labelsOf(shell)
  const labelsIn = Object.fromEntries(
    Object.entries(shells).map(([lang, dictionary]) => [lang, labelsOf(dictionary)]),
  )
  const opensIn: Record<string, string[]> = {}
  for (const kind of Object.keys(editors) as (keyof typeof editors)[])
    for (const ext of editors[kind].extensions) {
      const name = `file.${ext}`
      const choice = editorChoiceFor(name)
      opensIn[ext] = choice ? [...choice.editors] : [fileKind(name)!]
    }
  const newLinks: Record<string, string> = {}
  for (const type of newLinkTypes) {
    const target = newRoute(`new/${type}`)?.target
    if (target) newLinks[type] = target.category
  }
  return {
    editors: JSON.parse(JSON.stringify(editors)),
    viewerKinds: [...viewerKinds],
    homeCategories: homeCategories.map((c) => ({
      id: c.id,
      kind: c.kind,
      opens: c.opens.map((e) => e.replace(/^\./, '')),
      saves: c.saves.map((e) => e.replace(/^\./, '')),
      exports: c.exports.map((e) => e.replace(/^\./, '')),
    })),
    labels,
    labelsIn,
    newLinks,
    opensIn,
    conversions: readCapabilities(),
    writes: [
      ...new Set(
        conversions
          .filter((entry) => !entry.feature || ALPHA[entry.feature])
          .flatMap((entry) => entry.targets.map((t) => t.file ?? t.ext)),
      ),
    ],
  }
}
