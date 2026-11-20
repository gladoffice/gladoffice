// SPDX-License-Identifier: Apache-2.0
// The Audio editor's command search adapter (docs/spec/command-search.md): loaded on use, when
// the quick-access Search commands button is first pressed. Its commands are read when the
// search opens from the editor's own models: the toolbar's groups (ToolbarOverflow), the Edit
// and Effects menus (MenuBar), then the Sound effects button, the transport and the selected
// track's controls as they are drawn. The File menu's rows and quick access come from the
// shared code.
import type { MenuBarMenu } from '@gladoffice/ui/svelte/MenuBar.svelte'
import type { ToolbarGroup } from '@gladoffice/ui/svelte/ToolbarOverflow.svelte'
import {
  isShown,
  menuBarCommands,
  revealInToolbar,
  revealMenuBarRow,
  type CommandSearchSource,
  type SearchCommand,
} from '@gladoffice/ui/command-search'
import type { AudioController } from './controller.svelte'
import { en, uiLang, type Key } from './i18n'

export interface AudioSearchContext {
  /** the editor's root (`.au-editor`) */
  root: () => HTMLElement | undefined
  controller: () => AudioController
  /** the toolbar's groups: their items are the commands, the More menu's rows when folded */
  groups: readonly ToolbarGroup[]
  /** the Edit and Effects menus */
  menus: () => readonly MenuBarMenu[]
}

/**
 * Commands that remove sound or a track at once, with no dialog to confirm them: Run leaves
 * them to the person's own click (docs/spec/command-search.md, Run).
 */
const NOT_RUN = new Set(['toolbar.delete', 'track.remove'])

/** The toolbar group that holds the Edit and Effects menus. */
const MENUS_GROUP = 'menus'

export function source(ctx: AudioSearchContext): CommandSearchSource {
  /** where each listed command is shown: the toolbar, a menu, or a control drawn in place */
  const places = new Map<string, 'toolbar' | 'menu' | 'drawn'>()
  return {
    editor: 'audio',
    commands() {
      const c = ctx.controller()
      const root = ctx.root()
      const english = uiLang(c.lang) === 'en'
      /**
       * The English name of a command named `name` by the key its id ends in (`toolbar.cut`,
       * `effect.gain`, `insert.speech` → insertSpeech), when that key does name it.
       */
      const nameEn = (id: string, name: string): { nameEn?: string } => {
        if (english) return {}
        const [prefix, rest = ''] = id.split('.')
        const key = [rest, prefix + rest.charAt(0).toUpperCase() + rest.slice(1)].find(
          (candidate): candidate is Key => candidate in en && c.t(candidate as Key) === name,
        )
        return key && en[key] !== name ? { nameEn: en[key] } : {}
      }
      const commands: SearchCommand[] = []
      places.clear()
      const add = (command: SearchCommand, place: 'toolbar' | 'menu' | 'drawn') => {
        if (places.has(command.id)) return
        places.set(command.id, place)
        commands.push({
          ...command,
          ...nameEn(command.id, command.name),
          direct: command.direct ?? !NOT_RUN.has(command.id),
        })
      }
      const sounds = root?.querySelector<HTMLButtonElement>(
        '[data-command="toolbar.sound-effects"]',
      )
      if (sounds)
        add(
          {
            id: 'toolbar.sound-effects',
            name: c.t('soundEffects'),
            path: [c.t('toolbar')],
            ...(sounds.disabled ? { disabled: true } : {}),
            place: 'toolbar',
          },
          'drawn',
        )
      // the toolbar's buttons first: Cut, Copy, Paste… are buttons and Edit menu rows both
      for (const group of ctx.groups) {
        if (group.id === MENUS_GROUP) continue
        for (const row of group.items()) {
          if (row === 'separator' || !row.command) continue
          add(
            {
              id: row.command,
              name: row.label,
              path: [c.t('toolbar')],
              ...(row.shortcut ? { shortcut: row.shortcut } : {}),
              ...(row.disabled ? { disabled: true } : {}),
              place: 'toolbar',
            },
            'toolbar',
          )
        }
      }
      for (const command of menuBarCommands(ctx.menus()).commands) add(command, 'menu')
      // the transport and the selected track's controls, as drawn
      const drawn = (selector: string, path: string) => {
        for (const control of root?.querySelectorAll<HTMLElement>(selector) ?? [])
          add(
            {
              id: control.dataset.command!,
              name: control.getAttribute('aria-label') ?? '',
              path: [path],
              ...((control as HTMLButtonElement).disabled ? { disabled: true } : {}),
              place: 'panel',
              // a slider's value is chosen in place
              direct: control.tagName === 'BUTTON' && !NOT_RUN.has(control.dataset.command!),
            },
            'drawn',
          )
      }
      drawn('.au-transport [data-command]', c.t('transport'))
      drawn(`${trackSelector(root)} .au-head-row [data-command]`, c.t('tracks'))
      return commands
    },
    reveal(id) {
      const root = ctx.root()
      if (!root) return null
      const toolbar = root.querySelector('.gladoffice-toolbar-overflow')
      switch (places.get(id)) {
        case 'toolbar':
          return revealInToolbar(toolbar, id)
        case 'menu': {
          const bar = root.querySelector('.au-menus')
          // folded, the menus' rows are the More menu's
          return bar && isShown(bar)
            ? revealMenuBarRow(bar, ctx.menus(), id)
            : revealInToolbar(toolbar, id)
        }
        case 'drawn':
          return (
            root.querySelector(`${trackSelector(root)} [data-command="${id}"]`) ??
            root.querySelector(`[data-command="${id}"]`)
          )
        default:
          return null
      }
    },
  }
}

/** The selected track (the first one when none is marked). */
function trackSelector(root: Element | undefined): string {
  return root?.querySelector('.au-track.au-selected') ? '.au-track.au-selected' : '.au-track'
}
