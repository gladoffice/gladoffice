// SPDX-License-Identifier: Apache-2.0
// The shell's own controls for the assistant's find_control and show_control (docs/spec/
// command-search.md, The assistant asks where): the generic adapter over the header and Home,
// as an editor's search reads its controls. Part of the workspace control's host; the command
// search's code loads on the first call, in its own chunk.
import type { FoundControl, ShownControl } from '@gladoffice/platform'
import { format } from '@gladoffice/i18n'
import { en as first, type ShellKey, type ShellStrings } from '../i18n/en'
import { enLate } from '../i18n/en-late'
import { currentLang, shownStrings } from '../i18n/runtime.svelte'

const en: ShellStrings = { ...first, ...enLate }

/** The header's controls: each one's stable `id` is its command id. */
const HEADER = '.shell-bar'
const BY_ID = `${HEADER} :is(button, a, summary)[id]:not([role="tab"], [role^="menuitem"])`
const BAR_MENU = 'bar-menu-button'

/**
 * Home's create cards are named by a formatted string (`createCardName`), which no single
 * key holds: each card's name in `strings`, by its `action_` key
 */
function cardNames(strings: ShellStrings): Record<string, string> {
  const s = (key: string) => strings[key as ShellKey] ?? en[key as ShellKey]
  const names: Record<string, string> = {}
  for (const key of Object.keys(en)) {
    const kind = /^action_(.+)$/.exec(key)?.[1]
    if (kind && s(`label_${kind}`))
      names[key] = format(s('createCardName'), {
        name: s(`label_${kind}`),
        action: s(key),
      })
  }
  return names
}

async function search() {
  const [{ domSource, isShown }, assistant] = await Promise.all([
    import('@gladoffice/ui/command-search'),
    import('@gladoffice/ui/command-search/assistant'),
  ])
  const lang = currentLang()
  const target = {
    source: domSource({
      editor: 'shell',
      root: () => document.body,
      byId: BY_ID,
      // an editor drawn in the page and the dock are not the shell's controls
      skip: '.editor-panel *, #agent-dock *',
      dictionaries: () => [
        [shownStrings(), en],
        [cardNames(shownStrings()), cardNames(en)],
      ],
      // on a phone the bar's buttons are rows of its Menu, carrying the buttons' ids
      menuRows: () => {
        const menu = document.getElementById(BAR_MENU)
        if (!menu || !isShown(menu)) return []
        const rows = document.querySelectorAll<HTMLElement>('#bar-menu-list [data-command]')
        return [
          {
            opener: `#${BAR_MENU}`,
            commands: [...rows].map((row) => ({
              id: row.dataset.command!,
              // the label for now (Theme has one per theme; the closed Menu shows none of them)
              name:
                [...row.querySelectorAll(':scope > span')]
                  .find((span) => getComputedStyle(span).display !== 'none')
                  ?.textContent?.trim() ?? '',
              path: [menu.getAttribute('aria-label') ?? ''],
              place: 'menu' as const,
            })),
          },
        ]
      },
    }),
    group: null,
    lang,
  }
  const topBar = (await assistant.stringsFor(lang)).topBar
  /** the header's controls are in the top bar: their path says so */
  const placed = <T extends FoundControl>(control: T): T =>
    document.getElementById(control.id)?.closest(HEADER)
      ? { ...control, path: [topBar, ...control.path] }
      : control
  return { assistant, target, placed }
}

export async function findShellControls(query: string, limit: number): Promise<FoundControl[]> {
  const { assistant, target, placed } = await search()
  return (await assistant.findControlsIn(target, query, limit)).map(placed)
}

export async function showShellControl(id: string): Promise<ShownControl | undefined> {
  const { assistant, target, placed } = await search()
  const shown = await assistant.showControlIn(target, id)
  return shown && placed(shown)
}
