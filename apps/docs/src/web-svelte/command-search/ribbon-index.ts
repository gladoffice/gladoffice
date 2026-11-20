// SPDX-License-Identifier: Apache-2.0
// The Docs ribbon for command search (docs/spec/command-search.md): every tab's groups and the
// controls in them, by the command id their element carries, with the names the ribbon gives
// them (its own dictionary keys). The ribbon is drawn by its Svelte tabs, not from a model, so
// this list stands beside them; tests/command-search.test.ts holds the two together both ways
// (every listed control is found where it is listed, and every control the tabs draw with a
// command id is listed). Loaded with the search, never in a first open.
//
// An id is a control's `data-command`; `<command>=<value>` is the row of a menu that shares its
// command with its siblings (`data-command` and `data-value`, as the coverage map names them).
import type { Lang } from '@gladoffice/i18n'
import type { StringKey, TFunc } from '@gladoffice/docs-core/i18n/locale'
import { isRtlUiLang } from '@gladoffice/docs-core/editor/direction'
import { MARGIN_PRESETS } from '../../renderer/layout-ribbon-model'
import { TABLE_LOOK_OPTIONS, TABLE_SELECT_ITEMS } from '../../renderer/table-ribbon-model'
import { TABLE_AUTO_FIT_OPTIONS } from '../../renderer/table-dialog-values'
import { SHAPE_ORDER_ITEMS } from '../../renderer/shape-tab-actions'

/** The ribbon's tabs, as `Ribbon.svelte` names them (`data-ribbon-tab`). */
export type DocsTab =
  | 'home'
  | 'insert'
  | 'draw'
  | 'design'
  | 'layout'
  | 'references'
  | 'review'
  | 'view'
  | 'tableDesign'
  | 'tableLayout'
  | 'pictureFormat'
  | 'shapeFormat'
  | 'headerFooter'

export const TAB_LABELS: Record<DocsTab, StringKey> = {
  home: 'ribbonTabHome',
  insert: 'ribbonTabInsert',
  draw: 'ribbonTabDraw',
  design: 'ribbonTabDesign',
  layout: 'ribbonTabLayout',
  references: 'ribbonTabReferences',
  review: 'ribbonTabReview',
  view: 'ribbonTabView',
  tableDesign: 'ribbonTabTableDesign',
  tableLayout: 'ribbonTabTableLayout',
  pictureFormat: 'ribbonTabPictureFormat',
  shapeFormat: 'ribbonTabShapeFormat',
  headerFooter: 'ribbonTabHeaderFooter',
}

/** What decides whether a control is drawn at all. */
export interface IndexEnv {
  lang: Lang
  /** an AI provider is configured */
  ai: boolean
}

export type IndexLabel = StringKey | ((t: TFunc) => string)

export interface IndexEntry {
  id: string
  label: IndexLabel
  /** the menu that holds this row: its trigger's id and name */
  menu?: { id: string; label: IndexLabel }
  /** the Keyboard shortcuts list's row with this command's key (renderer/shortcuts.ts) */
  key?: string
  when?: (env: IndexEnv) => boolean
}

export interface IndexGroup {
  label: IndexLabel
  entries: readonly IndexEntry[]
  when?: (env: IndexEnv) => boolean
}

/** the name before a tip's explanation ("Format Painter: click to …") */
const head =
  (key: StringKey): IndexLabel =>
  (t) =>
    t(key)
      .split(/\s*[:：]\s+|\s+—\s+/u)[0]!
      .trim()

const c = (id: string, label: IndexLabel, more: Omit<IndexEntry, 'id' | 'label'> = {}) => ({
  id,
  label,
  ...more,
})
/** the rows of the menu `id` (named `label`) */
const menu = (
  id: string,
  label: IndexLabel,
  rows: readonly (readonly [id: string, label: IndexLabel])[],
  when?: (env: IndexEnv) => boolean,
): IndexEntry[] =>
  rows.map(([row, name]) => ({
    id: row,
    label: name,
    menu: { id, label },
    ...(when ? { when } : {}),
  }))

const ai = (env: IndexEnv) => env.ai

