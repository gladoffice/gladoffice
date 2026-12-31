// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
import { pasteFromMenu } from '@gladoffice/ui/clipboard-target'
import { isEditableTarget } from '@gladoffice/ui/editable-target'
import { longPress } from '@gladoffice/ui/long-press'
import { editor, findElement } from '../../store/editorStore.svelte'
import { isVideo } from '../../video/model'
import { t } from '../../i18n'
import { showContextMenu, toast, type MenuItem } from '../overlays.svelte'
import { toggleText } from '../toolbar/textStyle'
import {
  newPageAfter,
  clickFormatBackground,
  copyStyleAction,
  deletePageWithUndo,
  deleteWithUndo,
  pasteStyleAction,
  resetDesignAction,
} from '../actions'
import { resolveKind } from '../../export/html/kind'
import { canResize } from '../../data/presets'
import { keepsItsGroup, removeAutoLayout, toggleAutoLayout } from '../responsive/actions'
import { preview } from '../responsive/preview.svelte'
import { ui } from '../uiState.svelte'
import { pickAndFillImage, pictureStart } from './placeholders'
import { tableMenuItems } from './tableCommands'
import { safeFileName } from '../../export/gladoffice-file'
import { cancelAllDrags } from '../../utils/drag'
import { elementAabb, unionRects } from '../../utils/geometry'
import type { CanvasElement, Page, ShapeDefaults, ShapeElement } from '../../types'
import { linkHost } from '../../media/link-host'
import { copiedSlides } from '../../store/slideClipboard'
import { svgArtworkOf } from '../../media/artwork'
import { FEATURE_3D, FEATURE_LIVING, FEATURE_SVG } from '@gladoffice/platform/features'
import { openLivingPanel } from '../panels/living-open'
import { IS_MAC, platformShortcuts } from '@gladoffice/i18n'
import { locale } from '../../i18n/locale.svelte'

/** Right-click menu for the canvas: element actions, or page actions on empty space. */
export function openCanvasMenu(
  x: number,
  y: number,
  targetId: string | null,
  opts: CanvasMenuOptions = {},
) {
  if (targetId && !editor.selection.includes(targetId)) editor.select([targetId])
  const els = targetId ? editor.selectedElements : []
  showContextMenu(x, y, els.length ? elementItems(opts) : pageItems())
}

/** The canvas: a finger held still is a right click; in text the browser's long press selects. */
export function holdForMenu(canvas: HTMLElement) {
  let end = () => {}
  const press = (e: PointerEvent) => {
    // a second finger pinches
    if (!e.isPrimary || ui.pen || ui.drawShape || isEditableTarget(e.target)) return
    const { target, clientX, clientY } = e
    end = longPress(e, () => {
      target?.dispatchEvent(
        new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX, clientY }),
      )
    })
  }
  // on the way in: the selection's handles keep their presses to themselves
  canvas.addEventListener('pointerdown', press, true)
  // what the press began to move or pan stops as a menu opens, Android's own long press too
  canvas.addEventListener('contextmenu', cancelAllDrags, true)
  return () => {
    end()
    canvas.removeEventListener('pointerdown', press, true)
    canvas.removeEventListener('contextmenu', cancelAllDrags, true)
  }
}

/**
 * `save` hands a picture to the host (the editor's `saveExport`); `with3d` is the 3D
 * switch (docs/spec/scene3d.md, Feature switch): without it, no Edit in 3D editor;
 * `withSvg` the SVG switch (docs/spec/svg-editor.md, Feature switch): without it, no Edit
 * in SVG editor; `withLiving` the Living Photo switch (docs/spec/living-photo.md, 4.1)
 */
interface CanvasMenuOptions {
  save?: (blob: Blob, filename: string) => Promise<boolean>
  with3d?: boolean
  withSvg?: boolean
  withLiving?: boolean
}

