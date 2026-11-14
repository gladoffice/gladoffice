// SPDX-License-Identifier: Apache-2.0
// What the app itself says about its apps and formats (docs/spec/knowledge-site.md, Never
// disagrees with the app): read from apps/web/src/file-kind.ts, new-links.ts and the shell's
// English dictionary. It imports the app's modules, so it runs in a build script
// (scripts/knowledge-data.ts writes it to .cache/knowledge.json) and in the tests, never in a
// page.
import {
  editorChoiceFor,
  editors,
  fileKind,
  homeCategories,
  viewerKinds,
} from '../../../../web/src/file-kind'
import { en as shell } from '../../../../web/src/i18n/en'
import { newRoute } from '../../../../web/src/new-links'

export interface AppData {
  /** each kind's extensions, as file-kind lists them */
  editors: Record<
    string,
    { extensions: string[]; typical: number; saves?: string; openOnly?: string[]; aliases?: string[]; viewer?: boolean }
  >
  viewerKinds: string[]
  /** Home's cards: what each opens and saves and what it exports */
  homeCategories: {
    id: string
    kind: string
    opensAndSaves: string[]
    exports: string[]
    /** shown with a Preview label (file-kind.ts, HomeCategory.preview) */
    preview?: true
  }[]
  /** the shell's English names, by kind and by Home card (`label_<id>`) */
  labels: Record<string, string>
  /** a new-link type → the Home card or viewer it opens */
  newLinks: Record<string, string>
  /** an extension → the kinds that open it, the default first (fileKind, editorChoiceFor) */
  opensIn: Record<string, string[]>
}

export function readAppData(newLinkTypes: readonly string[]): AppData {
  const labels: Record<string, string> = {}
  for (const [key, value] of Object.entries(shell))
    if (key.startsWith('label_') && typeof value === 'string') labels[key.slice(6)] = value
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
      opensAndSaves: c.opensAndSaves.map((e) => e.replace(/^\./, '')),
      exports: c.exports.map((e) => e.replace(/^\./, '')),
      ...(c.preview ? { preview: true as const } : {}),
    })),
    labels,
    newLinks,
    opensIn,
  }
}
