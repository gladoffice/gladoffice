// SPDX-License-Identifier: Apache-2.0
// The side panels' commands, for command search to list while their panel is closed
// (docs/spec/command-search.md, Artboard side panels): each control's command id (its
// `data-command`), its name (a translation key), its panel, and when it is drawn. Nothing is
// mounted to read them; the open panel is read as drawn. `commands.test.ts` checks that every
// `data-command` in the panels' markup is here or is a library item, so the list cannot drift.
import { aiMakes } from '@gladoffice/platform/ai-makes'
import {
  CATEGORY_TRIGGERS,
  triggerLabel,
  type MotionCategory,
} from '../../animation/motion-category'
import { CHART_TYPES } from '../../chart/data'
import { CHART_TYPE_UI } from '../../chart/types-ui'
import { SHAPES } from '../../data/shapes'
import { resolveKind } from '../../export/html/kind'
import { t } from '../../i18n'
import { offersModel3d } from '../../model3d/host'
import { DIAGRAM_LAYOUT_NAMES, DIAGRAM_LAYOUTS } from '@gladoffice/diagram-core'
import { editor } from '../../store/editorStore.svelte'
import type { PanelId } from '../../store/panel-id'
import { WORDART } from '../../text/wordArt'
import { DESIGN_ITEMS, SCHEME_ROLES, type ElementAnimation } from '../../types'
import { HIGHLIGHTER_WIDTHS, PEN_COLORS, PEN_WIDTHS, penWidthName } from '../../utils/ink'
import { isVideo } from '../../video/model'
import { POLICIES } from './animate/policies'
import { ITEM_LABELS, ROLE_LABELS } from './design-labels'

/** what the panels know from the editor's host: the document's motion category (its template's) */
export interface PanelContext {
  motion: MotionCategory
}

interface PanelCommand {
  /** the control's `data-command` */
  id: string
  /**
   * its name, a translation key (a video's may differ: scenes for pages), or the name itself
   * where it is made of two (a pen width: "Thickness 4 px")
   */
  label: string | ((context: PanelContext) => string)
  panel: PanelId
  /** drawn only when this holds (the document's kind, nothing selected) */
  when?: (context: PanelContext) => boolean
  /**
   * drawn only in some states the list does not follow (a catalogue loaded, a choice made):
   * showing it opens the panel, and it may then be "not available here right now"
   */
  stateful?: true
}

const kind = () => resolveKind(editor.doc)
const deck = () => kind() === 'deck'
const web = () => kind() === 'site' || kind() === 'app'
const notVideo = () => !isVideo(editor.doc)
/** a video names its pages scenes */
const page = (pages: string, scenes: string) => (isVideo(editor.doc) ? scenes : pages)
/** the Animate panel shows the page's animation with nothing selected */
const nothingSelected = () => !editor.selection.length

/** labels of a panel's own lists of controls, as its markup draws them */
const FORM_LABELS = [
  ['text', 'Text input'],
  ['email', 'Email'],
  ['number', 'Number input'],
  ['textarea', 'Textarea'],
  ['checkbox', 'Checkbox'],
  ['radio', 'Radio'],
  ['select', 'Select'],
  ['button', 'Button'],
] as const
const TEXT_PRESETS = [
  ['heading', 'Add a heading'],
  ['subheading', 'Add a subheading'],
  ['body', 'Add a little body text'],
] as const
/** the starts the Animate panel offers a selection's effect (more than one: a choice) */
const offersTrigger = (trigger: ElementAnimation['trigger'], { motion }: PanelContext) =>
  !nothingSelected() &&
  CATEGORY_TRIGGERS[motion].length > 1 &&
  CATEGORY_TRIGGERS[motion].includes(trigger)