/** The selection's right-click menu (also read by command search, command-search.ts) */
export function elementItems(opts: CanvasMenuOptions = {}): MenuItem[] {
  const with3d = opts.with3d ?? FEATURE_3D
  const withSvg = opts.withSvg ?? FEATURE_SVG
  const withLiving = opts.withLiving ?? FEATURE_LIVING
  const ids = editor.selection
  const els = editor.selectedElements

  const single = els.length === 1 ? els[0] : null
  const locked = els.some((e) => e.locked)
  // Cut and Delete take the unlocked ones of a mixed selection
  const fixed = els.every((e) => e.locked)
  // PowerPoint's order: clipboard, the element's own commands, arrange, link and picture,
  // format, delete
  const items: MenuItem[] = [
    // a group's kind: a layout frame or a plain group (Layout frames)
    ...(single?.type === 'group'
      ? [{ heading: single.autoLayout ? t('Layout frame') : t('Group') }]
      : []),
    {
      label: t('Cut'),
      shortcut: '⌘X',
      disabled: fixed,
      // the copy event marks the system clipboard as holding the editor's elements
      onClick: () => {
        editor.cutSelection()
        document.execCommand('copy')
      },
    },
    {
      label: t('Copy'),
      shortcut: '⌘C',
      onClick: () => {
        editor.copySelection()
        document.execCommand('copy')
      },
    },
    pasteItem(),
    'divider',
  ]
  if (single?.type === 'table' && !locked) items.push(...tableMenuItems(single), 'divider')
  if (single?.type === 'text' && !single.calc && !locked)
    items.push(
      { label: t('Edit text'), onClick: () => editor.startTextEdit(single.id) },
      {
        label: t('Convert to outlines'),
        onClick: () => void import('../toolbar/outline-text').then((m) => m.outlineText(single.id)),
      },
    )
  if (single?.type === 'shape' && !locked)
    items.push(
      { label: t('Change shape'), onClick: () => clickToolbar('change-shape') },
      { label: t('Edit points'), onClick: () => editor.startEditPoints(single.id) },
    )
  items.push('divider')
  if (els.length > 1)
    items.push({ label: t('Group'), shortcut: '⌘G', onClick: () => editor.groupSelection() })
  if (single?.type === 'group') {
    // a menu or an accordion keeps its group; a layout frame fixes its positions first
    const kept = keepsItsGroup(single.id)
    const why = t('A menu or an accordion keeps its group and auto layout')
    items.push({
      label: single.autoLayout ? t('Ungroup (keeps positions)') : t('Ungroup'),
      shortcut: '⇧⌘G',
      disabled: kept || locked,
      ...(kept ? { hint: why } : {}),
      onClick: () => editor.ungroupSelection(),
    })
    if (single.autoLayout)
      items.push({
        label: t('Remove auto layout'),
        disabled: kept || locked || preview.bp !== 'desktop',
        hint: kept ? why : t('Removes auto layout; every element stays where it is'),
        onClick: () => void removeAutoLayout(single.id),
      })
    else if (preview.offered && preview.bp === 'desktop' && !locked)
      items.push({
        label: t('Add auto layout'),
        shortcut: '⇧A',
        onClick: () => void toggleAutoLayout(single.id, true),
      })
  }
  items.push(
    {
      label: t('Bring to front'),
      shortcut: '⇧⌘]',
      onClick: () => editor.reorderElements(ids, 'front'),
    },
    {
      label: t('Bring forward'),
      shortcut: '⌘]',
      onClick: () => editor.reorderElements(ids, 'forward'),
    },
    {
      label: t('Send backward'),
      shortcut: '⌘[',
      onClick: () => editor.reorderElements(ids, 'backward'),
    },
    {
      label: t('Send to back'),
      shortcut: '⇧⌘[',
      onClick: () => editor.reorderElements(ids, 'back'),
    },
    'divider',
    { label: t('Save as image…'), onClick: () => void saveAsPicture(els, opts.save) },
  )
  if (single && !locked) items.push({ label: t('Link'), onClick: () => clickToolbar('link') })
  const openLinked = linkHost.openLinked
  if (single?.type === 'image' && !locked && !single.generated) {
    items.push({
      label: single.src ? t('Replace image') : t('Upload image'),
      onClick: () => void pickAndFillImage(single.id),
    })
    if (single.src)
      items.push(
        { label: t('Crop image'), onClick: () => editor.startCrop(single.id) },
        { label: t('Remove background'), onClick: () => (ui.dialog = 'remove-background') },
        { label: t('Edit image'), onClick: () => (ui.dialog = 'edit-picture') },
      )
    if (single.src && withLiving)
      items.push({
        label: t('Living Photo…'),
        onClick: () => openLivingPanel(single.id, withLiving),
      })
    // a linked tab (docs/spec/image-editor.md, Linked tab), its code loaded on use
    if (single.src && openLinked)
      items.push({
        label: t('Edit image in a new tab'),
        onClick: () =>
          void import('../../media/linked').then(({ openLinkedPicture }) =>
            openLinkedPicture(openLinked, single.id),
          ),
      })
    // any SVG picture in a linked SVG Vector editor tab (docs/spec/svg-editor.md, Artwork in
    // Design and Video)
    if (withSvg && single.src && openLinked && svgArtworkOf(single.src))
      items.push({
        label: t('Edit in the SVG Vector editor'),
        onClick: () =>
          void import('../../media/linked').then(({ openLinkedArtwork }) =>
            openLinkedArtwork(openLinked, single.id),
          ),
      })
  }
  // the page's background music with a score (stored or a library piece) in a linked Music
  // tab (docs/spec/image-editor.md, Linked tab); an uploaded file has no score
  if (
    single?.type === 'media' &&
    (single.music?.score || single.music?.piece) &&
    !locked &&
    openLinked
  )
    items.push({
      label: t('Edit in the Music editor'),
      onClick: () =>
        void import('../../media/linkedMusic').then(({ openLinkedMusic }) =>
          openLinkedMusic(openLinked, single.id),
        ),
    })
  // a 3D model: turn it, or open it in a linked tab (docs/spec/scene3d-embed.md)
  if (single?.type === 'model3d' && !locked) {
    items.push({
      label: t('Turn|3D model'),
      onClick: () => void import('../../model3d/ui.svelte').then((m) => m.startOrbit(single.id)),
    })
    if (with3d && openLinked)
      items.push({
        label: t('Edit in 3D editor'),
        // the off build drops the linked tab's code
        onClick: () => {
          if (FEATURE_3D)
            void import('../../model3d/linked').then(({ openLinkedModel3d }) =>
              openLinkedModel3d(openLinked, single.id),
            )
        },
      })
  }
  // any audio clip, background music or a voice clip: its sound in a linked Audio tab
  // (docs/spec/audio.md, Linked tabs)
  if (single?.type === 'media' && single.kind === 'audio' && !locked && openLinked)
    items.push({
      label: t('Edit in the Audio editor'),
      onClick: () =>
        void import('../../media/linkedAudio').then(({ openLinkedAudio }) =>
          openLinkedAudio(openLinked, single.id),
        ),
    })
  if (single?.type === 'shape')
    items.push({ label: t('Set as default shape'), onClick: () => setDefaultShape(single) })
  if (single && !locked)
    items.push({ label: t('Size and position…'), onClick: () => clickToolbar('position') })
  if (!locked && els.every((e) => e.type === 'shape' || e.type === 'image' || e.type === 'text'))
    items.push({ label: t('Format…'), onClick: () => clickToolbar('effects') })
  items.push('divider')
  if (!locked && els.every((e) => e.type === 'shape' || e.type === 'image'))
    items.push(
      { label: t('Flip horizontally'), onClick: () => flip(ids, 'flipH') },
      { label: t('Flip vertically'), onClick: () => flip(ids, 'flipV') },
    )
  if (!locked) {
    items.push({
      label: single ? t('Center on page') : t('Align centers'),
      onClick: () => {
        editor.alignSelection('centerH')
        editor.alignSelection('centerV')
      },
    })
  }
  items.push({ label: t('New comment'), onClick: newComment })
  items.push(
    'divider',
    { label: t('Copy style'), shortcut: '⌥⌘C', onClick: copyStyleAction },
    {
      label: t('Paste style'),
      shortcut: '⌥⌘V',
      disabled: !editor.copiedStyle || locked,
      onClick: pasteStyleAction,
    },
    // greyed without recorded design items ("As designed"): there is nothing to follow
    ...(editor.offersResetDesign
      ? [
          {
            label: t('Reset design'),
            disabled: !editor.canResetDesign,
            onClick: resetDesignAction,
          },
        ]
      : []),
    {
      label: t('Duplicate'),
      shortcut: '⌘D',
      onClick: () => editor.duplicateSelection(),
    },
    locked
      ? { label: t('Unlock'), onClick: () => editor.updateElements(ids, { locked: false }) }
      : { label: t('Lock'), onClick: () => editor.updateElements(ids, { locked: true }) },
    'divider',
    {
      label: t('Delete'),
      shortcut: IS_MAC ? '⌫' : 'Del',
      danger: true,
      disabled: fixed,
      onClick: () => deleteWithUndo(ids),
    },
  )
  return items
}