const HOME: IndexGroup[] = [
  {
    label: 'ribbonAiPanel',
    when: ai,
    entries: [
      c('home.ai-open', 'ribbonAiPanel'),
      c('home.ai-summarize', 'aiSummarizeBtn'),
      c('home.ai-polish', 'aiPolishBtn'),
      c('home.ai-tidy', 'aiTidyBtn'),
    ],
  },
  {
    label: 'ribbonGroupClipboard',
    entries: [
      c('home.paste', 'appPaste', { key: 'paste' }),
      ...menu('home.paste-menu', 'appPaste', [
        ['home.paste-source', 'appPasteKeepSource'],
        ['home.paste-merge', 'appPasteMergeFormat'],
        ['home.paste-text', 'appPasteTextOnly'],
        ['home.paste-special', 'ribbonPasteSpecial'],
        ['home.set-default-paste', 'ribbonSetDefaultPaste'],
      ]),
      c('home.cut', 'appCut', { key: 'cut' }),
      c('home.copy', 'appCopy', { key: 'copy' }),
      c('home.format-painter', head('ribbonPainterTip'), { key: 'copy-format' }),
    ],
  },
  {
    label: 'ribbonFontFamilyTip',
    entries: [
      c('home.fontFamily', 'ribbonFontFamilyTip'),
      c('home.fontSize', 'ribbonFontSizeTip'),
      c('home.grow-font', 'ribbonGrowFont', { key: 'grow-font' }),
      c('home.shrink-font', 'ribbonShrinkFont', { key: 'shrink-font' }),
      c('home.change-case', 'ribbonChangeCase', { key: 'change-case' }),
      ...menu('home.change-case', 'ribbonChangeCase', [
        ['home.case=sentence', 'ribbonCaseSentence'],
        ['home.case=lower', 'ribbonCaseLower'],
        ['home.case=upper', 'ribbonCaseUpper'],
        ['home.case=title', 'ribbonCaseTitle'],
        ['home.case=toggle', 'ribbonCaseToggle'],
      ]),
      ...menu(
        'home.change-case',
        'ribbonChangeCase',
        [
          ['home.case=halfWidth', 'ribbonCaseHalfWidth'],
          ['home.case=fullWidth', 'ribbonCaseFullWidth'],
        ],
        (env) => ['zh', 'zh-TW', 'ja'].includes(env.lang),
      ),
      c('home.clear-formatting', 'ribbonClearFormatting', { key: 'clear-formatting' }),
      c('home.bold', 'appFontBold', { key: 'bold' }),
      c('home.italic', 'appFontItalic', { key: 'italic' }),
      c('home.underline', 'appUnderline', { key: 'underline' }),
      c('home.strike', 'ribbonStrikethrough'),
      c('home.subscript', 'ribbonSubscript', { key: 'subscript' }),
      c('home.superscript', 'ribbonSuperscript', { key: 'superscript' }),
      c('home.text-highlight-color', 'ribbonTextHighlightColor'),
      c('home.highlight', 'ribbonHighlightColors'),
      c('home.font-color', 'ribbonFontColor'),
    ],
  },
  {
    label: 'ribbonGroupParagraph',
    entries: [
      c('home.bullets', 'ribbonBullets'),
      c('home.bullets-menu', 'ribbonBulletLibTitle'),
      ...menu('home.bullets-menu', 'ribbonBulletLibTitle', [
        ['home.define-list=bullet', 'ribbonDefineNewBullet'],
      ]),
      c('home.numbering', 'ribbonNumbering'),
      c('home.numbering-menu', 'ribbonNumberLibTitle'),
      ...menu('home.numbering-menu', 'ribbonNumberLibTitle', [
        ['home.define-list=number', 'ribbonDefineNewNumber'],
        ['home.set-numbering-value', 'ribbonSetNumberingValue'],
      ]),
      c('home.multilevel', head('ribbonMultilevelTip')),
      ...menu('home.multilevel', head('ribbonMultilevelTip'), [
        ['home.define-list=multi', 'ribbonDefineNewList'],
      ]),
      c('home.indent-decrease', 'ribbonDecreaseIndent', { key: 'outdent' }),
      c('home.indent-increase', 'ribbonIncreaseIndent', { key: 'indent' }),
      c('home.show-marks', 'ribbonShowMarks', { key: 'formatting-marks' }),
      c('home.align-left', 'appScAlignLeft', { key: 'align-left' }),
      c('home.align-center', 'appScAlignCenter', { key: 'align-center' }),
      c('home.align-right', 'appScAlignRight', { key: 'align-right' }),
      c('home.align-justify', 'appScJustify', { key: 'align-justify' }),
      c('home.direction-ltr', 'ribbonDirLtrTip', { when: (env) => isRtlUiLang(env.lang) }),
      c('home.direction-rtl', 'ribbonDirRtlTip', { when: (env) => isRtlUiLang(env.lang) }),
      c('home.spacing', 'ribbonLineSpacing'),
      ...menu('home.spacing', 'ribbonLineSpacing', [
        ['home.spaceBefore', 'ribbonAddSpaceBefore'],
        ['home.spaceAfter', 'ribbonAddSpaceAfter'],
        ['home.line-spacing-options', 'ribbonLineSpacingOptions'],
      ]),
      c('home.shading', 'ribbonParagraphShading'),
      c('home.borders', 'ribbonParagraphBorders'),
      ...menu('home.borders', 'ribbonParagraphBorders', [
        ['home.border=b', 'ribbonBorderBottom'],
        ['home.border=t', 'ribbonBorderTop'],
        ['home.border=l', 'ribbonBorderLeft'],
        ['home.border=r', 'ribbonBorderRight'],
        ['home.border=tblr', 'ribbonBorderBox'],
        ['home.border=none', 'ribbonNoBorders'],
      ]),
    ],
  },
  {
    label: 'ribbonGroupStyles',
    entries: [c('home.styles-pane', 'ribbonStylesPane')],
  },
  {
    label: 'ribbonGroupEditing',
    entries: [
      c('home.find', 'ribbonFind', { key: 'find' }),
      c('home.replace', 'ribbonReplace', { key: 'replace' }),
      c('home.select-all', 'ribbonSelectAll', { key: 'select-all' }),
    ],
  },
]

