// SPDX-License-Identifier: Apache-2.0
/// <reference types="node" />
// The side panels' command list (panels/commands.ts; docs/spec/command-search.md, Artboard side
// panels) cannot drift from the markup: every `data-command` the panels draw is in it, or is a
// library item, and every command in it is drawn by its panel.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { triggerLabel } from '../../animation/catalogue'
import { editor } from '../../store/editorStore.svelte'
import { PANEL_COMMANDS, TRIGGER_LABELS } from './commands'

/** each side panel's markup: the panel and the parts it draws */
const FILES: Record<string, string[]> = {
  design: ['DesignPanel'],
  elements: [
    'ElementsPanel',
    'IconsSection',
    '../pickers/ShapeGrid',
    '../../model3d/InsertModel3d',
  ],
  text: ['TextPanel', '../pickers/WordArtGallery'],
  uploads: ['UploadsPanel'],
  draw: ['DrawPanel'],
  animate: [
    'AnimatePanel',
    'animate/AutoAnimate',
    'animate/EffectTiming',
    'animate/PageCamera',
    'animate/PageTransition',
    'animate/MotionPolicy',
    'animate/PrintNote',
  ],
  layers: ['LayersPanel'],
  comments: ['CommentsPanel'],
}

/** library items and rows of a list: no commands of their own (command-search.ts, SKIP) */
const ITEMS = [
  'panel.design.Remove shades',
  'panel.design.option',
  'panel.design.shade',
  'panel.icons.insert',
  'panel.text.font-combination',
  'panel.uploads.insert',
  'panel.uploads.Remove upload',
  // the file field the Upload button opens
  'panel.uploads.Upload images, video or audio',
  'panel.layers.Show',
  'panel.layers.Hide',
  'panel.layers.Lock',
  'panel.layers.Unlock',
]

/** a `data-command` (or a field's `command`) as a pattern: `{…}` and `${…}` match any part */
function pattern(id: string): RegExp {
  const parts = id.split(/\$?\{[^}]*\}/).map((part) => part.replace(/[.*+?^$()|[\]\\]/g, '\\$&'))
  return new RegExp(`^${parts.join('.+')}`)
}

const read = (name: string) =>
  readFileSync(fileURLToPath(new URL(`./${name}.svelte`, import.meta.url)), 'utf8')

describe('the side panels’ command list', () => {
  it.each(Object.entries(FILES))(
    'every data-command of the %s panel is in its list or is a library item',
    (panel, files) => {
      const listed = PANEL_COMMANDS.filter((command) => command.panel === panel).map(
        (command) => command.id,
      )
      const missing: string[] = []
      for (const file of files)
        // every quoted id: an attribute, a field's `command`, a branch of an expression
        for (const [, id] of read(file).matchAll(/["'`](panel\.[^"'`]*)["'`]/g)) {
          const match = pattern(id!)
          if (![...listed, ...ITEMS].some((candidate) => match.test(candidate)))
            missing.push(`${file}: ${id}`)
        }
      expect(missing).toEqual([])
    },
  )

  it('every listed command is drawn by its panel’s markup', () => {
    const drawn = new Map(
      Object.entries(FILES).map(([panel, files]) => [panel, files.map(read).join('\n')]),
    )
    const absent = PANEL_COMMANDS.filter((command) => {
      const markup = drawn.get(command.panel) ?? ''
      // a family's id is drawn by its template: `panel.draw.pen.{i}`
      const stem = command.id.replace(/\.[^.]*$/, '.')
      return !markup.includes(command.id) && !markup.includes(stem)
    }).map((command) => command.id)
    expect(absent).toEqual([])
  })

  it('an effect’s starts are named as the Animate panel names them', () => {
    for (const [category, kind] of [
      ['website', 'site'],
      ['presentation', 'deck'],
    ] as const) {
      editor.doc.kind = kind
      for (const [trigger, label] of Object.entries(TRIGGER_LABELS))
        expect(label(), `${category} ${trigger}`).toBe(
          triggerLabel(trigger as keyof typeof TRIGGER_LABELS, category),
        )
    }
  })

  it('ids are unique', () => {
    const ids = PANEL_COMMANDS.map((command) => command.id)
    expect(new Set(ids).size).toBe(ids.length)
  })
})