/** New Comment: the comments pane, its box focused */
export function newComment() {
  editor.activePanel = 'comments'
  ui.commentFocus = true
}

const sayPasteKeys = () =>
  toast(t('Press {key} to paste', { key: platformShortcuts('⌘V', locale.current) }))

/** The menu's Paste: the system clipboard through the canvas's own paste. In the slide rail, slides
 * copied last paste also where the browser refuses the clipboard (`slides`). */
export const pasteItem = (slides = false) => ({
  label: t('Paste'),
  shortcut: '⌘V',
  command: 'canvas.paste',
  onClick: () => {
    const from = pictureStart()
    const pasteOwn = () => editor.paste(undefined, from.page)
    const refused = () => {
      if (!slides || !copiedSlides() || !pasteOwn()) sayPasteKeys()
    }
    void pasteFromMenu(document.body, pasteOwn, refused, from)
  },
})

/** The slide background's menu, PowerPoint's: paste; ruler, gridlines and guides; the
 * slide's own commands; its background; a comment */
export function pageItems(): MenuItem[] {
  const deck = resolveKind(editor.doc) === 'deck'
  /** a video's pages are its scenes (docs/spec/video.md, 2) */
  const scene = isVideo(editor.doc)
  return [
    pasteItem(),
    { label: t('Select all'), shortcut: '⌘A', onClick: () => editor.selectAll() },
    'divider',
    {
      label: ui.ruler ? t('Hide ruler') : t('Show ruler'),
      onClick: () => (ui.ruler = !ui.ruler),
    },
    {
      label: ui.gridlines ? t('Hide gridlines') : t('Show gridlines'),
      onClick: () => (ui.gridlines = !ui.gridlines),
    },
    {
      label: ui.guides ? t('Hide guides') : t('Show guides'),
      onClick: () => {
        ui.guides = !ui.guides
        if (ui.guides) editor.showGuides()
      },
    },
    ...(editor.page.fold
      ? [
          {
            label: ui.foldGuides ? t('Hide fold guides') : t('Show fold guides'),
            onClick: () => (ui.foldGuides = !ui.foldGuides),
          },
          { label: t('Folded preview…'), onClick: () => (ui.dialog = 'fold-preview') },
        ]
      : []),
    // View › Snapping: on by default, remembered per user (design-editing.md, Snapping)
    {
      label: t('Snapping'),
      hint: ui.snapping ? t('On') : t('Off'),
      onClick: () => ui.toggleSnapping(),
    },
    ...(ui.guides
      ? [
          { label: t('Add vertical guide'), onClick: () => editor.addGuide('v') },
          { label: t('Add horizontal guide'), onClick: () => editor.addGuide('h') },
        ]
      : []),
    'divider',
    {
      label: deck ? t('New slide') : scene ? t('Add scene') : t('Add page'),
      // a slide takes the next layout; a scene keeps a video within 30 minutes
      onClick: () => newPageAfter(),
    },
    ...(deck
      ? [
          {
            label: t('Layout…'),
            onClick: () => {
              // the page toolbar shows with nothing selected
              editor.clearSelection()
              clickToolbar('layout')
            },
          },
        ]
      : []),
    ...(editor.page.layout
      ? [{ label: t('Reset slide'), onClick: () => void editor.resetSlide() }]
      : []),
    {
      label: deck ? t('Duplicate slide') : scene ? t('Duplicate scene') : t('Duplicate page'),
      onClick: () => editor.duplicatePage(editor.pageIndex),
    },
    {
      label: deck ? t('Delete slide') : scene ? t('Delete scene') : t('Delete page'),
      danger: true,
      disabled: editor.doc.pages.length <= 1,
      onClick: () => deletePageWithUndo(editor.pageIndex),
    },
    'divider',
    {
      label: t('Format background…'),
      onClick: () => {
        editor.clearSelection()
        setTimeout(clickFormatBackground)
      },
    },
    'divider',
    { label: t('New comment'), onClick: newComment },
    'divider',
    ...(canResize(resolveKind(editor.doc))
      ? [
          {
            label: scene ? t('Resize video') : t('Resize design'),
            onClick: () => (ui.dialog = 'resize'),
          },
        ]
      : []),
    // a video plays full screen (docs/spec/video.md, 2)
    {
      label: scene ? t('Play full screen') : t('Present'),
      shortcut: '⌥⌘P',
      onClick: () => (ui.presenting = true),
    },
  ]
}

