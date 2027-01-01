// SPDX-License-Identifier: Apache-2.0
// The assistant asks where (docs/spec/command-search.md): an AI finds a control in the same
// index the command search builds (the adapter's live commands, the shared File menu and
// quick-access rows, the aliases, the same ranking) and shows it as acting on a row does:
// what holds it opens and it is spotlit. Nothing runs. In the lazy `command-search` chunk.
import { search } from './build'
import { loadIndex, locateIn, placeNote, showCommand } from './open'
import { searchStrings } from './strings'
import type { AgentErrorCode, FoundControl, Reply, ShownControl } from '@gladoffice/platform'
import {
  NO_INDEX,
  type CommandSearchHost,
  type CommandSearchSource,
  type SearchCommand,
} from './types'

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

/** Presses control `id` where it lives, as Run on its row does; `unavailable` while it is off. */
async function runControlIn(target: SearchTarget, id: string): Promise<ShownControl | undefined> {
  const { index } = await read(target)
  const command = index.entries.find((entry) => entry.command.id === id)?.command
  if (!command) return undefined
  const element = command.disabled
    ? undefined
    : ((await locateIn(index, target.group, id)) as HTMLElement | null | undefined)
  element?.click()
  return {
    ...described(command),
    shown: !!element,
    outcome: element ? 'shown' : 'unavailable',
  }
}

/** The search of the editor drawn in `root` (the quick access that keeps one), if it has one. */
async function editorIn(root: Node): Promise<SearchTarget | undefined> {
  for (const group of (root as ParentNode).querySelectorAll?.<CommandSearchHost>(
    '.gladoffice-quick-access',
  ) ?? []) {
    const entry = group.commandSearch
    if (entry) return { source: await entry.provider(), group, lang: entry.lang() }
  }
  return undefined
}

const ok = <T>(value: T): Reply<T> => ({ ok: true, value })
const fail = <T>(code: AgentErrorCode, message: string): Reply<T> => ({ ok: false, code, message })

/**
 * The editor control RPC's `findControls` for the editor drawn in `root` (agent-rpc.md): kept
 * here, out of the editor's first open, with the checks of its request.
 */
export async function findControls(
  root: Node | undefined,
  request: unknown,
): Promise<Reply<FoundControl[]>> {
  const { query, limit } = (request ?? {}) as { query?: unknown; limit?: unknown }
  if (typeof query !== 'string' || !query.trim() || query.length > 256)
    return fail('invalid', 'Give a query of 1 to 256 characters.')
  const count = Number.isSafeInteger(limit) ? Math.min(Math.max(limit as number, 1), 50) : 10
  const target = root && (await editorIn(root))
  return target ? ok(await findControlsIn(target, query, count)) : fail('unsupported', NO_INDEX)
}

/** The editor control RPC's `showControl` for the editor drawn in `root` (agent-rpc.md). */
export async function showControl(
  root: Node | undefined,
  request: unknown,
): Promise<Reply<ShownControl>> {
  const { id, run } = (request ?? {}) as { id?: unknown; run?: unknown }
  if (typeof id !== 'string' || !id || id.length > 300)
    return fail('invalid', 'Give a control id from find_control.')
  const target = root && (await editorIn(root))
  if (!target) return fail('unsupported', NO_INDEX)
  const shown = await (run === true ? runControlIn : showControlIn)(target, id)
  return shown ? ok(shown) : fail('invalid', 'There is no such control here; see find_control.')
}