const INSERT: IndexGroup[] = [
  {
    label: 'ribbonGroupPages',
    entries: [
      c('insert.cover', 'ribbonCoverPage'),
      ...menu('insert.cover', 'ribbonCoverPage', [
        ['insert.remove-cover-page', 'ribbonRemoveCoverPage'],
      ]),
      c('insert.BlankPage', 'ribbonBlankPage'),
      c('insert.PageBreak', 'ribbonPageBreak', { key: 'page-break' }),
    ],
  },
  {
    label: 'ribbonGroupTables',
    entries: [
      c('insert.table', 'ribbonTable'),
      ...menu('insert.table', 'ribbonTable', [['insert.table-dialog', 'ribbonTableInsertDialog']]),
    ],
  },
  {
    label: 'ribbonGroupIllustrations',
    entries: [
      c('insert.Picture', 'ribbonPicture'),
      c('insert.svgAssets', 'ribbonSvgAssets'),
      c('insert.Chart', 'ribbonChart'),
      c('insert.shape', 'ribbonShapes'),
    ],
  },
  {
    label: 'ribbonGroupText',
    entries: [
      c('insert.textBox', 'ribbonTextBox'),
      ...menu('insert.textBox', 'ribbonTextBox', [
        ['insert.textBox=draw', 'ribbonTextBoxDraw'],
        ['insert.text-box-simple', 'ribbonTextBoxSimple'],
      ]),
      c('insert.wordArt', 'ribbonWordArt'),
      c('insert.dropCap', 'ribbonDropCap'),
      ...menu('insert.dropCap', 'ribbonDropCap', [
        ['insert.dropCap=drop', 'ribbonDropCapDropped'],
        ['insert.dropCap=margin', 'ribbonDropCapMargin'],
      ]),
      c('insert.field', 'ribbonField'),
      ...menu('insert.field', 'ribbonField', [
        ['insert.field=DATE', 'ribbonFieldDate'],
        ['insert.field=TIME', 'ribbonFieldTime'],
        ['insert.field=PAGE', 'ribbonFieldPage'],
        ['insert.field=NUMPAGES', 'ribbonFieldNumPages'],
        ['insert.field=FILENAME', 'ribbonFieldFileName'],
      ]),
    ],
  },
  {
    label: 'ribbonGroupLinks',
    entries: [
      c('insert.Link', 'ribbonLink', { key: 'link' }),
      c('insert.Bookmark', 'ribbonBookmark'),
      c('insert.CrossRef', 'ribbonCrossRef'),
    ],
  },
  {
    label: 'ribbonGroupComments',
    entries: [c('insert.comment', 'ribbonComment', { key: 'comment' })],
  },
  {
    label: 'ribbonGroupHeaderFooter',
    entries: [
      c('insert.header', 'ribbonHeader'),
      ...menu('insert.header', 'ribbonHeader', [
        ['insert.header-footer-edit=header', 'ribbonHfEditHeader'],
        ['insert.header-footer-remove=header', 'ribbonHfRemoveHeader'],
      ]),
      c('insert.footer', 'ribbonFooter'),
      ...menu('insert.footer', 'ribbonFooter', [
        ['insert.header-footer-edit=footer', 'ribbonHfEditFooter'],
        ['insert.header-footer-remove=footer', 'ribbonHfRemoveFooter'],
      ]),
      c('insert.pagenum', 'ribbonPageNumber'),
      ...menu('insert.pagenum', 'ribbonPageNumber', [
        ['insert.pagenum=ribbonPnTopLeft', 'ribbonPnTopLeft'],
        ['insert.pagenum=ribbonPnTopCenter', 'ribbonPnTopCenter'],
        ['insert.pagenum=ribbonPnTopRight', 'ribbonPnTopRight'],
        ['insert.pagenum=ribbonPnBottomLeft', 'ribbonPnBottomLeft'],
        ['insert.pagenum=ribbonPnBottomCenter', 'ribbonPnBottomCenter'],
        ['insert.pagenum=ribbonPnBottomRight', 'ribbonPnBottomRight'],
        ['insert.page-number-format', 'ribbonPnFormat'],
        ['insert.page-number-remove', 'ribbonPnRemove'],
      ]),
    ],
  },
  {
    label: 'ribbonGroupSymbols',
    entries: [c('insert.symbol', 'ribbonSymbol'), c('insert.equation', 'ribbonEquation')],
  },
]