export const PANEL_COMMANDS: readonly PanelCommand[] = [
  // Design
  {
    id: 'panel.design.Back to the template’s design',
    label: 'Back to the template’s design',
    panel: 'design',
  },
  {
    id: 'panel.design.Import DESIGN.md…',
    label: 'Import DESIGN.md…',
    panel: 'design',
    stateful: true,
  },
  {
    id: 'panel.design.Use a logo…',
    label: 'Use a logo…',
    panel: 'design',
    stateful: true,
  },
  {
    id: 'panel.design.Make shades from the selection',
    label: 'Make shades from the selection',
    panel: 'design',
  },
  { id: 'panel.design.Change layout', label: 'Change layout', panel: 'design' },
  ...DESIGN_ITEMS.map((item) => ({
    id: `panel.design.item.${item}`,
    label: ITEM_LABELS[item],
    panel: 'design' as const,
  })),
  // an open item's
  { id: 'panel.design.Show more', label: 'Show more', panel: 'design', stateful: true },
  // Light and dark, where the document's colours are worked out
  ...(['light', 'dark'] as const).map((set) => ({
    id: `panel.design.scheme.${set}`,
    label: set === 'light' ? 'Light|color scheme' : 'Dark|color scheme',
    panel: 'design' as const,
    stateful: true as const,
  })),
  ...SCHEME_ROLES.map((role) => ({
    id: `panel.design.colour.${role}`,
    label: ROLE_LABELS[role],
    panel: 'design' as const,
    stateful: true as const,
  })),
  {
    id: 'panel.design.Use these colors',
    label: 'Use these colors',
    panel: 'design',
    stateful: true,
  },
  // Elements
  { id: 'panel.elements.Image library', label: 'Image library', panel: 'elements', stateful: true },
  {
    // the command ids keep their former words (libraries.md, 1, Names and addresses)
    id: 'panel.elements.SVG vector asset library',
    label: 'SVG asset library',
    panel: 'elements',
    stateful: true,
  },
  ...FORM_LABELS.map(([control, label]) => ({
    id: `panel.elements.form.${control}`,
    label,
    panel: 'elements' as const,
    when: web,
  })),
  {
    id: 'panel.elements.Calculated result',
    label: 'Calculated result',
    panel: 'elements',
    when: () => web() || deck(),
  },
  { id: 'panel.elements.Number input', label: 'Number input', panel: 'elements', when: deck },
  { id: 'panel.elements.media.video', label: 'Insert video', panel: 'elements' },
  { id: 'panel.elements.media.audio', label: 'Insert audio', panel: 'elements', when: notVideo },
  {
    id: 'panel.elements.Generate a picture',
    label: 'Generate a picture',
    panel: 'elements',
    when: () => aiMakes() !== 'none',
  },
  { id: 'panel.elements.Embed', label: 'Embed', panel: 'elements' },
  {
    id: 'panel.elements.Add background music',
    label: 'Add background music',
    panel: 'elements',
    when: notVideo,
  },
  {
    id: 'panel.elements.Sound effects library',
    label: 'Sound library',
    panel: 'elements',
    stateful: true,
  },
  {
    id: 'panel.elements.Screen recording',
    label: 'Screen recording',
    panel: 'elements',
    stateful: true,
  },
  { id: 'panel.elements.Insert light field', label: 'Insert light field', panel: 'elements' },
  { id: 'panel.elements.Insert map', label: 'Insert map', panel: 'elements' },
  { id: 'panel.elements.Insert code', label: 'Insert code', panel: 'elements' },
  {
    id: 'panel.elements.Insert 3D model',
    label: 'Insert 3D model',
    panel: 'elements',
    when: () => offersModel3d(editor.doc),
  },
  {
    // the host's model library
    id: 'panel.elements.From the model library',
    label: 'From the model library',
    panel: 'elements',
    when: () => offersModel3d(editor.doc),
    stateful: true,
  },
  ...DIAGRAM_LAYOUTS.map((layout) => ({
    id: `panel.elements.smartart.${layout}`,
    label: DIAGRAM_LAYOUT_NAMES[layout],
    panel: 'elements' as const,
  })),
  { id: 'panel.elements.Equation', label: 'Equation', panel: 'elements' },
  { id: 'panel.elements.Slide Zoom', label: 'Slide Zoom', panel: 'elements', when: deck },
  { id: 'panel.elements.Section Zoom', label: 'Section Zoom', panel: 'elements', when: deck },
  { id: 'panel.elements.Summary Zoom', label: 'Summary Zoom', panel: 'elements', when: deck },
  ...CHART_TYPES.map((type) => ({
    id: `panel.elements.chart.${type}`,
    label: CHART_TYPE_UI[type].name,
    panel: 'elements' as const,
  })),
  { id: 'panel.elements.Insert table', label: 'Insert table', panel: 'elements' },
  {
    id: 'panel.elements.More rows and columns…',
    label: 'More rows and columns…',
    panel: 'elements',
  },
  { id: 'panel.icons.Search icons', label: 'Search 1,600+ icons (English)', panel: 'elements' },
  { id: 'panel.icons.Icon set', label: 'Icon set', panel: 'elements' },
  { id: 'panel.icons.Icon weight', label: 'Icon weight', panel: 'elements', stateful: true },
  {
    id: 'panel.icons.Show more icons',
    label: 'Show more icons',
    panel: 'elements',
    stateful: true,
  },
  { id: 'panel.icons.Add a QR code', label: 'Add a QR code', panel: 'elements' },
  ...SHAPES.filter((shape) => !shape.hidden).map((shape) => ({
    id: `panel.elements.shape.${shape.id}`,
    label: shape.name,
    panel: 'elements' as const,
  })),
  // Text
  ...TEXT_PRESETS.map(([id, label]) => ({
    id: `panel.text.preset.${id}`,
    label,
    panel: 'text' as const,
  })),
  { id: 'panel.text.Slide number', label: 'Slide number', panel: 'text', when: notVideo },
  { id: 'panel.text.header-footer', label: 'Header & Footer…', panel: 'text', when: notVideo },
  ...WORDART.map((_, i) => ({
    id: `panel.text.wordart.${i}`,
    label: () => `${t('WordArt')} ${i + 1}`,
    panel: 'text' as const,
  })),
  // Uploads
  { id: 'panel.uploads.Upload', label: 'Upload images, video or audio', panel: 'uploads' },
  {
    id: 'panel.uploads.photos',
    label: () => page('Photos to pages…', 'Photos and music to video…'),
    panel: 'uploads',
    when: () => !web(),
  },
  {
    id: 'panel.uploads.Import HyperFrames composition',
    label: 'Import HyperFrames composition',
    panel: 'uploads',
    when: () => isVideo(editor.doc),
  },
  // Draw
  { id: 'panel.draw.pen.0', label: 'Pen', panel: 'draw' },
  { id: 'panel.draw.pen.3', label: 'Highlighter', panel: 'draw' },
  { id: 'panel.draw.Eraser', label: 'Eraser', panel: 'draw' },
  // the widths of the pen taken up
  ...[...PEN_WIDTHS, ...HIGHLIGHTER_WIDTHS].map((width) => ({
    id: `panel.draw.width.${width}`,
    label: () => penWidthName(width),
    panel: 'draw' as const,
    stateful: true as const,
  })),
  // the colours of the pen taken up
  ...PEN_COLORS.map(({ name }) => ({
    id: `panel.draw.color.${name}`,
    label: name,
    panel: 'draw' as const,
    stateful: true as const,
  })),
  {
    id: 'panel.draw.Erase all ink on the slide',
    label: 'Erase all ink on the slide',
    panel: 'draw',
  },
  // Animate: with nothing selected, the page's (a selection's effects show while it is selected)
  {
    id: 'panel.animate.Auto-animate this page',
    label: () => page('Auto-animate this page', 'Auto-animate this scene'),
    panel: 'animate',
    when: nothingSelected,
  },
  {
    id: 'panel.animate.Auto-animate all pages',
    label: () => page('Auto-animate all pages', 'Auto-animate all scenes'),
    panel: 'animate',
    when: nothingSelected,
  },
  {
    id: 'panel.animate.Preview page',
    label: () => page('Preview page', 'Preview scene'),
    panel: 'animate',
    stateful: true,
  },
  { id: 'panel.animate.transition.none', label: 'None', panel: 'animate', stateful: true },
  { id: 'panel.animate.transition.Duration', label: 'Duration', panel: 'animate', stateful: true },
  { id: 'panel.animate.transition.Sound', label: 'Sound', panel: 'animate', stateful: true },
  {
    id: 'panel.animate.Advance after (seconds)',
    label: 'Advance after',
    panel: 'animate',
    when: () => nothingSelected() && notVideo(),
  },
  {
    id: 'panel.animate.Apply to all pages',
    label: () => page('Apply to all pages', 'Apply to all scenes'),
    panel: 'animate',
    when: nothingSelected,
  },
  {
    id: 'panel.animate.Rehearse timings',
    label: 'Rehearse timings',
    panel: 'animate',
    when: nothingSelected,
  },
  { id: 'panel.animate.camera.none', label: 'None', panel: 'animate', stateful: true },
  {
    id: 'panel.animate.transition.Search',
    label: 'Search transitions',
    panel: 'animate',
    when: nothingSelected,
    stateful: true,
  },
  // Animation for viewers, where the document animates at all
  ...POLICIES.map(({ value, label }) => ({
    id: `panel.animate.policy.${value}`,
    label,
    panel: 'animate' as const,
    when: nothingSelected,
    stateful: true as const,
  })),
  // with something selected, its effects
  { id: 'panel.animate.Add animation', label: 'Add animation', panel: 'animate', stateful: true },
  { id: 'panel.animate.Change effect', label: 'Change effect', panel: 'animate', stateful: true },
  { id: 'panel.animate.effect.Search', label: 'Search effects', panel: 'animate', stateful: true },
  // the starts the effect offers, and a text's sequence; an effect's own parameters
  // (`panel.animate.effect.param.<key>`, motion/MotionParams.svelte) differ by effect and are
  // read only as drawn
  ...(['auto', 'click', 'loop', 'hover', 'scroll'] as const).map((trigger) => ({
    id: `panel.animate.trigger.${trigger}`,
    label: ({ motion }: PanelContext) => triggerLabel(trigger, motion),
    panel: 'animate' as const,
    when: (context: PanelContext) => offersTrigger(trigger, context),
    stateful: true as const,
  })),
  {
    id: 'panel.animate.sequence.one',
    label: 'As one object',
    panel: 'animate',
    stateful: true,
  },
  {
    id: 'panel.animate.sequence.paragraph',
    label: 'By paragraph',
    panel: 'animate',
    stateful: true,
  },
  { id: 'panel.animate.effect.Duration', label: 'Duration', panel: 'animate', stateful: true },
  { id: 'panel.animate.effect.Delay', label: 'Delay', panel: 'animate', stateful: true },
  { id: 'panel.animate.effect.Sound', label: 'Sound', panel: 'animate', stateful: true },
  { id: 'panel.animate.Preview', label: 'Preview', panel: 'animate', stateful: true },
  // Comments
  { id: 'panel.comments.New comment', label: 'New comment', panel: 'comments' },
  { id: 'panel.comments.Your name', label: 'Your name', panel: 'comments', stateful: true },
  { id: 'panel.comments.Post', label: 'Post', panel: 'comments' },
  // a comment's own button: the first one's
  {
    id: 'panel.comments.Delete comment',
    label: 'Delete comment',
    panel: 'comments',
    stateful: true,
  },
]
