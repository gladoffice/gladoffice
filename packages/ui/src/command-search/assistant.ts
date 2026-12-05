// SPDX-License-Identifier: Apache-2.0
// The assistant asks where (docs/spec/command-search.md): an AI finds a control in the same
// index the command search builds (the adapter's live commands, the shared File menu and
// quick-access rows, the aliases, the same ranking) and shows it as acting on a row does:
// what holds it opens and it is spotlit. Nothing runs. In the lazy `command-search` chunk.
import { search } from './build'
import { loadIndex, locateIn, placeNote, showCommand } from './open'
import { commandSearchIn } from './registry'
import { searchStrings } from './strings'
import type { FoundControl, ShownControl } from '@gladoffice/platform'
import type { CommandSearchSource, SearchCommand } from './types'

/** Where to search: an adapter, the quick-access group beside it and the interface language. */
export interface SearchTarget {
  source: CommandSearchSource
  /** the quick access whose File menu and buttons join the index; null for the shell */
  group: Element | null
  lang: string
}

/** The search's strings in `lang` (the shell's controls take their path's name from them). */
export const stringsFor = (lang: string) => searchStrings.stringsFor(lang)

const described = (command: SearchCommand): FoundControl => ({
  id: command.id,
  name: command.name,
  ...(command.nameEn ? { nameEn: command.nameEn } : {}),
  path: [...command.path],
  ...(command.shortcut ? { shortcut: command.shortcut } : {}),
  place: command.place,
  ...(command.disabled ? { disabled: true } : {}),
  ...(command.reason ? { reason: command.reason } : {}),
})

async function read(target: SearchTarget) {
  const strings = await searchStrings.stringsFor(target.lang)
  return { strings, index: await loadIndex(target.source, target.group, strings, target.lang) }
}

/** The best matches for `query`, ranked as the search ranks them, at most `limit`. */
export async function findControlsIn(
  target: SearchTarget,
  query: string,
  limit: number,
): Promise<FoundControl[]> {
  const { index } = await read(target)
  return search(index.entries, query, [], target.lang).slice(0, limit).map(described)
}

/** Shows control `id` as Enter on its row does; undefined when the index does not hold it. */
export async function showControlIn(
  target: SearchTarget,
  id: string,
): Promise<ShownControl | undefined> {
  const { strings, index } = await read(target)
  const command = index.entries.find((entry) => entry.command.id === id)?.command
  if (!command) return undefined
  const button = target.group?.querySelector<HTMLElement>('[data-command="quick.search"]') ?? null
  const outcome = await showCommand(
    command,
    () => locateIn(index, target.group, id),
    button,
    strings,
    target.lang,
  )
  const note =
    outcome === 'unavailable'
      ? strings.unavailable
      : outcome === 'shown'
        ? undefined
        : placeNote(command, strings, target.lang)
  return {
    ...described(command),
    shown: outcome === 'shown',
    outcome,
    ...(note ? { note } : {}),
  }
}

/** The search of the editor drawn in `root` (its registered quick access), if it has one. */
async function editorIn(root: Node): Promise<SearchTarget | undefined> {
  const entry = commandSearchIn(root)
  if (!entry) return undefined
  return { source: await entry.provider(), group: entry.group, lang: entry.lang() }
}

/** `findControlsIn` for the editor in `root`; undefined when it has no command search. */
export async function findControls(
  root: Node,
  query: string,
  limit: number,
): Promise<FoundControl[] | undefined> {
  const target = await editorIn(root)
  return target && findControlsIn(target, query, limit)
}

/**
 * `showControlIn` for the editor in `root`: undefined when it has no command search, null
 * when its index does not hold `id`.
 */
export async function showControl(
  root: Node,
  id: string,
): Promise<ShownControl | null | undefined> {
  const target = await editorIn(root)
  return target && ((await showControlIn(target, id)) ?? null)
}