const DRAW: IndexGroup[] = [
  { label: 'ribbonSelect', entries: [c('draw.select', 'ribbonSelect')] },
  {
    label: 'ribbonGroupDrawingTools',
    entries: [
      c('draw.pen', 'ribbonPen'),
      c('draw.highlighter', 'ribbonHighlighter'),
      c('draw.eraser', 'ribbonEraser'),
    ],
  },
  { label: 'ribbonGroupClear', entries: [c('draw.clear-all', 'ribbonClearAll')] },
]

const DESIGN: IndexGroup[] = [
  {
    label: 'ribbonGroupDocFormatting',
    entries: [
      c('design.theme', 'ribbonThemes'),
      ...menu('design.theme', 'ribbonThemes', [['design.import-design-md', 'importDesignMd']]),
      c('design.themefonts', 'ribbonFonts'),
      c('design.themecolors', 'ribbonColors'),
    ],
  },
  {
    label: 'ribbonGroupPageBackground',
    entries: [
      c('design.pagecolor', 'ribbonPageColor'),
      c('design.watermark', 'ribbonWatermark'),
      ...menu('design.watermark', 'ribbonWatermark', [
        ['design.watermark-custom', 'ribbonWatermarkCustom'],
        ['design.watermark=remove', 'ribbonWatermarkRemove'],
      ]),
      c('design.pgborders', 'ribbonPageBorders'),
      ...menu('design.pgborders', 'ribbonPageBorders', [
        ['design.pgborders=box', 'ribbonPageBorderBox'],
        ['design.pgborders=none', 'ribbonNone'],
      ]),
    ],
  },
]

const LAYOUT: IndexGroup[] = [
  {
    label: 'ribbonGroupPageSetup',
    entries: [
      c('layout.margins', 'ribbonMargins'),
      ...menu('layout.margins', 'ribbonMargins', [
        ...MARGIN_PRESETS.map(
          (preset) => [`layout.margins=${preset.key}`, preset.nameKey] as const,
        ),
        ['layout.margins-custom', 'ribbonMarginCustom'],
      ]),
      c('layout.orient', 'ribbonOrientation'),
      ...menu('layout.orient', 'ribbonOrientation', [
        ['layout.orient=portrait', 'ribbonPortrait'],
        ['layout.orient=landscape', 'ribbonLandscape'],
      ]),
      c('layout.paper', 'ribbonPaperSize'),
      ...menu('layout.paper', 'ribbonPaperSize', [['layout.paper-more', 'ribbonMorePaperSizes']]),
      c('layout.columns', 'ribbonColumns'),
      ...menu('layout.columns', 'ribbonColumns', [
        ['layout.columns=1', 'ribbonOneColumn'],
        ['layout.columns=2', 'ribbonTwoColumns'],
        ['layout.columns=3', 'ribbonThreeColumns'],
      ]),
      c('layout.sectbreak', 'ribbonBreaks'),
      ...menu('layout.sectbreak', 'ribbonBreaks', [
        ['layout.sectbreak=ribbonBreakPage', 'ribbonBreakPage'],
        ['layout.sectbreak=ribbonBreakColumn', 'ribbonBreakColumn'],
        ['layout.sectbreak=ribbonBreakTextWrapping', 'ribbonBreakTextWrapping'],
        ['layout.section-break=nextPage', 'ribbonBreakNextPage'],
        ['layout.section-break=continuous', 'ribbonBreakContinuous'],
        ['layout.section-break=evenPage', 'ribbonBreakEvenPage'],
        ['layout.section-break=oddPage', 'ribbonBreakOddPage'],
      ]),
    ],
  },
  {
    label: 'ribbonGroupParagraph',
    entries: [
      c('layout.indentLeft', 'ribbonIndentLeft'),
      c('layout.indentRight', 'ribbonIndentRight'),
      c('layout.spaceBefore', 'ribbonSpaceBefore'),
      c('layout.spaceAfter', 'ribbonSpaceAfter'),
    ],
  },
  {
    label: 'ribbonGroupArrange',
    entries: [
      c('layout.arrange-pos', 'ribbonPosition'),
      c('layout.arrange-wrap', 'ribbonWrapText'),
    ],
  },
]

