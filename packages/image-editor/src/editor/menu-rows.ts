// SPDX-License-Identifier: Apache-2.0
/**
 * The rows of the Edit, Select, Image, Layer and Filter menus beside File (docs/spec/image-editor.md,
 * Menus beside File), as the shared menu bar's entries. The bar's buttons draw at once; this
 * module loads when the bar is first pointed at or focused, or a menu opens (Budgets).
 */
import '../late/words'
import { aiMakes } from '@gladoffice/platform/ai-makes'
import { IS_MAC } from '@gladoffice/i18n'
import type { MenuBarEntry, MenuBarRow } from '@gladoffice/ui/svelte/MenuBar.svelte'
import MenuBarSubmenu from '@gladoffice/ui/svelte/MenuBarSubmenu.svelte'
import type { Key } from '../i18n'
import { lateText } from '../late/strings.svelte'
import { rotateAngleRow } from '../rotate/row'
import type { CommandDef } from '../tools/context'
import { formatCombo } from '../keys'
import { colorizeShipped, denoiseShipped } from '@gladoffice/cutout/folder'
import { hasColour } from '../adjust/chroma'
import {
  contentAwareFill,
  copyPixels,
  generativeFill,
  pasteFromMenu,
  smartCommand,
  smartUpscale,
} from './actions'
import { fitCanvas, removeBackground, revealAll, turnImage } from './long-actions'
import { redo, settle, undo } from './commands'
import { runCommand } from './context'
import { deselect, invert, reselect, selectAll } from './select'
import type { EditorState } from './state.svelte'
import { loadOnUse } from './load-on-use'

/** Select › Feather, the row with its radius field */
export { default as FeatherRow } from './FeatherRow.svelte'

/** the editors whose Colorize dialog is loading or open: a second click joins it */
const colorizing = new WeakSet<EditorState>()
/** Filter › Colorize…: its dialog, applied at once on Apply (docs/spec/image-editor.md, Colorize) */
async function colorize(ed: EditorState) {
  const layer = ed.doc.layers[ed.doc.active]
  if (!layer || layer.kind || colorizing.has(ed)) return
  colorizing.add(ed)
  try {
    await ed.enqueue(
      async () => (await (await loadOnUse()).colorizeCommand()).colorizePicture(ed, layer),
      { finish: true },
    )
  } finally {
    colorizing.delete(ed)
  }
}

/** Edit › Cut and Copy: the write starts inside the click; refused, the status bar names the keys */
const copyFromMenu = (ed: EditorState, cut: boolean) =>
  void copyPixels(ed, cut, ed.t('copyPressKeys', { keys: ed.keyHint(cut ? 'cut' : 'copy') }))

/**
 * Layer › Rasterize layer (docs/spec/image-editor.md, Layer model › Shape layers): the active
 * shape or text layer's source dropped. Only this row (owner, 2026-11-23); the 'layer'
 * commands of the packs keep to their keys.
 */
function rasterizeRow(ed: EditorState): Row {
  const layer = ed.doc.layers[ed.doc.active]
  return {
    id: 'rasterize',
    label: ed.t('rasterizeLayer'),
    // the layer active at the click, after what is still landing (a restyle waiting for its
    // font), so it rasterizes that
    run: () => {
      const target = ed.doc.captureTarget(ed.doc.layers[ed.doc.active])
      void ed.enqueue(async () =>
        (await import('../shape/rasterize')).rasterizeLayer(ed.doc, target),
      )
    },
    disabled: ed.busy || !!ed.several || !(layer?.shape || layer?.text),
    mark: 'data-pe-rasterize-layer',
  }
}

/** Recognize text's dialog beside the canvas (src/ocr/), loaded when the row is chosen */
async function recogniseText(ed: EditorState) {
  // the pending transform or crop is applied in a turn of its own, as a step (Busy); during a
  // long action the row does nothing, and an editor closing meanwhile opens no dialog
  if (ed.busy) return
  try {
    await ed.enqueue(() => settle(ed))
  } catch {
    return
  }
  const { default: dialog } = await import('../ocr/OcrDialog.svelte')
  ed.ctx.dialog(dialog, { style: { font: ed.font, bold: ed.bold, color: ed.colors.foreground } })
}

type BarMenu = 'edit' | 'select' | 'image' | 'layer' | 'filter'

type Row = {
  id: string
  label: string
  keys?: string
  run?: () => void
  disabled?: boolean
  mark?: string
  /** a checkbox row's state (Image › Pixel art) */
  checked?: boolean
  /** the row's tooltip: what it does, or what it needs first */
  title?: string
  /** a submenu row's groups (Image › Adjustments, Image rotation) */
  sub?: Section[]
}
type Section = Row[]

