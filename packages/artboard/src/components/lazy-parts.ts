// SPDX-License-Identifier: Apache-2.0
import { FEATURE_LIVING } from '@gladoffice/platform/features'
import { lazyPart } from '@gladoffice/ui/svelte/lazy-part'

declare const __GLADOFFICE_FEATURE_LIVING__: string | undefined

/**
 * The parts of the artboard editor that its opening does not show, each loaded when it is
 * first shown (docs/spec/editors/design.md, First open; `LazyPart.svelte`). The idle
 * preload fetches them for an open tab (`onUseAfterOpen` of `kindBuild` in
 * apps/web/src/shell-registry.ts), so a first use finds them in the cache.
 */
export const lazyParts = {
  choice: lazyPart(() => import('./dialogs/ChoiceDialog.svelte')),
  export: lazyPart(() => import('./dialogs/ExportDialog.svelte')),
  print: lazyPart(() => import('./print/PrintDialog.svelte')),
  headerFooter: lazyPart(() => import('./dialogs/HeaderFooterDialog.svelte')),
  customShows: lazyPart(() => import('./dialogs/CustomShowsDialog.svelte')),
  recordTalk: lazyPart(() => import('./dialogs/RecordTalkDialog.svelte')),
  recordScreen: lazyPart(() => import('./dialogs/RecordScreenDialog.svelte')),
  zoom: lazyPart(() => import('./dialogs/ZoomDialog.svelte')),
  equation: lazyPart(() => import('./dialogs/EquationDialog.svelte')),
  removeBackground: lazyPart(() => import('./dialogs/RemoveBackgroundDialog.svelte')),
  // it brings the music library and its synthesizer Worker
  backgroundMusic: lazyPart(() => import('./dialogs/BackgroundMusicDialog.svelte')),
  documentProperties: lazyPart(() => import('./dialogs/DocumentPropertiesDialog.svelte')),
  siteSettings: lazyPart(() => import('./dialogs/SiteSettingsDialog.svelte')),
  publishSite: lazyPart(() => import('./dialogs/PublishSiteDialog.svelte')),
  recording: lazyPart(() => import('./dialogs/RecordingBar.svelte')),
  resize: lazyPart(() => import('./dialogs/ResizeDialog.svelte')),
  foldPreview: lazyPart(() => import('./dialogs/FoldPreview.svelte')),
  translate: lazyPart(() => import('./dialogs/TranslateDialog.svelte')),
  bulk: lazyPart(() => import('./dialogs/BulkCreateDialog.svelte')),
  shortcuts: lazyPart(() => import('./dialogs/ShortcutsDialog.svelte')),
  present: lazyPart(() => import('./dialogs/PresentMode.svelte')),
  webPresent: lazyPart(() => import('./dialogs/WebPresent.svelte')),
  presenter: lazyPart(() => import('./dialogs/PresenterView.svelte')),
  // the desktop app only (docs/spec/phone-remote.md)
  phoneRemote: lazyPart(() => import('./show/PhoneRemote.svelte')),
  presentPhone: lazyPart(() => import('./show/PresentPhonePanel.svelte')),
  sorter: lazyPart(() => import('./canvas/SlideSorter.svelte')),
  outline: lazyPart(() => import('./canvas/OutlineView.svelte')),
  chartData: lazyPart(() => import('./toolbar/ChartDataDialog.svelte')),
  // a selected chart's controls in the context toolbar, and the Present button's menu
  chartControls: lazyPart(() => import('./toolbar/ChartControls.svelte')),
  lineControls: lazyPart(() => import('./toolbar/LineControls.svelte')),
  // a selected SmartArt diagram's node panel (docs/spec/smartart.md, Node panel)
  smartArtControls: lazyPart(() => import('./toolbar/SmartArtControls.svelte')),
  // the infographics a selected table can become (design-objects.md, A table as an infographic),
  // and the Layout menu's suggestions (design-editing.md, Suggested layouts)
  infographics: lazyPart(() => import('./pickers/TableInfographics.svelte')),
  suggestedLayouts: lazyPart(() => import('./pickers/SuggestedLayouts.svelte')),
  // a selected map's panel and the map code and data it loads (docs/spec/map-element.md, 4)
  mapControls: lazyPart(() => import('../map/MapControls.svelte')),
  showMenu: lazyPart(() => import('./toolbar/ShowMenu.svelte')),
  // the notes of a timeline's segments, in the speaker notes
  segmentNotes: lazyPart(() => import('./panels/SegmentNotes.svelte')),
  // a folded page's fold lines, safe boxes and panel names (docs/spec/leaflets.md, Editor)
  fold: lazyPart(() => import('./canvas/FoldLayer.svelte')),
  // over the canvas while the AI's edits run (docs/spec/agent-editors.md, The veil)
  agentVeil: lazyPart(() => import('./canvas/AgentVeil.svelte')),
  // the bars of a mode: Slide Master view, Find, the pen, Annotate
  masterView: lazyPart(() => import('./canvas/MasterViewBar.svelte')),
  find: lazyPart(() => import('./find/FindBar.svelte')),
  pen: lazyPart(() => import('./canvas/PenChip.svelte')),
  annotate: lazyPart(() => import('../annotate/AnnotateBar.svelte')),
  // the trust prompt of a document with code (docs/spec/code-layer.md, 4)
  codeTrust: lazyPart(() => import('../code/CodeTrustBar.svelte')),
  // the colour picker in its popover (ColorPickerPopover)
  colorPicker: lazyPart(() => import('./pickers/ColorPicker.svelte')),
  // the template library over the editor (docs/spec/editors/design.md, Template library in
  // the editor), and the side panels
  templateLibrary: lazyPart(() => import('./library/TemplateLibrary.svelte')),
  animate: lazyPart(() => import('./panels/AnimatePanel.svelte')),
  design: lazyPart(() => import('./panels/DesignPanel.svelte')),
  elements: lazyPart(() => import('./panels/ElementsPanel.svelte')),
  text: lazyPart(() => import('./panels/TextPanel.svelte')),
  uploads: lazyPart(() => import('./panels/UploadsPanel.svelte')),
  draw: lazyPart(() => import('./panels/DrawPanel.svelte')),
  layers: lazyPart(() => import('./panels/LayersPanel.svelte')),
  comments: lazyPart(() => import('./panels/CommentsPanel.svelte')),
  check: lazyPart(() => import('./panels/CheckPanel.svelte')),
  accessibility: lazyPart(() => import('./panels/AccessibilityPanel.svelte')),
  // a website's standard pages (docs/spec/editors/website-app.md): the pages bar's block, the
  // Auto-generated mark, the add menu and Post details; no other kind loads them
  standardPages: lazyPart(() => import('./panels/StandardPagesBlock.svelte')),
  generatedBadge: lazyPart(() => import('./panels/GeneratedBadge.svelte')),
  siteAddMenu: lazyPart(() => import('./panels/SiteAddMenu.svelte')),
  postDetails: lazyPart(() => import('./dialogs/PostDetailsDialog.svelte')),
  // Living Photo's panel and its marks on the canvas (docs/spec/living-photo.md, 4.2): in no
  // bundle with the switch off. The build's own constant comes first and is written out here,
  // since only a test folded in this module drops the import() before Vite loads the panel and
  // emits its Detect worker (an imported FEATURE_LIVING folds too late for workers).
  living:
    (typeof __GLADOFFICE_FEATURE_LIVING__ === 'undefined' ||
      __GLADOFFICE_FEATURE_LIVING__ !== 'off') &&
    FEATURE_LIVING
      ? lazyPart(() => import('./panels/living/LivingPanel.svelte'))
      : null,
  livingOverlay:
    (typeof __GLADOFFICE_FEATURE_LIVING__ === 'undefined' ||
      __GLADOFFICE_FEATURE_LIVING__ !== 'off') &&
    FEATURE_LIVING
      ? lazyPart(() => import('./panels/living/LivingOverlay.svelte'))
      : null,
}

/** Load every part: for a test that drives the whole editor, as the idle preload does. */
export function loadLazyParts(): Promise<unknown> {
  return Promise.all(Object.values(lazyParts).map((part) => part?.load()))
}