const REFERENCES: IndexGroup[] = [
  {
    label: 'ribbonToc',
    entries: [c('references.Toc', 'ribbonToc'), c('references.TocUpdate', 'ribbonTocUpdate')],
  },
  {
    label: 'ribbonGroupFootnotes',
    entries: [
      c('references.Footnote', 'ribbonFootnote', { key: 'footnote' }),
      c('references.Endnote', 'ribbonEndnote', { key: 'endnote' }),
    ],
  },
  {
    label: 'ribbonGroupCitationsIndex',
    entries: [
      c('references.Citation', 'ribbonCitation'),
      ...menu('references.Citation', 'ribbonCitation', [
        ['references.add-source', 'ribbonAddNewSource'],
      ]),
      c('references.Bibliography', 'ribbonBibliography'),
      c('references.Caption', 'ribbonCaption'),
      c('references.Index', 'ribbonIndex'),
      ...menu('references.Index', 'ribbonIndex', [
        ['references.mark-entry', 'ribbonMarkEntry'],
        ['references.insert-index', 'ribbonInsertIndex'],
      ]),
    ],
  },
]

const REVIEW: IndexGroup[] = [
  {
    label: 'ribbonGroupProofing',
    entries: [
      c('review.editor', 'ribbonEditorBtn', { when: ai }),
      c('review.ribbonSpellcheckBtn', 'ribbonSpellcheckBtn'),
    ],
  },
  {
    label: 'ribbonGroupLanguage',
    when: ai,
    entries: [c('review.translate', 'ribbonTranslate')],
  },
  {
    label: 'ribbonGroupComments',
    entries: [
      c('review.ribbonNewComment', 'ribbonNewComment', { key: 'comment' }),
      c('review.deleteComment', 'ribbonDeleteComment'),
      ...menu('review.deleteComment', 'ribbonDeleteComment', [
        ['review.ribbonDeleteComment', 'ribbonDeleteComment'],
        ['review.delete-resolved-comments', 'ribbonDeleteResolvedComments'],
        ['review.delete-all-comments', 'ribbonDeleteAllComments'],
      ]),
      c('review.ribbonPrevComment', 'ribbonPrevCommentTip'),
      c('review.ribbonNextComment', 'ribbonNextCommentTip'),
      c('review.ribbonShowComments', 'ribbonShowComments'),
      c('review.ai-comments', 'ribbonAiComments', { when: ai }),
    ],
  },
  {
    label: 'ribbonGroupTracking',
    entries: [
      c('review.ribbonTrackChanges', 'ribbonTrackChanges', { key: 'track-changes' }),
      c('review.revDisplay', 'ribbonRevDisplay'),
      ...menu('review.revDisplay', 'ribbonRevDisplay', [
        ['review.ribbonRevDisplay=simple', 'ribbonRevDisplaySimple'],
        ['review.ribbonRevDisplay=all', 'ribbonRevDisplayAll'],
        ['review.ribbonRevDisplay=none', 'ribbonRevDisplayNone'],
        ['review.ribbonRevDisplay=original', 'ribbonRevDisplayOriginal'],
      ]),
      c('review.acceptRev', 'ribbonAccept'),
      ...menu('review.acceptRev', 'ribbonAccept', [
        ['review.accept-one', 'ribbonAcceptOne'],
        ['review.accept-all', 'ribbonAcceptAll'],
      ]),
      c('review.rejectRev', 'ribbonReject'),
      ...menu('review.rejectRev', 'ribbonReject', [
        ['review.reject-one', 'ribbonRejectOne'],
        ['review.reject-all', 'ribbonRejectAll'],
      ]),
      c('review.ribbonPrevChange', 'ribbonPrevChangeTip'),
      c('review.ribbonNextChange', 'ribbonNextChangeTip'),
      c('review.ai-revisions', 'ribbonAiRevisions', { when: ai }),
    ],
  },
  { label: 'ribbonCompare', entries: [c('review.ribbonCompare', 'ribbonCompare')] },
  { label: 'ribbonGroupProtect', entries: [c('review.ribbonProtectDoc', 'ribbonProtectDoc')] },
]