/**
 * Image › Adjustments in Photoshop's order and groups (owner decision, 2026-11-21): tone,
 * colour, the mappings, then Desaturate. An adjustment no pack brings is left out.
 */
const ADJUSTMENTS: readonly (readonly string[])[] = [
  ['brightnessContrast', 'levels', 'curves'],
  [
    'hueSaturation',
    'hslRanges',
    'temperatureTint',
    'colorBalance',
    'blackAndWhite',
    'photoFilter',
    'channelMixer',
  ],
  ['invertColors', 'threshold', 'gradientMap', 'selectiveColor'],
  ['desaturate'],
]
const SIZES = ['imageSize', 'canvasSize']
const AUTO = ['autoTone', 'autoColor', 'autoEnhance']

/**
 * Content-aware fill of the selection, at once (Select and Edit menus; docs/spec/image-editor.md,
 * Tools › Content-aware fill): disabled without a selection, its tooltip then says to make one
 */
const fillRow = (ed: EditorState, mark: string): Row => ({
  id: 'content-aware-fill',
  label: ed.t('contentAwareFill'),
  keys: ed.keyHint('contentAwareFill'),
  run: () => void contentAwareFill(ed),
  disabled: ed.busy || !ed.hasSelection,
  title: lateText(ed.code, ed.hasSelection ? 'contentAwareFillTip' : 'selectAreaFirst'),
  mark,
})

/** Both fills; the generative one only while the user's provider fills (generated-pictures.md) */
const fillRows = (ed: EditorState, mark: string): Section => [
  fillRow(ed, mark),
  ...(aiMakes() === 'fill'
    ? [
        {
          id: 'generative-fill',
          label: `${ed.t('generativeFill')}…`,
          run: () => void generativeFill(ed),
          disabled: ed.busy || !ed.hasSelection,
          title: lateText(ed.code, ed.hasSelection ? 'generativeFillTip' : 'selectAreaFirst'),
          mark: 'data-pe-generative-fill',
        },
      ]
    : []),
]

const commandRow = (ed: EditorState, command: CommandDef): Row => {
  const off = ed.commandsOff.has(command.id)
  const why = off ? command.disabledTip?.(ed.ctx) : undefined
  return {
    id: command.id,
    label: command.dialog ? `${ed.t(command.name)}…` : ed.t(command.name),
    keys: command.shortcut?.[0] ? formatCombo(command.shortcut[0], IS_MAC, ed.code) : '',
    run: () => runCommand(ed, command),
    disabled: off,
    mark: `data-pe-command-${command.id}`,
    ...(why ? { title: ed.t(why) } : {}),
  }
}
/**
 * The Filter menu's last group, the models on the device (docs/spec/image-editor.md, Smart
 * Denoise); a row whose model the build does not ship is left out
 */
const smartFilters = (ed: EditorState): Section => [
  ...(denoiseShipped()
    ? [
        {
          id: 'smartDenoise',
          label: `${lateText(ed.code, 'smartDenoise')}…`,
          run: () => void smartCommand(ed, 'denoise'),
          disabled: ed.busy || !!ed.several,
          mark: 'data-pe-command-smartDenoise',
        },
      ]
    : []),
  ...(colorizeShipped() ? [colorizeRow(ed)] : []),
]

/** Colorize… (docs/spec/image-editor.md, Colorize): for a black and white pixel layer */
function colorizeRow(ed: EditorState): Row {
  const layer = ed.doc.layers[ed.doc.active]
  const coloured = !!layer && !layer.kind && hasColour(layer.pixels)
  return {
    id: 'colorize',
    label: `${lateText(ed.code, 'colorize')}…`,
    run: () => void colorize(ed),
    disabled: ed.busy || !!ed.several || coloured,
    mark: 'data-pe-command-colorize',
    ...(coloured ? { title: lateText(ed.code, 'colorizeHasColour') } : {}),
  }
}

/**
 * Looks… (docs/spec/image-editor.md, Looks), the Filter menu's first row: run as a pack's
 * command is, on the layer requested at the click; its dialog loads on first use
 */
const looksCommand: Pick<CommandDef, 'run'> = {
  run: async (ctx, surface) => (await import('../looks/open')).openLooks(ctx, surface),
}
const looksRow = (ed: EditorState): Row => ({
  id: 'looks',
  label: `${ed.t('looks')}…`,
  run: () => runCommand(ed, looksCommand),
  disabled: ed.busy || !!ed.several,
  mark: 'data-pe-command-looks',
})