/** open one of the toolbar's own popovers (Change Shape, Link, Position, Effects); Link is
 * also Ctrl/⌘+K in a text box */
export function clickToolbar(name: 'change-shape' | 'link' | 'position' | 'effects' | 'layout') {
  // after the menu has closed, so its outside click does not close the popover again
  setTimeout(() => {
    const node = document.querySelector<HTMLElement>(
      name === 'layout' ? '[data-change-layout]' : `[data-toolbar-${name}]`,
    )
    ;(node?.matches('button') ? node : node?.querySelector<HTMLElement>('button'))?.click()
  })
}

/** Set as Default Shape: shapes inserted from now on take this one's look */
function setDefaultShape(el: ShapeElement) {
  const look: ShapeDefaults = { fill: el.fill, strokeWidth: el.strokeWidth }
  if (el.stroke) look.stroke = el.stroke
  if (el.strokeStyle) look.strokeStyle = el.strokeStyle
  if (el.shadow) look.shadow = el.shadow
  editor.mapDocument((d) => {
    d.defaultShape = structuredClone(look)
  })
  toast(t('New shapes will look like this one'))
}

function flip(ids: string[], axis: 'flipH' | 'flipV') {
  editor.updateElements(ids, (el) => {
    if (el.type === 'shape' || el.type === 'image') el[axis] = !el[axis]
  })
}