const VIEW: IndexGroup[] = [
  {
    label: 'ribbonGroupViews',
    entries: [
      c('view.ribbonPrintLayout', 'ribbonPrintLayout'),
      c('view.ribbonWebLayout', 'ribbonWebLayout'),
      c('view.ribbonOutlineView', 'ribbonOutlineView'),
      c('view.ribbonReadMode', 'ribbonReadMode'),
      c('view.ribbonPagePreview', 'ribbonPagePreview'),
    ],
  },
  {
    label: 'ribbonGroupZoom',
    entries: [
      c('view.ribbonZoomDialog', 'ribbonZoomDialog'),
      c('view.ribbonZoomOut', 'ribbonZoomOut', { key: 'zoom-out' }),
      c('view.ribbonZoomIn', 'ribbonZoomIn', { key: 'zoom-in' }),
      c('view.ribbonZoom100', 'ribbonZoom100Tip', { key: 'zoom-100' }),
      c('view.ribbonPageWidth', 'ribbonPageWidth'),
      c('view.ribbonWholePage', 'ribbonWholePage'),
    ],
  },
  {
    label: 'ribbonGroupAppearance',
    entries: [
      c('view.ribbonAiPanel', 'ribbonAiPanel', { when: ai }),
      c('view.ribbonDarkMode', 'ribbonDarkMode'),
    ],
  },
  {
    label: 'ribbonGroupShow',
    entries: [
      c('view.ribbonRuler', 'ribbonRuler'),
      c('view.ribbonGridlines', 'ribbonGridlines'),
      c('view.ribbonNavPane', 'ribbonNavPane'),
    ],
  },
  {
    label: 'ribbonGroupWindow',
    entries: [c('view.ribbonNewTab', 'ribbonNewTab'), c('view.ribbonSplit', 'ribbonSplit')],
  },
]

const HEADER_FOOTER: IndexGroup[] = [
  {
    label: 'ribbonGroupHeaderFooter',
    entries: [
      c('hf.header', 'ribbonHeader'),
      ...menu('hf.header', 'ribbonHeader', [
        ['hf.edit=header', 'ribbonHfEditHeader'],
        ['hf.remove=header', 'ribbonHfRemoveHeader'],
      ]),
      c('hf.footer', 'ribbonFooter'),
      ...menu('hf.footer', 'ribbonFooter', [
        ['hf.edit=footer', 'ribbonHfEditFooter'],
        ['hf.remove=footer', 'ribbonHfRemoveFooter'],
      ]),
      c('hf.pageNumber', 'ribbonPageNumber'),
      ...menu('hf.pageNumber', 'ribbonPageNumber', [
        ['hf.pageNumber=ribbonPnTopLeft', 'ribbonPnTopLeft'],
        ['hf.pageNumber=ribbonPnTopCenter', 'ribbonPnTopCenter'],
        ['hf.pageNumber=ribbonPnTopRight', 'ribbonPnTopRight'],
        ['hf.pageNumber=ribbonPnBottomLeft', 'ribbonPnBottomLeft'],
        ['hf.pageNumber=ribbonPnBottomCenter', 'ribbonPnBottomCenter'],
        ['hf.pageNumber=ribbonPnBottomRight', 'ribbonPnBottomRight'],
        ['hf.pageNumberHere', 'ribbonHfPnCurrent'],
        ['hf.numPages', 'ribbonHfNumPages'],
        ['hf.pageNumberFormat', 'ribbonPnFormat'],
        ['hf.removePageNumbers', 'ribbonPnRemove'],
      ]),
    ],
  },
  {
    label: 'ribbonGroupHfInsert',
    entries: [
      c('hf.datetime', 'ribbonHfDateTime'),
      ...menu('hf.datetime', 'ribbonHfDateTime', [
        ['hf.field=DATE', 'ribbonHfDate'],
        ['hf.field=TIME', 'ribbonHfTime'],
      ]),
    ],
  },
  {
    label: 'ribbonGroupHfNavigation',
    entries: [c('hf.goto', 'ribbonHfGoToHeader'), c('hf.linkToPrevious', 'ribbonHfLinkPrev')],
  },
  {
    label: 'ribbonGroupHfOptions',
    entries: [c('hf.titlePg', 'ribbonDiffFirstPage'), c('hf.evenOddHf', 'ribbonDiffOddEven')],
  },
  {
    label: 'ribbonGroupHfPosition',
    entries: [
      c('hf.distance-header', 'ribbonHfHeaderFromTop'),
      c('hf.distance-footer', 'ribbonHfFooterFromBottom'),
    ],
  },
  { label: 'ribbonGroupHfClose', entries: [c('hf.close', 'ribbonHfClose')] },
]

const TABLE_DESIGN: IndexGroup[] = [
  {
    label: 'ribbonGroupTableStyles',
    entries: [c('table-design.ribbonNoStyle', 'ribbonNoStyle')],
  },
  {
    label: 'ribbonTableStyleOptions',
    entries: TABLE_LOOK_OPTIONS.map(([key, label]) => c(`table-design.look=${key}`, label)),
  },
  { label: 'ribbonGroupShading', entries: [c('table.tableShading', 'ribbonGroupShading')] },
  {
    label: 'ribbonGroupBorders',
    entries: [
      c('table-design.borders', 'ribbonGroupBorders'),
      c('table-design.border-style', 'ribbonBorderStyle'),
      c('table-design.border-width', 'ribbonBorderWidth'),
      c('table.tableBorderColor', 'ribbonBorderColor'),
    ],
  },
]