/** the packs' commands for a menu, one section for each pack */
const packSections = (ed: EditorState, id: BarMenu): Section[] =>
  ed.added.map((pack) => pack.commands.filter((c) => c.menu === id).map((c) => commandRow(ed, c)))

/**
 * The Image menu (docs/spec/image-editor.md, Menus beside File; owner decision, 2026-11-21):
 * Adjustments ▸ | Image size…, Smart Upscale & Enhance…, Canvas size…, Fit canvas to content | Image rotation ▸ |
 * Remove background…, Recognize text… | what other packs add (Insert from image library…)
 */
function imageSections(ed: EditorState, rotation: Section[], tools: Section): Section[] {
  const packs = packSections(ed, 'image')
  const byId = new Map(packs.flat().map((row) => [row.id, row]))
  const adjustments = ADJUSTMENTS.map((group) => group.flatMap((id) => byId.get(id) ?? [])).filter(
    (group) => group.length,
  )
  // Auto Tone, Auto Color, Auto Enhance… after Adjustments, as in Photoshop (Auto adjustments)
  const auto = AUTO.flatMap((id) => byId.get(id) ?? [])
  const taken = new Set([...ADJUSTMENTS.flat(), ...SIZES, ...AUTO])
  const fit: Row = {
    id: 'fit-canvas',
    label: ed.t('fitCanvas'),
    run: () => void ed.enqueue(() => fitCanvas(ed), { finish: true }),
    disabled: ed.busy,
    mark: 'data-pe-fit-canvas',
  }
  // Smart Upscale & Enhance… right after Image size… (docs/spec/image-editor.md, Smart Upscale & Enhance)
  const upscale: Row = {
    id: 'upscale',
    label: `${lateText(ed.code, 'upscaleEnhance')}…`,
    run: () => void smartUpscale(ed),
    disabled: ed.busy || !!ed.several || !!ed.doc.layers[ed.doc.active]?.kind,
    mark: 'data-pe-command-upscale',
  }
  const sizes = SIZES.flatMap((id) => byId.get(id) ?? [])
  const sub = (id: string, key: 'adjustments' | 'imageRotation', groups: Section[]): Section =>
    groups.length ? [{ id, label: lateText(ed.code, key), sub: groups, mark: `data-pe-${id}` }] : []
  return [
    sub('adjustments', 'adjustments', adjustments),
    auto,
    [
      ...sizes.slice(0, 1),
      upscale,
      ...sizes.slice(1),
      fit,
      // Image › Reveal All (docs/spec/image-editor.md, Pixels outside the canvas)
      {
        id: 'reveal-all',
        label: ed.t('revealAll'),
        run: () => void ed.enqueue(() => revealAll(ed), { finish: true }),
        disabled: ed.busy,
        mark: 'data-pe-reveal-all',
      },
    ],
    sub('image-rotation', 'imageRotation', rotation),
    tools,
    // Image › Pixel art, the picture's mode (docs/spec/image-editor.md, Pixel art)
    [
      {
        id: 'pixel-art',
        label: ed.t('pixelArt'),
        checked: ed.pixel.on,
        run: () => void import('../pixel/mode').then((m) => m.toggle(ed)),
        disabled: ed.busy,
        mark: 'data-pe-pixel-art',
      },
    ],
    ...packs.map((section) => section.filter((row) => !taken.has(row.id))),
  ]
}