/** Save as Picture: the selection alone, cropped to its bounds, as a PNG */
async function saveAsPicture(
  els: CanvasElement[],
  save?: (blob: Blob, filename: string) => Promise<boolean>,
) {
  const box = unionRects(els.map(elementAabb))
  const page: Page = {
    id: 'picture',
    background: 'transparent',
    elements: els.map((el) => ({
      ...(JSON.parse(JSON.stringify(el)) as CanvasElement),
      x: el.x - box.x,
      y: el.y - box.y,
    })),
  }
  const { rasterizePage } = await import('../../export/rasterize')
  const blob = await rasterizePage(page, Math.ceil(box.width), Math.ceil(box.height), {
    scale: 2,
    number: editor.pageIndex + 1,
  })
  const name = `${safeFileName(els.length === 1 ? (els[0]!.name ?? t('Image')) : t('Image'))}.png`
  await save?.(blob, name)
}

/**
 * Right-click inside the text being edited: PowerPoint's text menu. The menu keeps the
 * text's focus and selection (its items never take focus).
 */
export function openTextMenu(x: number, y: number, id: string) {
  const el = findElement(editor.page, id) ?? editor.cellTextOf(id)
  if (el?.type !== 'text') return
  const list = (style: 'bullet' | 'number') =>
    editor.updateElements([id], (e) => {
      if (e.type === 'text') e.listStyle = e.listStyle === style ? 'none' : style
    })
  showContextMenu(x, y, [
    { label: t('Cut'), shortcut: '⌘X', onClick: () => document.execCommand('cut') },
    { label: t('Copy'), shortcut: '⌘C', onClick: () => document.execCommand('copy') },
    {
      label: t('Paste'),
      shortcut: '⌘V',
      command: 'canvas.pasteText',
      onClick: () =>
        void navigator.clipboard
          ?.readText()
          .then((text) => document.execCommand('insertText', false, text))
          .catch(sayPasteKeys),
    },
    'divider',
    { label: t('Bold'), shortcut: '⌘B', onClick: () => toggleText([id], el, 'bold') },
    { label: t('Italic'), shortcut: '⌘I', onClick: () => toggleText([id], el, 'italic') },
    {
      label: t('Underline'),
      shortcut: '⌘U',
      onClick: () => toggleText([id], el, 'underline'),
    },
    'divider',
    { label: t('Bulleted list'), onClick: () => list('bullet') },
    { label: t('Numbered list'), onClick: () => list('number') },
    { label: t('Link'), shortcut: '⌘K', onClick: () => clickToolbar('link') },
    'divider',
    {
      label: t('Select all'),
      shortcut: '⌘A',
      onClick: () => document.execCommand('selectAll'),
    },
  ])
}