const TABLE_LAYOUT: IndexGroup[] = [
  {
    label: 'ribbonTableData',
    entries: [
      c('table.tableSelect', 'ribbonSelect'),
      ...menu(
        'table.tableSelect',
        'ribbonSelect',
        TABLE_SELECT_ITEMS.map(([kind, label]) => [`table-layout.select=${kind}`, label] as const),
      ),
      c('table-layout.ribbonViewGridlines', 'ribbonViewGridlines'),
      c('table-layout.ribbonTableProperties', 'ribbonTableProperties'),
    ],
  },
  {
    label: 'ribbonGroupRowsCols',
    entries: [
      c('table.tableDelete', 'ribbonTableDeleteMenu'),
      ...menu('table.tableDelete', 'ribbonTableDeleteMenu', [
        ['table-layout.ribbonDeleteCells', 'ribbonDeleteCells'],
        ['table-layout.ribbonDeleteColumn', 'ribbonDeleteColumn'],
        ['table-layout.ribbonDeleteRow', 'ribbonDeleteRow'],
        ['table-layout.ribbonDeleteTable', 'ribbonDeleteTable'],
      ]),
      c('table-layout.ribbonInsertAbove', 'ribbonInsertAbove'),
      c('table-layout.ribbonInsertBelow', 'ribbonInsertBelow'),
      c('table-layout.ribbonInsertLeft', 'ribbonInsertLeft'),
      c('table-layout.ribbonInsertRight', 'ribbonInsertRight'),
      c('table-layout.ribbonInsertCells', 'ribbonInsertCells'),
    ],
  },
  {
    label: 'ribbonGroupMerge',
    entries: [
      c('table-layout.ribbonMergeCells', 'ribbonMergeCells'),
      c('table-layout.ribbonSplitCells', 'ribbonSplitCells'),
      c('table-layout.ribbonSplitTable', 'ribbonSplitTable'),
    ],
  },
  {
    label: 'ribbonGroupCellSize',
    entries: [
      c('table-layout.ribbonRowHeight', 'ribbonRowHeight'),
      c('table-layout.ribbonColumnWidth', 'ribbonColumnWidth'),
      c('table.tableAutoFit', 'ribbonAutoFit'),
      ...menu(
        'table.tableAutoFit',
        'ribbonAutoFit',
        TABLE_AUTO_FIT_OPTIONS.map(
          ([mode, label]) => [`table-layout.autofit=${mode}`, label] as const,
        ),
      ),
      c('table-layout.ribbonDistributeRows', 'ribbonDistributeRows'),
      c('table-layout.ribbonDistributeColumns', 'ribbonDistributeColumns'),
    ],
  },
  {
    label: 'ribbonGroupAlignment',
    entries: [
      c('table.cellTextDirection', 'ribbonTextDirection'),
      c('table-layout.ribbonCellMarginsCmd', 'ribbonCellMarginsCmd'),
    ],
  },
  {
    label: 'ribbonGroupData',
    entries: [c('table-layout.ribbonRepeatHeaderRows', 'ribbonRepeatHeaderRows')],
  },
]

const PICTURE: IndexGroup[] = [
  {
    label: 'ribbonGroupAdjust',
    entries: [
      c('picture.ribbonRemoveBg', 'ribbonRemoveBg'),
      c('picture.ribbonCrop', 'ribbonCrop'),
      c('picture.ribbonReplacePicture', 'ribbonReplacePicture'),
      c('picture.ribbonRotateRight', 'ribbonRotateRight'),
      c('picture.ribbonRotateLeft', 'ribbonRotateLeft'),
      c('picture.ribbonFlipH', 'ribbonFlipH'),
      c('picture.ribbonFlipV', 'ribbonFlipV'),
    ],
  },
  {
    label: 'ribbonGroupArrange',
    entries: [
      c('picture.ribbonWrapText', 'ribbonWrapText'),
      c('picture.align-left', 'appScAlignLeft'),
      c('picture.align-center', 'appScAlignCenter'),
      c('picture.align-right', 'appScAlignRight'),
    ],
  },
  {
    label: 'ribbonGroupSize',
    entries: [
      c('picture.ribbonPicHeight', 'ribbonPicHeight'),
      c('picture.ribbonPicWidth', 'ribbonPicWidth'),
      c('picture.ribbonLockAspectRatio', 'ribbonLockAspectRatio'),
      c('picture.ribbonResetSize', 'ribbonResetSize'),
    ],
  },
]