function sections(ed: EditorState, id: BarMenu, canUndo: boolean, canRedo: boolean): Section[] {
  const turn = (
    id: string,
    label: Key,
    way: Parameters<typeof turnImage>[1],
    mark: string,
  ): Row => ({
    id,
    label: ed.t(label),
    run: () => void ed.enqueue(() => turnImage(ed, way), { finish: true }),
    disabled: ed.busy,
    mark,
  })
  const all: Section[] =
    id === 'edit'
      ? [
          [
            {
              id: 'undo',
              label: ed.t('undo'),
              keys: ed.keyHint('undo'),
              run: () => undo(ed),
              disabled: !canUndo,
              mark: 'data-pe-undo',
            },
            {
              id: 'redo',
              label: ed.t('redo'),
              keys: ed.keyHint('redo'),
              run: () => redo(ed),
              disabled: !canRedo,
              mark: 'data-pe-redo',
            },
          ],
          [
            {
              id: 'cut',
              label: ed.t('cut'),
              keys: ed.keyHint('cut'),
              run: () => copyFromMenu(ed, true),
              mark: 'data-pe-cut',
            },
            {
              id: 'copy',
              label: ed.t('copy'),
              keys: ed.keyHint('copy'),
              run: () => copyFromMenu(ed, false),
              mark: 'data-pe-copy',
            },
            {
              id: 'paste',
              label: ed.t('paste'),
              keys: ed.keyHint('paste'),
              run: () => void pasteFromMenu(ed),
              mark: 'data-pe-paste',
            },
            {
              id: 'paste-in-place',
              label: ed.t('pasteInPlace'),
              keys: ed.keyHint('pasteInPlace'),
              run: () => void pasteFromMenu(ed, true),
              mark: 'data-pe-paste-in-place',
            },
          ],
          fillRows(ed, 'data-pe-edit-fill'),
        ]
      : id === 'select'
        ? [
            [
              {
                id: 'select-all',
                label: ed.t('selectAll'),
                keys: ed.keyHint('selectAll'),
                run: () => selectAll(ed),
              },
              {
                id: 'deselect',
                label: ed.t('deselect'),
                keys: ed.keyHint('deselect'),
                run: () => deselect(ed),
                disabled: !ed.hasSelection,
              },
              {
                id: 'reselect',
                label: ed.t('reselect'),
                keys: ed.keyHint('reselect'),
                run: () => reselect(ed),
                disabled: ed.dropped?.geometry !== ed.doc.geometry,
              },
              {
                id: 'invert',
                label: ed.t('invert'),
                keys: ed.keyHint('invert'),
                run: () => invert(ed),
                mark: 'data-pe-invert',
              },
            ],
            [...fillRows(ed, 'data-pe-menu-fill'), ...packSections(ed, 'select').flat()],
          ]
        : id === 'image'
          ? imageSections(
              ed,
              [
                [
                  turn('rotate-180', 'rotate180', 'half', 'data-pe-rotate-180'),
                  turn('rotate-right', 'rotateRight', 'right', 'data-pe-rotate-right'),
                  turn('rotate-left', 'rotateLeft', 'left', 'data-pe-rotate-left'),
                  rotateAngleRow(ed),
                ],
                [
                  turn('flip-horizontal', 'flipH', 'flipH', 'data-pe-flip-image-h'),
                  turn('flip-vertical', 'flipV', 'flipV', 'data-pe-flip-image-v'),
                ],
              ],
              [
                {
                  id: 'remove-background',
                  label: `${ed.t('removeBackground')}…`,
                  run: () => void removeBackground(ed),
                  disabled: ed.busy || !!ed.several,
                  mark: 'data-pe-remove-background',
                },
                {
                  id: 'recognise-text',
                  label: `${lateText(ed.code, 'ocrMenu')}…`,
                  run: () => void recogniseText(ed),
                  disabled: ed.busy,
                  mark: 'data-pe-recognise-text',
                },
              ],
            )
          : id === 'layer'
            ? [[rasterizeRow(ed)]]
            : id === 'filter'
              ? [[looksRow(ed)], ...packSections(ed, id), smartFilters(ed)]
              : packSections(ed, id)
  return all.filter((section) => section.length)
}

/** groups of rows as the shared menu bar's entries, parted by separators; a row with `sub` opens a submenu */
function toEntries(groups: Section[], id: BarMenu): MenuBarEntry[] {
  return groups.flatMap((section, at) => [
    ...(at ? (['separator'] as const) : []),
    ...section.map((row): MenuBarEntry => {
      const common = {
        label: row.label,
        disabled: row.disabled,
        command: `image.${id}.${row.id}`,
        attrs:
          row.mark || row.title
            ? {
                ...(row.mark ? { [row.mark]: '' } : {}),
                ...(row.title ? { title: row.title } : {}),
              }
            : undefined,
      }
      return row.sub
        ? { ...common, entries: toEntries(row.sub, id) as MenuBarRow[], view: MenuBarSubmenu }
        : {
            ...common,
            shortcut: row.keys || undefined,
            run: row.run!,
            ...(row.checked === undefined ? {} : { checked: row.checked, checkbox: true }),
          }
    }),
  ])
}

/** a menu's rows as the shared menu bar's entries, its groups parted by separators */
export function entries(
  ed: EditorState,
  id: BarMenu,
  canUndo: boolean,
  canRedo: boolean,
): MenuBarEntry[] {
  return toEntries(sections(ed, id, canUndo, canRedo), id)
}