const SHAPE: IndexGroup[] = [
  {
    label: 'ribbonGroupShapeStyles',
    entries: [c('shape.fill', 'ribbonShapeFill'), c('shape.borderColor', 'ribbonShapeOutline')],
  },
  {
    label: 'ribbonGroupText',
    entries: [
      c('shape.bold', 'appFontBold'),
      c('shape.italic', 'appFontItalic'),
      c('shape.underline', 'appUnderline'),
      c('shape.ribbonFontColor', 'ribbonFontColor'),
      c('shape.align-left', 'appScAlignLeft'),
      c('shape.align-center', 'appScAlignCenter'),
      c('shape.align-right', 'appScAlignRight'),
    ],
  },
  {
    label: 'ribbonGroupArrange',
    entries: [
      c('shape.ribbonWrapText', 'ribbonWrapText'),
      ...SHAPE_ORDER_ITEMS.map(([label]) => c(`shape.${label}`, label)),
    ],
  },
]

/** The tabs in the ribbon's order, the contextual ones last (`Ribbon.svelte`, `tabs`). */
export const RIBBON_INDEX: Record<DocsTab, readonly IndexGroup[]> = {
  home: HOME,
  insert: INSERT,
  draw: DRAW,
  design: DESIGN,
  layout: LAYOUT,
  references: REFERENCES,
  review: REVIEW,
  view: VIEW,
  tableDesign: TABLE_DESIGN,
  tableLayout: TABLE_LAYOUT,
  pictureFormat: PICTURE,
  shapeFormat: SHAPE,
  headerFooter: HEADER_FOOTER,
}

/**
 * Controls whose click only opens a menu, gallery or palette, and fields whose value is chosen
 * in place: Run (docs/spec/command-search.md, Run) has nothing to do with them.
 */
export const PICKERS: ReadonlySet<string> = new Set([
  'home.paste-menu',
  'home.fontFamily',
  'home.fontSize',
  'home.change-case',
  'home.highlight',
  'home.bullets-menu',
  'home.numbering-menu',
  'home.multilevel',
  'home.spacing',
  'home.shading',
  'home.borders',
  'insert.cover',
  'insert.table',
  'insert.svgAssets',
  'insert.shape',
  'insert.textBox',
  'insert.wordArt',
  'insert.dropCap',
  'insert.field',
  'insert.header',
  'insert.footer',
  'insert.pagenum',
  'insert.symbol',
  'insert.equation',
  'design.theme',
  'design.themefonts',
  'design.themecolors',
  'design.pagecolor',
  'design.watermark',
  'design.pgborders',
  'layout.margins',
  'layout.orient',
  'layout.paper',
  'layout.columns',
  'layout.sectbreak',
  'layout.indentLeft',
  'layout.indentRight',
  'layout.spaceBefore',
  'layout.spaceAfter',
  'layout.arrange-pos',
  'layout.arrange-wrap',
  'references.Citation',
  'references.Index',
  'review.translate',
  'review.deleteComment',
  'review.revDisplay',
  'review.acceptRev',
  'review.rejectRev',
  'hf.header',
  'hf.footer',
  'hf.pageNumber',
  'hf.datetime',
  'hf.distance-header',
  'hf.distance-footer',
  'table.tableShading',
  'table-design.border-style',
  'table-design.border-width',
  'table.tableBorderColor',
  'table.tableSelect',
  'table.tableDelete',
  'table-layout.ribbonRowHeight',
  'table-layout.ribbonColumnWidth',
  'table.tableAutoFit',
  'table.cellTextDirection',
  'picture.ribbonWrapText',
  'picture.ribbonPicHeight',
  'picture.ribbonPicWidth',
  'shape.fill',
  'shape.borderColor',
  'shape.ribbonFontColor',
  'shape.ribbonWrapText',
])

/** Commands that delete or discard without asking first: Run leaves them to a click. */
export const DESTRUCTIVE: ReadonlySet<string> = new Set([
  'home.clear-formatting',
  'insert.remove-cover-page',
  'insert.header-footer-remove=header',
  'insert.header-footer-remove=footer',
  'insert.page-number-remove',
  'design.watermark=remove',
  'draw.clear-all',
  'review.ribbonDeleteComment',
  'review.delete-resolved-comments',
  'review.delete-all-comments',
  'review.reject-one',
  'review.reject-all',
  'hf.remove=header',
  'hf.remove=footer',
  'hf.removePageNumbers',
  'table-layout.ribbonDeleteColumn',
  'table-layout.ribbonDeleteRow',
  'table-layout.ribbonDeleteTable',
])
