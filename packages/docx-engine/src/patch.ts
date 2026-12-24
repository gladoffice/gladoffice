// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import JSZip from 'jszip'
import { parseLazyMediaUrl } from './lazy-media'
import { pictureBytes, type Diagram } from '@gladoffice/diagram-core'
import {
  relIdsXml,
  smartArtPartXmls,
  SMARTART_PARTS,
  type SmartArtPart,
} from '@gladoffice/diagram-core/ooxml'
import {
  paragraphRevisionXml,
  readParagraphRevision,
  splitSdtShell,
  tableRevisionXml,
  type BlockRevisionMark,
} from './block-revision-xml'
import { assignParaIds, paraIdKeeper } from './para-id'
import { loadSha256Hex } from './sha256-hex'
import {
  applyImageWrap,
  bookmarkMarkers,
  generateParagraphXml,
  generateTableModelXml,
  COMMENT_MARKER_RE,
  commentKeys,
  EMPTY_SDT,
  firstElement,
  inlineRunsXml,
  lostMarkers,
  mergePPrFormat,
  nextRevisionId,
  onPicture,
  patchTextboxContents,
  raiseRevisionIds,
  startRevisionIds,
  splitXmlChildren,
  type TextboxParaPatch,
  withMarkers,
} from './generate'
import {
  NOTE_CONTENT_TYPE,
  NOTE_PART_PATH,
  NOTE_REL_TYPE,
  buildNotesXml,
  noteIdsInReferenceOrder,
  notesUnchanged,
  renumberNoteReferences,
  rootAttributes,
  type NoteKind,
} from './notes'
import {
  INK_MEDIA_PREFIX,
  anchoredInkRunXml,
  injectInkRunsIntoParagraph,
  stripInkRuns,
} from './ink'
import { resolveRelationshipTargetPath } from './parse-package'
import {
  assertZipWithinLimits,
  hfContentFromXml,
  resolveMainDocumentPath,
  type DocumentPass,
  type ParseExtras,
} from './parse'
import { hfPartParagraphs, withHiddenRuns, withoutStaleBindings } from './hf-paragraphs'
import { rawPPrOf } from './parse-props'
import { cleanupDocxOwnedResources } from './resource-cleanup'
import { loadDocxZip } from './zip-load'
import {
  BLANK_NUMBERING_XML,
  abstractNumXml,
  customLevelXml,
  mergeLevelXml,
  numPicBulletXml,
  type CustomNumberingLevel,
} from './blank'
import {
  applyPageNumType,
  applySectionSettings,
  applySectionStartType,
  applyTitlePg,
  DEFAULT_SECTION,
  hfRefs,
  injectIntoSectPr,
  readSections,
} from './section'
import {
  CUSTOM_XML_REL_TYPE,
  buildSourcesItemPropsXml,
  buildSourcesXml,
  findSourcesPart,
} from './sources'
import {
  THEME_CONTENT_TYPE,
  THEME_PART_PATH,
  THEME_REL_TYPE,
  applyThemeColors,
  applyThemeFonts,
  buildThemeXml,
} from './theme'
import { buildChartPartXml, buildChartWorkbookXlsxBase64, CHART_WORKBOOK_REL_TYPE } from './chart'
import type {
  CommentInfo,
  DocProtection,
  WriteProtection,
  GeneratedBlock,
  HeaderFooter,
  HfParagraph,
  HfPartInfo,
  NewChart,
  NewImage,
  NewInkImage,
  NoteInfo,
  ParsedDoc,
  Run,
  SdtShell,
  SectionSettings,
  SourceInfo,
  TableModel,
  ThemeColors,
  ThemeFonts,
} from './types'
import { PAGE_MARK, TOTAL_PAGES_MARK } from './types'
import { patchParagraphTexts } from './text-patch'
import { balanceFieldChars } from './field-balance'
import {
  mergeDefaultFontsXml,
  upsertStyleXml,
  type DefaultFonts,
  type StyleUpsert,
} from './style-upsert'
import {
  WATERMARK_NS,
  isPictureWatermark,
  pictureWatermarkParagraphXml,
  readPictureWatermark,
  watermarkParagraphXml,
  type Watermark,
} from './watermark'
import { escapeXmlAttr, escapeXmlText } from './xml-utils'
import {
  CUSTOM_PROPERTIES_CONTENT_TYPE,
  CUSTOM_PROPERTIES_PATH,
  CUSTOM_PROPERTIES_REL_TYPE,
  patchZoteroDocumentDataXml,
} from './zotero-doc-props'

/**
 * Relationship attributes are read quote-agnostically and with any spacing
 * around `=`, because a .rels part may legally spell them either way. An
 * id read as "absent" is worse than no read at all: the counter that hands out
 * new rIds restarts below one that is already taken, and the save emits a
 * duplicate Id into the same part. Same rule as the pptx engine's reader.
 */
const RELATIONSHIP_ID_NUMBER = /\bId\s*=\s*(["'])rId(\d+)\1/g
const RELATIONSHIP_ID = /\bId\s*=\s*(["'])([^"']*)\1/
const RELATIONSHIP_TYPE = /\bType\s*=\s*(["'])([^"']*)\1/
const RELATIONSHIP_TARGET = /\bTarget\s*=\s*(["'])([^"']*)\1/

/** One <Relationship .../> empty tag, either quote style. */
const RELATIONSHIP_TAG = /<Relationship\b[^>]*\/>/g

/**
 * wp:docPr/@id of a drawing, either quote style. Read to find the ids the
 * document already owns, for the same reason as RELATIONSHIP_ID_NUMBER above:
 * an id read as "absent" is worse than no read at all, because a new picture
 * then mints one that is already in use.
 */
const DRAWING_DOCPR_ID = /<wp:docPr\s[^>]*?\bid\s*=\s*(["'])(\d+)\1/g

/** w:id of a bookmark endpoint, either quote style */
const BOOKMARK_ID = /<w:bookmark(?:Start|End)\s[^>]*?\bid\s*=\s*(["'])(\d+)\1/g

/** wp:docPr/@id of a new picture or chart: from its bytes, in [DOCPR_ID_MIN, DOCPR_ID_MAX] */
const DOCPR_ID_MIN = 10000
/** a signed 32-bit int: LibreOffice and older Word read the id as one */
const DOCPR_ID_MAX = 0x7fffffff
/** the parts besides the body that hold drawings */
const STORY_PART = /^word\/(?:(?:header|footer)\d*|footnotes|endnotes|comments)\.xml$/

/**
 * CT_Settings child sequence (ECMA-376 17.15.1.78), in schema order. The type is
 * an xsd:sequence, so a child written at the wrong position makes Word offer to
 * repair the part. Local names, because a settings part may spell its elements
 * with the w: prefix or with a default namespace.
 */
const SETTINGS_CHILD_ORDER = [
  'writeProtection',
  'view',
  'zoom',
  'removePersonalInformation',
  'removeDateAndTime',
  'doNotDisplayPageBoundaries',
  'displayBackgroundShape',
  'printPostScriptOverText',
  'printFractionalCharacterWidth',
  'printFormsData',
  'embedTrueTypeFonts',
  'embedSystemFonts',
  'saveSubsetFonts',
  'saveFormsData',
  'mirrorMargins',
  'alignBordersAndEdges',
  'bordersDoNotSurroundHeader',
  'bordersDoNotSurroundFooter',
  'gutterAtTop',
  'hideSpellingErrors',
  'hideGrammaticalErrors',
  'activeWritingStyle',
  'proofState',
  'formsDesign',
  'attachedTemplate',
  'linkStyles',
  'stylePaneFormatFilter',
  'stylePaneSortMethod',
  'documentType',
  'mailMerge',
  'revisionView',
  'trackChanges',
  'doNotTrackMoves',
  'doNotTrackFormatting',
  'documentProtection',
  'autoFormatOverride',
  'styleLockTheme',
  'styleLockQFSet',
  'defaultTabStop',
  'autoHyphenation',
  'consecutiveHyphenLimit',
  'hyphenationZone',
  'doNotHyphenateCaps',
  'showEnvelope',
  'summaryLength',
  'clickAndTypeStyle',
  'defaultTableStyle',
  'evenAndOddHeaders',
  'bookFoldRevPrinting',
  'bookFoldPrinting',
  'bookFoldPrintingSheets',
  'drawingGridHorizontalSpacing',
  'drawingGridVerticalSpacing',
  'displayHorizontalDrawingGridEvery',
  'displayVerticalDrawingGridEvery',
  'doNotUseMarginsForDrawingGridOrigin',
  'drawingGridHorizontalOrigin',
  'drawingGridVerticalOrigin',
  'doNotShadeFormData',
  'noPunctuationKerning',
  'characterSpacingControl',
  'printTwoOnOne',
  'strictFirstAndLastChars',
  'noLineBreaksAfter',
  'noLineBreaksBefore',
  'savePreviewPicture',
  'doNotValidateAgainstSchema',
  'saveInvalidXml',
  'ignoreMixedContent',
  'alwaysShowPlaceholderText',
  'doNotDemarcateInvalidXml',
  'saveXmlDataOnly',
  'useXSLTWhenSaving',
  'saveThroughXslt',
  'showXMLTags',
  'alwaysMergeEmptyNamespace',
  'updateFields',
  'hdrShapeDefaults',
  'footnotePr',
  'endnotePr',
  'compat',
  'docVars',
  'rsids',
  'mathPr',
  'uiCompat97To2003',
  'attachedSchema',
  'themeFontLang',
  'clrSchemeMapping',
  'doNotIncludeSubdocsInStats',
  'doNotAutoCompressPictures',
  'forceUpgrade',
  'captions',
  'readModeInkLockDown',
  'smartTagType',
  'schemaLibrary',
  'shapeDefaults',
  'doNotEmbedSmartTags',
  'decimalSymbol',
  'listSeparator',
] as const

/** an element start tag anywhere in the part, capturing the local name */
const ELEMENT_LOCAL_NAME = /<(?:[A-Za-z0-9._-]+:)?([A-Za-z0-9._-]+)[\s/>]/g

/** rank of a CT_Settings child; -1 for a child this list does not model */
function settingsChildRank(localName: string): number {
  return (SETTINGS_CHILD_ORDER as readonly string[]).indexOf(localName)
}

/**
 * Insert `childXml` as a child of the w:settings root at its CT_Settings
 * position, leaving every other child byte-identical. Each apply* used to
 * insert right after the open tag, so whichever ran last took the first slot
 * and a save touching several settings came out in the reverse of the sequence.
 */
function insertSettingsChild(xml: string, localName: string, childXml: string): string {
  const rank = settingsChildRank(localName)
  for (const m of xml.matchAll(ELEMENT_LOCAL_NAME)) {
    // Anchor on a child whose position this list knows: an unmodeled element
    // (including the w:settings root itself) could sit anywhere in the
    // sequence, so it is not a safe place to cut.
    if (settingsChildRank(m[1]) > rank) {
      const at = m.index
      return xml.slice(0, at) + childXml + xml.slice(at)
    }
  }
  // nothing modeled to order against: land last, or after the root open tag
  const close = xml.match(/<\/(?:[A-Za-z0-9._-]+:)?settings>/)
  if (close?.index !== undefined) {
    return xml.slice(0, close.index) + childXml + xml.slice(close.index)
  }
  return xml.replace(/(<([A-Za-z0-9._-]+:)?settings\b[^>]*>)/, `$1${childXml}`)
}

/**
 * The <Relationship> tag carrying a given Id, either quote style and with any
 * spacing around `=`. Used both to reclaim the relationship a superseded
 * watermark owned and to tell which ids the part already hands out, so the two
 * stay consistent: an id the reclaim failed to free is never the one reissued.
 */
const relTagWithId = (id: string): RegExp =>
  new RegExp(`<Relationship\\s[^>]*\\bId\\s*=\\s*(["'])${id}\\1[^>]*/>`)

/** The `<Relationship ` half of relTagWithId's shape, which anchors a candidate tag. */
const RELATIONSHIP_TAG_MARKER = /<Relationship\s/

/**
 * An exact `Id="rIdN"` inside a candidate tag. The id text is captured
 * verbatim, so a zero-padded `rId02` is kept distinct from `rId2` exactly as
 * relTagWithId's literal comparison keeps them distinct.
 */
const RELATIONSHIP_TAG_ID = /\bId\s*=\s*(["'])(rId\d+)\1/g

/**
 * Every relationship id a .rels part already hands out. One pass over the part,
 * answering the same question as relTagWithId for every id at once: a tag only
 * counts when it opens with `<Relationship `, self-closes, and spells that id
 * inside itself, so the ids the allocator treats as taken stay exactly the ids
 * the reclaim can free. Testing one candidate id at a time instead costs a full
 * scan of the part per candidate, which is quadratic in the relationship count -
 * a few MB of relationships then takes minutes to allocate a single id.
 */
const occupiedRelIds = (relsXml: string): Set<string> => {
  const taken = new Set<string>()
  let pos = 0
  while (pos < relsXml.length) {
    const gt = relsXml.indexOf('>', pos)
    if (gt === -1) break
    // relTagWithId's `[^>]*` cannot cross a `>`, so one candidate tag is one
    // `>`-delimited run, and it only matches when that run self-closes
    if (relsXml[gt - 1] === '/') {
      const chunk = relsXml.slice(pos, gt)
      const marker = chunk.search(RELATIONSHIP_TAG_MARKER)
      if (marker !== -1) {
        RELATIONSHIP_TAG_ID.lastIndex = marker
        let m: RegExpExecArray | null
        while ((m = RELATIONSHIP_TAG_ID.exec(chunk)) !== null) taken.add(m[2])
      }
    }
    pos = gt + 1
  }
  return taken
}

/**
 * Lowest id from rId1 this part does not already hand out, so a gap is reused
 * rather than skipped. Deliberately not maxRelId + 1: that never fills a gap and
 * starts at rId1001 for an absent part, so it would hand out a different id
 * than the part's own numbering implies.
 */
export const nextFreeRelId = (relsXml: string): string => {
  const taken = occupiedRelIds(relsXml)
  let n = 1
  while (taken.has(`rId${n}`)) n++
  return `rId${n}`
}

export type ParsedDocFull = ParsedDoc & { extras: ParseExtras }

/** a SmartArt outline and the box our layout draws it in */
export interface SizedDiagram {
  diagram: Diagram
  extentPx: { w: number; h: number }
}

/** Body content in final editor order (hidden trailing elements are appended automatically). */
export type SaveBlock = (
  | { kind: 'original'; docxIndex: number }
  | { kind: 'generated'; block: GeneratedBlock; docxIndex?: number }
  /** An edited table with new inline pictures that need media allocation. */
  | {
      kind: 'table'
      table: TableModel
      originalXml?: string
      docxIndex?: number
      sdtShell?: SdtShell
    }
  /** self-contained OOXML fragment created by the editor (e.g. a new table);
   *  docxIndex marks the source block (kept when a section-break paragraph is
   *  rewritten, used to inject per-section header references); replaceImage
   *  swaps the fragment's picture bytes in place (new media part, a:blip
   *  re-pointed) so crop/background-removal keep the original drawing XML */
  | {
      kind: 'xml'
      xml: string
      docxIndex?: number
      /** `svg` (base64): the picture's new Office 2016 svgBlip over the new bytes; `rId`: the
       *  picture replaced (the block's imageRId), else the paragraph's first */
      replaceImage?: { base64: string; mime: NewImage['mime']; svg?: string; rId?: string }
      /** run pictures given new bytes (a table cell's, written by the cell patch): each
       *  drawing, found by its exact XML, points at its new media part */
      retarget?: { xml: string; image: NewImage }[]
      /** the fragment's SmartArt, edited: it is written anew and the fragment points at it */
      replaceDiagram?: SizedDiagram
    }
  /** a new inline image; bytes become word/media/... + relationship */
  | { kind: 'image'; image: NewImage }
  /** several anchored pictures sharing one holder paragraph (page-pinned floats
   *  of a rebuilt page): one block instead of one empty paragraph per picture */
  | { kind: 'images'; images: NewImage[] }
  /** a new embedded chart; data becomes word/charts/chartN.xml + relationship */
  | { kind: 'chart'; chart: NewChart; extentPx?: { w: number; h: number } }
  /** a new SmartArt diagram, drawn by our layout (docs/spec/smartart.md, Word files) */
  | ({ kind: 'diagram' } & SizedDiagram)
) & {
  /** Top-level tracked insertion/deletion wrapper. */
  revision?: BlockRevisionMark
}

export interface SaveOptions {
  /** the host's pass over the written main part; the parts it writes are saved too */
  documentPass?: DocumentPass
  /** save timestamp (ISO), written to docProps/core.xml dcterms:modified; default = now */
  savedAt?: string
  /** Zotero document preferences; written as Word-compatible 255-character custom-property chunks */
  zoteroDocumentData?: string
  /** replace the trailing w:sectPr with this XML before the field-level options below apply (headless editors that keep the sectPr itself) */
  trailingSectPr?: string
  /** rewrite page size / margins in the trailing w:sectPr */
  section?: SectionSettings
  /** last-section start type (w:type); rewrites the trailing sectPr when inserting a continuous section break; undefined = keep */
  sectionStartType?: 'nextPage' | 'continuous' | 'evenPage' | 'oddPage' | 'nextColumn'
  /** last-section page numbering (w:pgNumType): both fmt/start unset = remove the tag; undefined = keep */
  pgNumType?: { fmt?: string; start?: number }
  /** page color: hex without '#' to set, null to remove, undefined to keep as-is */
  pageColor?: string | null
  /** replace/create the default page header (single centered line); undefined = keep */
  header?: HeaderFooter
  /** replace/create the default page footer; undefined = keep */
  footer?: HeaderFooter
  /** first-page header/footer parts (w:type="first"); undefined = keep */
  headerFirst?: HeaderFooter
  footerFirst?: HeaderFooter
  /** even-page header/footer parts (w:type="even"); undefined = keep */
  headerEven?: HeaderFooter
  footerEven?: HeaderFooter
  /** "different first page": set/remove w:titlePg in the trailing sectPr */
  titlePg?: boolean
  /**
   * Per-section header/footer edits (non-last sections of multi-section docs, default
   * variant). lastBlockIndex locates the section's break paragraph: if the section
   * already has a matching reference, the referenced part is rewritten (earlier sections
   * sharing the part change with it — Word's "same as previous" semantics); if there is
   * no reference (inherited from the previous section), a new part is created and the
   * reference injected into this section's sectPr (the section becomes independent,
   * earlier sections are unaffected).
   */
  sectionHf?: Array<{
    lastBlockIndex: number
    kind: 'header' | 'footer'
    hf: HeaderFooter
    /** w:type of the reference; absent = default */
    variant?: 'default' | 'first' | 'even'
  }>
  /**
   * Word's "Link to Previous" switched on: drop the section's own header/footer
   * reference of that variant so it inherits the previous section's part again.
   * lastBlockIndex locates the sectPr (a break paragraph or the trailing sectPr).
   */
  sectionHfUnlink?: Array<{
    lastBlockIndex: number
    kind: 'header' | 'footer'
    variant?: 'default' | 'first' | 'even'
  }>
  /** "different odd & even pages": set/remove settings.xml w:evenAndOddHeaders */
  evenAndOddHeaders?: boolean
  /** mirrored facing pages: set/remove settings.xml w:mirrorMargins */
  mirrorMargins?: boolean
  /**
   * Inject the newly created header/footer references into EVERY body sectPr
   * that has none (not just the trailing one). Generated multi-section
   * documents (pdf2docx) need the same header on every section: sections
   * inherit forward from the previous section only, so a reference on the
   * trailing sectPr alone leaves all earlier sections blank.
   */
  hfAllSections?: boolean
  /**
   * Append numbering definitions to word/numbering.xml (when the part is missing, it is
   * created from the blank template, including rel/ContentType). newDefs = brand-new
   * abstractNum + w:num (new lists); restartNums = new w:num pointing at an existing
   * abstractNum + startOverride (restart numbering). Append-only: existing entries keep
   * their original bytes.
   */
  numbering?: {
    /** with levels, generates the abstractNum from custom levels (multilevel list / bullet library); otherwise uses the blank-template style */
    newDefs?: Array<{ numId: string; kind: 'bullet' | 'ordered'; levels?: CustomNumberingLevel[] }>
    restartNums?: Array<{
      numId: string
      abstractNumId: string
      startOverrides: Record<number, number>
    }>
    /** replace one w:lvl of an existing abstractNum (Adjust List Indents / define on an existing list) */
    levelEdits?: Array<{ abstractNumId: string; ilvl: number; level: CustomNumberingLevel }>
    /** new w:numPicBullet images referenced by levels' picBulletId */
    picBullets?: Array<{ id: number; base64: string; mime: NewImage['mime'] }>
  }
  /** create/modify styles: surgical upsert of word/styles.xml by styleId (replace when present, else append) */
  styleUpserts?: StyleUpsert[]
  defaultFonts?: DefaultFonts
  /**
   * Replace whole zip parts by path (e.g. patched chart parts from
   * patchChartPartXml). Only paths that already exist in the package are
   * rewritten; unknown paths are ignored.
   */
  partXml?: Record<string, string>
  /**
   * Replace whole zip parts with binary data (base64) — used to update
   * embedded xlsx workbooks alongside patched chart parts.
   * Only paths already present in the package are rewritten; unknown paths are
   * ignored.
   */
  partBinary?: Record<string, string>
  /**
   * Full desired comment list; word/comments.xml is regenerated from it
   * (plain-text bodies). undefined = keep the part byte-identical.
   */
  comments?: CommentInfo[]
  /** editing restriction; null removes w:documentProtection, undefined keeps */
  protection?: DocProtection | null
  /** password to modify / read-only recommended; null removes w:writeProtection, undefined keeps */
  writeProtection?: WriteProtection | null
  /**
   * settings.xml w:removePersonalInformation flag; undefined keeps the current value.
   * Whenever the flag is effective (set here or already in the document), the save
   * removes known author and organization metadata throughout the final package.
   */
  removePersonalInfo?: boolean
  /**
   * Full desired footnote / endnote lists; the part is regenerated from them
   * (separator entries preserved). undefined = keep byte-identical.
   */
  footnotes?: NoteInfo[]
  endnotes?: NoteInfo[]
  /**
   * Watermark in the default page header: a string / text spec / picture spec
   * sets it, null removes it, undefined keeps whatever the header already has.
   */
  watermark?: Watermark | null
  /**
   * Full desired ink-annotation list (freehand strokes), as floating anchored pictures.
   * Existing aidocs-ink runs are stripped and re-emitted from this list, so
   * passing [] removes all our ink. undefined = keep whatever is in the file.
   */
  inks?: NewInkImage[]
  /** full bibliography source list; regenerates the b:Sources customXml part */
  sources?: SourceInfo[]
  /** theme font pair; patches (or creates) word/theme/theme1.xml */
  themeFonts?: ThemeFonts
  /** theme color scheme; patches (or creates) word/theme/theme1.xml */
  themeColors?: ThemeColors
}

const HYPERLINK_REL_TYPE =
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink'
const IMAGE_REL_TYPE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image'
const HF_REL_TYPE = {
  header: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/header',
  footer: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer',
} as const
export type { StyleUpsert } from './style-upsert'

const NUMBERING_REL_TYPE =
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering'
const COMMENTS_EXT_REL_TYPE =
  'http://schemas.microsoft.com/office/2011/relationships/commentsExtended'
const COMMENTS_REL_TYPE =
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments'
const SETTINGS_REL_TYPE =
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings'
const CHART_REL_TYPE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart'
const CHART_CONTENT_TYPE = 'application/vnd.openxmlformats-officedocument.drawingml.chart+xml'
const XLSX_CONTENT_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

/** Swap one w:lvl inside the named abstractNum; a missing level is appended in ilvl order */
function replaceAbstractNumLevel(
  xml: string,
  abstractNumId: string,
  ilvl: number,
  level: CustomNumberingLevel,
): string {
  const absRe = new RegExp(
    `<w:abstractNum [^>]*w:abstractNumId="${abstractNumId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]*>[\\s\\S]*?</w:abstractNum>`,
  )
  const abs = absRe.exec(xml)
  if (!abs) return xml
  const lvlRe = new RegExp(
    `<w:lvl [^>]*w:ilvl="${ilvl}"[^>]*>[\\s\\S]*?</w:lvl>|<w:lvl [^>]*w:ilvl="${ilvl}"[^>]*/>`,
  )
  let body = abs[0]
  const existing = lvlRe.exec(body)?.[0]
  if (existing) body = body.replace(existing, () => mergeLevelXml(existing, level, ilvl))
  else {
    const lvlXml = customLevelXml(level, ilvl)
    const later = new RegExp(`<w:lvl [^>]*w:ilvl="(\\d)"`, 'g')
    let insertAt = body.lastIndexOf('</w:abstractNum>')
    for (const m of body.matchAll(later)) {
      if (parseInt(m[1], 10) > ilvl) {
        insertAt = m.index!
        break
      }
    }
    body = body.slice(0, insertAt) + lvlXml + body.slice(insertAt)
  }
  return xml.replace(abs[0], () => body)
}

const IMAGE_EXT: Record<NewImage['mime'] | 'image/svg+xml', string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/svg+xml': 'svg',
}
/** Office 2016 SVG picture extension of a:blip */
const SVG_BLIP_EXT_URI = '{96DAC541-7B7A-43D3-8B79-37D633B846F1}'
/** the Office 2016 extension that puts an SVG beside a picture's raster bytes */
const svgBlipExt = (rId: string) =>
  `<a:ext uri="${SVG_BLIP_EXT_URI}"><asvg:svgBlip xmlns:asvg="http://schemas.microsoft.com/office/drawing/2016/SVG/main" r:embed="${rId}"/></a:ext>`

const EMU_PER_PX = 9525

/**
 * Given the original docx bytes and a chart part path (e.g.
 * "word/charts/chart1.xml"), returns the zip-relative path of the embedded
 * workbook (e.g. "word/charts/embeddings/workbook1.xlsx") by reading the
 * chart's rels file, or null when no workbook relationship exists.
 */
export async function findChartWorkbookPath(
  docxBytes: Uint8Array,
  chartPath: string,
): Promise<string | null> {
  try {
    const zip = await loadDocxZip(docxBytes)
    // chart path: word/charts/chart1.xml → rels: word/charts/_rels/chart1.xml.rels
    const dir = chartPath.substring(0, chartPath.lastIndexOf('/'))
    const file = chartPath.substring(chartPath.lastIndexOf('/') + 1)
    const relsPath = `${dir}/_rels/${file}.rels`
    const relsFile = zip.file(relsPath)
    if (!relsFile) return null
    const relsXml = await relsFile.async('text')
    // find Relationship with Type ending in /package; attribute order is the
    // producer's choice, so Type and Target are read off the tag separately
    for (const tag of relsXml.match(RELATIONSHIP_TAG) ?? []) {
      const type = RELATIONSHIP_TYPE.exec(tag)?.[2]
      if (!type?.endsWith('/package')) continue
      const target = RELATIONSHIP_TARGET.exec(tag)?.[2]
      if (target) return resolveRelationshipTargetPath(chartPath, target)
    }
    return null
  } catch {
    return null
  }
}

const CORE_PROPS_PATH = 'docProps/core.xml'

/**
 * docProps/core.xml: only a real save to disk updates dcterms:modified and cp:revision;
 * all other fields stay as-is. Missing tags are not injected (avoids touching the root
 * element namespaces); returns null = no change.
 */
function patchCoreProps(xml: string, savedAt?: string): string | null {
  const iso = (savedAt ?? new Date().toISOString()).replace(/\.\d{3}Z$/, 'Z')
  let out = xml.replace(/(<dcterms:modified[^>]*>)[^<]*(<\/dcterms:modified>)/, `$1${iso}$2`)
  out = out.replace(/(<cp:revision>)(\d+)(<\/cp:revision>)/, (_m, open, n, close) => {
    const next = parseInt(n, 10) + 1
    return Number.isFinite(next) ? `${open}${next}${close}` : `${open}${n}${close}`
  })
  return out === xml ? null : out
}

/**
 * Paragraph-patch save.
 *
 * - Blocks marked 'original' are copied as the exact substring of the original
 *   word/document.xml (byte-for-byte after UTF-8 re-encode).
 * - Blocks marked 'generated' become fresh OOXML fragments referencing only
 *   styles that already exist in the document.
 * - 'xml' blocks are self-contained fragments inserted verbatim; 'image' blocks
 *   additionally add media entries and relationships.
 * - Every other zip entry is copied without modification.
 * - If nothing changed at all, the original file bytes are returned untouched.
 */
export async function saveDocx(
  parsed: ParsedDocFull,
  finalBlocks: SaveBlock[],
  options: SaveOptions = {},
): Promise<Uint8Array> {
  const { documentXml, originalBytes, bodyContentStart, bodyContentEnd } = parsed.internal
  const { elements, opaqueRegions } = parsed.extras
  const scrubPersonalInfo = options.removePersonalInfo ?? parsed.removePersonalInfo ?? false

  const visibleOriginalOrder = parsed.blocks.filter((b) => !b.hidden).map((b) => b.docxIndex)
  const isUnchanged =
    finalBlocks.length === visibleOriginalOrder.length &&
    finalBlocks.every(
      (fb, i) =>
        fb.kind === 'original' &&
        fb.docxIndex === visibleOriginalOrder[i] &&
        fb.revision === undefined,
    ) &&
    options.section === undefined &&
    options.trailingSectPr === undefined &&
    options.zoteroDocumentData === undefined &&
    options.sectionStartType === undefined &&
    options.pgNumType === undefined &&
    options.pageColor === undefined &&
    options.header === undefined &&
    options.footer === undefined &&
    options.headerFirst === undefined &&
    options.footerFirst === undefined &&
    options.headerEven === undefined &&
    options.footerEven === undefined &&
    options.titlePg === undefined &&
    (options.sectionHf === undefined || options.sectionHf.length === 0) &&
    (options.sectionHfUnlink === undefined || options.sectionHfUnlink.length === 0) &&
    options.numbering === undefined &&
    options.defaultFonts === undefined &&
    (options.styleUpserts === undefined || options.styleUpserts.length === 0) &&
    options.evenAndOddHeaders === undefined &&
    options.mirrorMargins === undefined &&
    options.comments === undefined &&
    options.protection === undefined &&
    options.writeProtection === undefined &&
    options.removePersonalInfo === undefined &&
    options.footnotes === undefined &&
    options.endnotes === undefined &&
    options.watermark === undefined &&
    options.inks === undefined &&
    options.sources === undefined &&
    options.themeFonts === undefined &&
    options.themeColors === undefined &&
    (options.partXml === undefined || Object.keys(options.partXml).length === 0) &&
    (options.partBinary === undefined || Object.keys(options.partBinary).length === 0)
  if (isUnchanged && !scrubPersonalInfo) return originalBytes

  const zip = await loadDocxZip(originalBytes)
  assertZipWithinLimits(zip)
  const docPath = (await resolveMainDocumentPath(zip)) ?? 'word/document.xml'

  const customPropertiesEntry = zip.file(CUSTOM_PROPERTIES_PATH)
  const shouldWriteZoteroData =
    options.zoteroDocumentData !== undefined &&
    (options.zoteroDocumentData !== '' || customPropertiesEntry !== null)
  const customPropertiesXml = shouldWriteZoteroData
    ? patchZoteroDocumentDataXml(
        customPropertiesEntry ? await customPropertiesEntry.async('string') : null,
        options.zoteroDocumentData!,
      )
    : null
  const customPropertiesIsNew = customPropertiesXml !== null && customPropertiesEntry === null
  const rootRelsPath = '_rels/.rels'
  let rootRelsXml: string | null = null
  if (customPropertiesIsNew) {
    const rootRelsEntry = zip.file(rootRelsPath)
    if (rootRelsEntry) {
      rootRelsXml = await rootRelsEntry.async('string')
      if (!rootRelsXml.includes(CUSTOM_PROPERTIES_REL_TYPE)) {
        const rId = `rId${maxRelId(rootRelsXml) + 1}`
        rootRelsXml = rootRelsXml.replace(
          '</Relationships>',
          `<Relationship Id="${rId}" Type="${CUSTOM_PROPERTIES_REL_TYPE}" Target="${CUSTOM_PROPERTIES_PATH}"/></Relationships>`,
        )
      }
    }
  }

  // Relationship allocation for newly created hyperlinks and images.
  const relsPath = docPath.replace(/([^/]+)$/, '_rels/$1.rels')
  const relsFile = zip.file(relsPath)
  // fall back to an empty part so newly allocated rIds are never dangling
  let relsXml = relsFile
    ? await relsFile.async('string')
    : '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>'
  const newRels: Array<{ rId: string; type: string; target: string; external: boolean }> = []
  let nextRelNum = maxRelId(relsXml) + 1
  const allocateHyperlinkRel = (href: string): string => {
    const existing = newRels.find((r) => r.external && r.target === href)
    if (existing) return existing.rId
    const rId = `rId${nextRelNum++}`
    newRels.push({ rId, type: HYPERLINK_REL_TYPE, target: href, external: true })
    return rId
  }

  const genCtx = {
    headingStyleIds: parsed.headingStyleIds,
    listParagraphStyleId: parsed.listParagraphStyleId,
    allocateHyperlinkRel,
    allocateBookmarkId: nextBookmarkIdAllocator(documentXml),
  }
  // a comment anchored by its reference alone (LibreOffice) is read onto the run before it;
  // the rewrite gives every comment a range, so these lose theirs again
  const ranged = new Set(
    [...documentXml.matchAll(/<w:commentRange(?:Start|End)\b[^>]*?w:id="([^"]*)"/g)].map(
      (m) => m[1],
    ),
  )
  const referenceOnly = new Set(
    [...documentXml.matchAll(/<w:commentReference\b[^>]*?w:id="([^"]*)"/g)]
      .map((m) => m[1])
      .filter((id) => !ranged.has(id)),
  )
  const unranged = (xml: string) =>
    referenceOnly.size
      ? xml.replace(/<w:commentRange(?:Start|End)\b[^>]*?w:id="([^"]*)"[^>]*\/>/g, (tag, id) =>
          referenceOnly.has(id) ? '' : tag,
        )
      : xml
  // new revisions (run wrappers of a rewritten whole-paragraph revision, generated runs),
  // clear of every w:id in the part
  startRevisionIds()
  for (const m of documentXml.matchAll(/\bw:id\s*=\s*["'](\d{1,9})["']/g))
    raiseRevisionIds(Number(m[1]))
  // and of the blocks the plan wrote: a cell or text box patch takes its ids while the plan is
  // built, from the sequence of another thread
  for (const fb of finalBlocks)
    if (fb.kind === 'xml')
      for (const m of fb.xml.matchAll(/\bw:id\s*=\s*["'](\d{1,9})["']/g))
        raiseRevisionIds(Number(m[1]))

  const newMedia: Array<{ path: string; base64: string }> = []
  const usedExtensions = new Set<string>()
  // identical bytes embed ONE media part (repeated logos / per-page backgrounds)
  const mediaRelByContent = new Map<string, string>()
  const mediaPathByContent = new Map<string, string>()
  // new drawings take ids from their bytes, clear of every id the story parts hold
  const docPrId = docPrIdAllocator(await usedDocPrIds(zip, docPath, documentXml))
  await loadHash()
  /**
   * Land image bytes as a media part (no relationship), named by their hash so that two
   * edits adding different pictures never take the same name; identical bytes share one
   * part (docs-source-roundtrip.md, Writer hygiene).
   */
  const landMedia = (image: {
    base64: string
    mime: NewImage['mime'] | 'image/svg+xml'
    sourcePart?: string
  }): string => {
    if (image.sourcePart) return image.sourcePart
    const contentKey = `${image.mime}:${image.base64}`
    let mediaPath = mediaPathByContent.get(contentKey)
    if (mediaPath === undefined) {
      const ext = IMAGE_EXT[image.mime]
      mediaPath = `word/media/image-${mediaHash(image.base64).slice(0, 12)}.${ext}`
      newMedia.push({ path: mediaPath, base64: image.base64 })
      usedExtensions.add(ext)
      mediaPathByContent.set(contentKey, mediaPath)
    }
    return mediaPath
  }
  /** Land image bytes as a media part + document relationship; returns the rId.
   *  Identical bytes reuse ONE media part (repeated logos / per-page backgrounds). */
  const embedImageMedia = (image: {
    base64: string
    mime: NewImage['mime'] | 'image/svg+xml'
    sourcePart?: string
  }): string => {
    const contentKey = image.sourcePart
      ? `part:${image.sourcePart}`
      : `${image.mime}:${image.base64}`
    let rId = mediaRelByContent.get(contentKey)
    if (rId === undefined) {
      const mediaPath = landMedia(image)
      rId = `rId${nextRelNum++}`
      newRels.push({
        rId,
        type: IMAGE_REL_TYPE,
        target: mediaPath.replace(/^word\//, ''),
        external: false,
      })
      mediaRelByContent.set(contentKey, rId)
    }
    return rId
  }
  // relFor: where the picture's relationship lives (the document's, or a header part's rels)
  const embedImage = (image: NewImage, relFor = embedImageMedia): string => {
    const rId = relFor(image)
    const svgExt = image.svg
      ? `<a:extLst>${svgBlipExt(relFor({ base64: image.svg, mime: 'image/svg+xml' }))}</a:extLst>`
      : ''
    const cx = Math.max(1, Math.round(image.widthPx * EMU_PER_PX))
    const cy = Math.max(1, Math.round(image.heightPx * EMU_PER_PX))
    // Word lays the drawing out against the unrotated wp:extent plus
    // wp:effectExtent: a rotated non-square picture needs the bounding-box
    // overflow recorded there (same math as patchImageParagraphXml)
    const rot = image.rotDeg ? ((Math.round(image.rotDeg) % 360) + 360) % 360 : 0
    const rad = (rot * Math.PI) / 180
    const bw = Math.abs(cx * Math.cos(rad)) + Math.abs(cy * Math.sin(rad))
    const bh = Math.abs(cx * Math.sin(rad)) + Math.abs(cy * Math.cos(rad))
    const eeX = Math.max(0, Math.round((bw - cx) / 2))
    const eeY = Math.max(0, Math.round((bh - cy) / 2))
    const id = docPrId(mediaHash(image.base64))
    const ps = image.paraSpacing
    const spacingAttrs: string[] = []
    if (ps?.beforeTwips && ps.beforeTwips > 0)
      spacingAttrs.push(`w:before="${Math.round(ps.beforeTwips)}"`)
    if (ps?.afterTwips !== undefined && ps.afterTwips >= 0)
      spacingAttrs.push(`w:after="${Math.round(ps.afterTwips)}"`)
    if (ps?.lineTwips && ps.lineRule)
      spacingAttrs.push(`w:line="${Math.round(ps.lineTwips)}"`, `w:lineRule="${ps.lineRule}"`)
    // schema order inside pPr: w:spacing before w:jc
    const spacing = spacingAttrs.length > 0 ? `<w:spacing ${spacingAttrs.join(' ')}/>` : ''
    const jc = image.align && image.align !== 'left' ? `<w:jc w:val="${image.align}"/>` : ''
    const pPr = spacing || jc ? `<w:pPr>${spacing}${jc}</w:pPr>` : ''
    const xml =
      `<w:p>${pPr}<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0">` +
      `<wp:extent cx="${cx}" cy="${cy}"/>` +
      `<wp:effectExtent l="${eeX}" t="${eeY}" r="${eeX}" b="${eeY}"/>` +
      `<wp:docPr id="${id}" name="Picture ${id}"${image.altText ? ` descr="${escapeXmlAttr(image.altText)}"` : ''}/>` +
      '<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">' +
      '<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
      '<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
      `<pic:nvPicPr><pic:cNvPr id="${id}" name="Picture ${id}"/><pic:cNvPicPr/></pic:nvPicPr>` +
      `<pic:blipFill><a:blip r:embed="${rId}"${svgExt ? `>${svgExt}</a:blip>` : '/>'}<a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
      `<pic:spPr><a:xfrm${rot ? ` rot="${rot * 60000}"` : ''}${image.flipH ? ' flipH="1"' : ''}${image.flipV ? ' flipV="1"' : ''}><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>` +
      '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>' +
      '</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>'
    return image.wrap
      ? applyImageWrap(xml, image.wrap, image.posOffsetEmu, undefined, image.zOrder)
      : xml
  }
  /** the pictures' runs collected into the first picture's holder paragraph */
  const embedImages = (images: NewImage[]): string => {
    const paras = images.map((image) => embedImage(image))
    if (paras.length <= 1) return paras[0] ?? ''
    const runOf = (para: string) => para.slice(para.indexOf('<w:r>'), para.lastIndexOf('</w:p>'))
    const first = paras[0]
    return (
      first.slice(0, first.lastIndexOf('</w:p>')) + paras.slice(1).map(runOf).join('') + '</w:p>'
    )
  }

  const embedInlinePictures = (runs: Run[], relFor = embedImageMedia): Run[] =>
    runs.map((run) => {
      if (!run.image?.newImage) return run
      // a replaced run picture keeps its drawing; only the blip points at the new bytes
      if (run.image.xml) {
        const xml = retargetImageBlip(run.image.xml, relFor(run.image.newImage))
        return { ...run, image: { ...run.image, xml, newImage: undefined } }
      }
      const paragraph = embedImage(run.image.newImage, relFor)
      const xml = paragraph.slice(paragraph.indexOf('<w:drawing>'), paragraph.lastIndexOf('</w:r>'))
      return { ...run, image: { ...run.image, xml, newImage: undefined } }
    })
  const embedTablePictures = (table: TableModel): TableModel => ({
    ...table,
    rows: table.rows.map((row) =>
      row.map((cell) => ({
        ...cell,
        richParas: cell.richParas?.map((paragraph) => ({
          ...paragraph,
          runs: embedInlinePictures(paragraph.runs),
        })),
        nestedTables: cell.nestedTables?.map(embedTablePictures),
      })),
    ),
  })

  // ---- new embedded charts: chart part + workbook + relationship + drawing paragraph ----
  const newChartParts: Array<{ path: string; xml: string }> = []
  const newChartWorkbooks: Array<{
    xlsxPath: string
    relsPath: string
    relsXml: string
    base64: string
  }> = []
  const embedChart = async (
    chart: NewChart,
    extentPx?: { w: number; h: number },
  ): Promise<string> => {
    let n = 1
    while (
      zip.file(`word/charts/chart${n}.xml`) ||
      newChartParts.some((p) => p.path === `word/charts/chart${n}.xml`)
    ) {
      n++
    }
    const path = `word/charts/chart${n}.xml`
    const rId = `rId${nextRelNum++}`
    newRels.push({ rId, type: CHART_REL_TYPE, target: `charts/chart${n}.xml`, external: false })

    // Build embedded workbook and create chart rels part
    const wbBase64 = await buildChartWorkbookXlsxBase64(chart.categories, chart.series)
    const xlsxPath = `word/charts/embeddings/workbook${n}.xlsx`
    const wbRId = 'rId1'
    const chartRelsXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      `<Relationship Id="${wbRId}" Type="${CHART_WORKBOOK_REL_TYPE}" Target="embeddings/workbook${n}.xlsx"/>` +
      '</Relationships>'
    newChartParts.push({ path, xml: buildChartPartXml(chart, wbRId) })
    newChartWorkbooks.push({
      xlsxPath,
      relsPath: `word/charts/_rels/chart${n}.xml.rels`,
      relsXml: chartRelsXml,
      base64: wbBase64,
    })

    const chartId = docPrId(bytesHash(new TextEncoder().encode(newChartParts.at(-1)!.xml)))
    const cx = extentPx ? Math.max(1, Math.round(extentPx.w * 9525)) : 5486400
    const cy = extentPx ? Math.max(1, Math.round(extentPx.h * 9525)) : 3200400
    return (
      '<w:p><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0">' +
      `<wp:extent cx="${cx}" cy="${cy}"/>` +
      `<wp:docPr id="${chartId}" name="Chart ${chartId}"/>` +
      '<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">' +
      '<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart">' +
      `<c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" r:id="${rId}"/>` +
      '</a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>'
    )
  }

  // ---- new SmartArt diagrams: the shared parts (diagram-core ooxml) ----
  const newDiagramParts: Array<{ path: string; xml: string; type?: string }> = []
  /** lands a diagram's parts and returns what its paragraph's dgm:relIds names */
  const embedDiagram = ({ diagram, extentPx }: SizedDiagram) => {
    const names = Object.keys(SMARTART_PARTS) as SmartArtPart[]
    let n = 1
    const taken = (path: string) =>
      zip.file(path) !== null || newDiagramParts.some((p) => p.path === path)
    while (names.some((part) => taken(`word/diagrams/${part}${n}.xml`))) n++
    const ids = {} as Record<SmartArtPart, string>
    for (const part of names) {
      ids[part] = `rId${nextRelNum++}`
      newRels.push({
        rId: ids[part],
        type: SMARTART_PARTS[part].rel,
        target: `diagrams/${part}${n}.xml`,
        external: false,
      })
    }
    // a node picture is a media part named by the data and the drawing part's own rels
    const pictures = new Map<string, string>()
    const rels: string[] = []
    for (const node of diagram.nodes) {
      if (!node.picture) continue
      // a large file's pictures stay in the source file; its part is written back as it is
      const lazy = parseLazyMediaUrl(node.picture)
      const bytes = lazy
        ? { base64: '', mime: 'image/png' as const, sourcePart: lazy.partPath }
        : pictureBytes(node.picture)
      if (!bytes || (lazy && !zip.file(lazy.partPath))) continue
      const rId = `rId${pictures.size + 1}`
      pictures.set(node.id, rId)
      const target = landMedia(bytes).replace(/^word\//, '../')
      rels.push(`<Relationship Id="${rId}" Type="${IMAGE_REL_TYPE}" Target="${target}"/>`)
    }
    const parts = smartArtPartXmls(diagram, n, extentPx.w, extentPx.h, ids.drawing, pictures)
    if (rels.length) {
      const relsXml =
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.join('')}</Relationships>`
      for (const part of ['data', 'drawing'])
        newDiagramParts.push({ path: `word/diagrams/_rels/${part}${n}.xml.rels`, xml: relsXml })
    }
    for (const part of names)
      newDiagramParts.push({
        path: `word/diagrams/${part}${n}.xml`,
        xml: parts[part],
        type: SMARTART_PARTS[part].type,
      })
    return { dm: ids.data, lo: ids.layout, qs: ids.quickStyle, cs: ids.colors }
  }
  const newDiagramXml = (sized: SizedDiagram): string => {
    const refs = embedDiagram(sized)
    const { w, h } = sized.extentPx
    const id = docPrId(bytesHash(new TextEncoder().encode(JSON.stringify(refs))))
    return (
      '<w:p><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0">' +
      `<wp:extent cx="${Math.max(1, Math.round(w * EMU_PER_PX))}" cy="${Math.max(1, Math.round(h * EMU_PER_PX))}"/>` +
      `<wp:docPr id="${id}" name="Diagram ${id}"/>` +
      '<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">' +
      relIdsXml(refs) +
      '</a:graphic></wp:inline></w:drawing></w:r></w:p>'
    )
  }
  /** the paragraph keeps all it holds; only its diagram's part references move */
  const retargetDiagram = (xml: string, sized: SizedDiagram): string => {
    const refs = embedDiagram(sized)
    return xml.replace(/<(?:\w+:)?relIds\b[^>]*>/, (tag) =>
      tag.replace(
        /\b(\w+:)(dm|lo|qs|cs)="[^"]*"/g,
        (_, prefix: string, name: keyof typeof refs) => `${prefix}${name}="${refs[name]}"`,
      ),
    )
  }

  // ---- ink annotations: floating anchored pictures, re-emitted wholesale ----
  const inksByBlock = new Map<number, NewInkImage[]>()
  for (const ink of options.inks ?? []) {
    const list = inksByBlock.get(ink.blockIndex)
    if (list) list.push(ink)
    else inksByBlock.set(ink.blockIndex, [ink])
  }
  // Ink media get their own name prefix: every ink save strips + re-emits the
  // whole layer, so old word/media/aidocsink*.png parts (and their rels) are
  // dropped from the output instead of accumulating as orphans.
  let inkSeq = 1
  /** allocate media + relationship for one ink PNG, return its anchored run */
  const inkRunXml = (ink: NewInkImage): string => {
    const mediaPath = `word/media/${INK_MEDIA_PREFIX}${inkSeq++}.png`
    const rId = `rId${nextRelNum++}`
    newRels.push({
      rId,
      type: IMAGE_REL_TYPE,
      target: mediaPath.replace(/^word\//, ''),
      external: false,
    })
    newMedia.push({ path: mediaPath, base64: ink.base64 })
    usedExtensions.add('png')
    return anchoredInkRunXml(ink, rId, 9000 + inkSeq)
  }

  // ---- header / footer: overwrite the existing default part or create one ----
  const sectBlock = parsed.blocks.find((b) => b.hidden && b.originalXml?.includes('<w:sectPr'))
  const trailingSectPr = sectBlock?.originalXml ?? ''
  const relTargets = new Map<string, string>()
  if (relsXml) {
    for (const tag of relsXml.match(RELATIONSHIP_TAG) ?? []) {
      const id = RELATIONSHIP_ID.exec(tag)?.[2]
      const target = RELATIONSHIP_TARGET.exec(tag)?.[2]
      if (id && target) relTargets.set(id, target)
    }
  }
  const hfParts: Array<{ path: string; xml: string }> = []
  const hfRefTags: string[] = []
  /**
   * A copy made by Link to Previous off (`sourcePart`) is saved into a new part even when the
   * section still names its own: writing into that part would bring its old content back, or
   * change a section sharing it. The old reference is dropped before the new one goes in.
   */
  const trailingSwaps: Array<{
    kind: 'header' | 'footer'
    variant: 'default' | 'first' | 'even'
  }> = []
  const hfOverrides: string[] = []
  /** header-part rels rewritten for a picture watermark (path -> xml) */
  const hfRelsOut = new Map<string, string>()
  // the page box the watermark is fitted to must be the one this save writes
  const savedSectPr = options.section
    ? applySectionSettings(options.trailingSectPr ?? trailingSectPr, options.section)
    : (options.trailingSectPr ?? trailingSectPr)
  const sectAttr = (tag: RegExp, key: string): number | null => {
    const el = tag.exec(savedSectPr)?.[0]
    const v = el ? new RegExp(`\\sw:${key}=["'](-?\\d+)["']`).exec(el)?.[1] : undefined
    return v ? parseInt(v, 10) : null
  }
  // a section without w:pgSz is drawn on the parse's paper, so the watermark fits that one
  const pgW = sectAttr(/<w:pgSz\b[^>]*>/, 'w') ?? parsed.paper?.w ?? DEFAULT_SECTION.pageWidth
  const pgH = sectAttr(/<w:pgSz\b[^>]*>/, 'h') ?? parsed.paper?.h ?? DEFAULT_SECTION.pageHeight
  const marginBoxPt =
    pgW && pgH
      ? {
          widthPt:
            (pgW -
              (sectAttr(/<w:pgMar\b[^>]*>/, 'left') ?? 1440) -
              (sectAttr(/<w:pgMar\b[^>]*>/, 'right') ?? 1440)) /
            20,
          heightPt:
            (pgH -
              (sectAttr(/<w:pgMar\b[^>]*>/, 'top') ?? 1440) -
              (sectAttr(/<w:pgMar\b[^>]*>/, 'bottom') ?? 1440)) /
            20,
        }
      : null
  /**
   * The watermark paragraph XML for a header part: undefined = keep the part's
   * own watermark, '' = remove it, otherwise the regenerated sdt. A picture
   * watermark lands its media part and an image relationship in the part's
   * own rels; a superseded picture watermark's relationship is dropped.
   */
  const watermarkXmlFor = async (
    watermark: Watermark | null | undefined,
    partPath: string,
    originalXml: string | null,
  ): Promise<string | undefined> => {
    if (watermark === undefined) return undefined
    const relsPath = partPath.replace(/^word\/([^/]+)$/, 'word/_rels/$1.rels')
    const relsFile = zip.file(relsPath)
    let relsXml =
      hfRelsOut.get(relsPath) ??
      (await relsFile?.async('string')) ??
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>'
    let relsChanged = false
    const old = originalXml ? readPictureWatermark(originalXml) : null
    if (
      old &&
      (originalXml!.match(new RegExp(`r:id\\s*=\\s*(["'])${old.rId}\\1`, 'g')) ?? []).length === 1
    ) {
      const before = relsXml
      relsXml = relsXml.replace(relTagWithId(old.rId), '')
      relsChanged = relsXml !== before
    }
    let xml: string
    if (watermark === null) xml = ''
    else if (!isPictureWatermark(watermark)) xml = watermarkParagraphXml(watermark)
    else {
      const mediaPath = landMedia(watermark.image)
      const rId = nextFreeRelId(relsXml)
      relsXml = relsXml.replace(
        '</Relationships>',
        `<Relationship Id="${rId}" Type="${IMAGE_REL_TYPE}" Target="${mediaPath.replace(/^word\//, '')}"/></Relationships>`,
      )
      relsChanged = true
      xml = pictureWatermarkParagraphXml(watermark, rId, marginBoxPt)
    }
    if (relsChanged) hfRelsOut.set(relsPath, relsXml)
    return xml
  }
  /**
   * A new part copied from `hf.sourcePart` (Link to Previous switched off) starts from that
   * part's XML, and its rels file is copied too, so pictures and tables survive as in Word.
   */
  const copiedPart = async (hf: HeaderFooter, newPath: string) => {
    const target = hf.sourcePart ? relTargets.get(hf.sourcePart) : undefined
    const path = target ? resolveRelationshipTargetPath(docPath, target) : null
    const file = path ? zip.file(path) : null
    if (!path || !file) return { originalXml: null, info: undefined }
    const relsOf = (p: string) => p.replace(/^word\/([^/]+)$/, 'word/_rels/$1.rels')
    const rels = zip.file(relsOf(path))
    if (rels) hfRelsOut.set(relsOf(newPath), await rels.async('string'))
    return { originalXml: await file.async('string'), info: parsed.hfParts?.[hf.sourcePart!] }
  }
  /** New pictures in a header/footer: media landed once, the relationship in the part's own rels. */
  const embedHfPictures = async (hf: HeaderFooter, partPath: string): Promise<HeaderFooter> => {
    if (!hf.paras?.some((p) => p.runs.some((r) => r.image?.newImage))) return hf
    const relsPath = partPath.replace(/^word\/([^/]+)$/, 'word/_rels/$1.rels')
    let relsXml =
      hfRelsOut.get(relsPath) ??
      (await zip.file(relsPath)?.async('string')) ??
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>'
    const relFor = (image: Parameters<typeof landMedia>[0]) => {
      const rId = nextFreeRelId(relsXml)
      const target = landMedia(image).replace(/^word\//, '')
      relsXml = relsXml.replace(
        '</Relationships>',
        `<Relationship Id="${rId}" Type="${IMAGE_REL_TYPE}" Target="${target}"/></Relationships>`,
      )
      return rId
    }
    const paras = hf.paras.map((p) => ({ ...p, runs: embedInlinePictures(p.runs, relFor) }))
    hfRelsOut.set(relsPath, relsXml)
    return { ...hf, paras }
  }
  const planHeaderFooter = async (
    kind: 'header' | 'footer',
    hf: HeaderFooter | undefined,
    watermark: Watermark | null | undefined = undefined,
    hfType: 'default' | 'first' | 'even' = 'default',
  ) => {
    if (hf === undefined) return
    const rId = hfRefs(trailingSectPr, kind)[hfType]
    const target = rId ? relTargets.get(rId) : undefined
    if (target && rId && !hf.sourcePart) {
      const path = resolveRelationshipTargetPath(docPath, target)
      if (!path) return
      const file = zip.file(path)
      const originalXml = file ? await file.async('string') : null
      hf = await embedHfPictures(hf, path)
      const wmXml =
        kind === 'header' ? await watermarkXmlFor(watermark, path, originalXml) : undefined
      hfParts.push({
        path,
        xml: headerFooterPartXml(kind, hf, wmXml, originalXml, parsed.hfParts?.[rId]),
      })
    } else {
      let n = 1
      while (
        zip.file(`word/${kind}${n}.xml`) ||
        hfParts.some((p) => p.path === `word/${kind}${n}.xml`)
      )
        n++
      const filename = `${kind}${n}.xml`
      const copy = await copiedPart(hf, `word/${filename}`)
      hf = await embedHfPictures(hf, `word/${filename}`)
      const wmXml =
        kind === 'header'
          ? await watermarkXmlFor(watermark, `word/${filename}`, copy.originalXml)
          : undefined
      const partXml = headerFooterPartXml(kind, hf, wmXml, copy.originalXml, copy.info)
      const newRId = `rId${nextRelNum++}`
      newRels.push({ rId: newRId, type: HF_REL_TYPE[kind], target: filename, external: false })
      hfParts.push({ path: `word/${filename}`, xml: partXml })
      hfRefTags.push(`<w:${kind}Reference w:type="${hfType}" r:id="${newRId}"/>`)
      if (rId) trailingSwaps.push({ kind, variant: hfType })
      hfOverrides.push(
        `<Override PartName="/word/${filename}" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.${kind}+xml"/>`,
      )
    }
  }
  // without a watermark change the part keeps its own watermark
  await planHeaderFooter('header', options.header, options.watermark)
  await planHeaderFooter('footer', options.footer)
  await planHeaderFooter('header', options.headerFirst, undefined, 'first')
  await planHeaderFooter('footer', options.footerFirst, undefined, 'first')
  await planHeaderFooter('header', options.headerEven, undefined, 'even')
  await planHeaderFooter('footer', options.footerEven, undefined, 'even')

  // ---- Per-section header/footer (non-last sections): with a reference, rewrite the
  // part; without one, create a part + inject the reference ----
  const sectionRefTags = new Map<number, string[]>()
  // the unlinked references and the ones a copy's new part replaces; dropped before the
  // new references go in
  const droppedRefs = [...(options.sectionHfUnlink ?? [])]
  const unlinkSectionHf = (xml: string, docxIndex: number): string => {
    let out = xml
    for (const u of droppedRefs) {
      if (u.lastBlockIndex !== docxIndex) continue
      out = removeHfReference(out, u.kind, u.variant ?? 'default')
    }
    return out
  }
  for (const edit of options.sectionHf ?? []) {
    const block = parsed.blocks.find((b) => b.docxIndex === edit.lastBlockIndex)
    const sectPr = firstElement(block?.originalXml ?? '', 'w:sectPr')
    const variant = edit.variant ?? 'default'
    const rId = hfRefs(sectPr, edit.kind)[variant]
    const target = rId ? relTargets.get(rId) : undefined
    if (target && rId && !edit.hf.sourcePart) {
      const path = resolveRelationshipTargetPath(docPath, target)
      if (!path) continue
      const file = zip.file(path)
      const originalXml = file ? await file.async('string') : null
      const hf = await embedHfPictures(edit.hf, path)
      hfParts.push({
        path,
        xml: headerFooterPartXml(edit.kind, hf, undefined, originalXml, parsed.hfParts?.[rId]),
      })
    } else {
      let n = 1
      while (
        zip.file(`word/${edit.kind}${n}.xml`) ||
        hfParts.some((p) => p.path === `word/${edit.kind}${n}.xml`)
      )
        n++
      const filename = `${edit.kind}${n}.xml`
      const copy = await copiedPart(edit.hf, `word/${filename}`)
      const partXml = headerFooterPartXml(
        edit.kind,
        await embedHfPictures(edit.hf, `word/${filename}`),
        undefined,
        copy.originalXml,
        copy.info,
      )
      const newRId = `rId${nextRelNum++}`
      newRels.push({ rId: newRId, type: HF_REL_TYPE[edit.kind], target: filename, external: false })
      hfParts.push({ path: `word/${filename}`, xml: partXml })
      hfOverrides.push(
        `<Override PartName="/word/${filename}" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.${edit.kind}+xml"/>`,
      )
      const tags = sectionRefTags.get(edit.lastBlockIndex) ?? []
      tags.push(`<w:${edit.kind}Reference w:type="${variant}" r:id="${newRId}"/>`)
      sectionRefTags.set(edit.lastBlockIndex, tags)
      if (rId) droppedRefs.push({ lastBlockIndex: edit.lastBlockIndex, kind: edit.kind, variant })
    }
  }

  // A watermark without a header edit goes into the header the last section shows, its own or
  // the one it inherits, as the edits above leave it. No line of it is touched.
  if (options.watermark !== undefined && !options.header) {
    let rId: string | undefined
    for (const { lastBlockIndex: at, sectPrXml } of readSections(parsed).reverse()) {
      const own = sectBlock?.docxIndex === at ? savedSectPr : sectPrXml
      const made = (sectionRefTags.get(at) ?? []).join('')
      rId ??= hfRefs(unlinkSectionHf(own, at) + made, 'header').default
    }
    const target = newRels.find((r) => r.rId === rId)?.target ?? relTargets.get(rId ?? '')
    const path = target ? resolveRelationshipTargetPath(docPath, target) : null
    let part = hfParts.find((p) => p.path === path)
    const file = path ? zip.file(path) : null
    if (path && file && !part) hfParts.push((part = { path, xml: await file.async('string') }))
    if (part) {
      const wmXml = await watermarkXmlFor(options.watermark, part.path, part.xml)
      part.xml = headerFooterPartXml('header', null, wmXml, part.xml)
    } else if (options.watermark) await planHeaderFooter('header', { text: '' }, options.watermark)
  }

  // ---- numbering: append numbering definitions (create the part from the blank
  // template when missing) ----
  const numberingPath = 'word/numbering.xml'
  let numberingXmlOut: string | null = null
  let numberingIsNew = false
  let numberingRelsOut: { path: string; xml: string; isNew: boolean } | null = null
  if (
    (options.numbering?.newDefs?.length ?? 0) > 0 ||
    (options.numbering?.restartNums?.length ?? 0) > 0 ||
    (options.numbering?.levelEdits?.length ?? 0) > 0 ||
    (options.numbering?.picBullets?.length ?? 0) > 0
  ) {
    const file = zip.file(numberingPath)
    let xml = file ? await file.async('string') : null
    if (xml === null) {
      xml = BLANK_NUMBERING_XML
      numberingIsNew = true
      newRels.push({
        rId: `rId${nextRelNum++}`,
        type: NUMBERING_REL_TYPE,
        target: 'numbering.xml',
        external: false,
      })
    }
    // New abstractNum ids are assigned by the engine (the App only ever sees abstracts
    // referenced by a w:num)
    let maxAbs = -1
    for (const m of xml.matchAll(/<w:abstractNum [^>]*w:abstractNumId="(\d+)"/g)) {
      maxAbs = Math.max(maxAbs, parseInt(m[1], 10))
    }
    const absXmls: string[] = []
    const numXmls: string[] = []
    // the renderer names a not-yet-saved definition's abstractNum "pending-<numId>"
    const pendingAbs = new Map<string, string>()
    for (const def of options.numbering?.newDefs ?? []) {
      const absId = String(++maxAbs)
      pendingAbs.set(`pending-${def.numId}`, absId)
      absXmls.push(abstractNumXml(absId, def.kind, def.levels))
      numXmls.push(`<w:num w:numId="${def.numId}"><w:abstractNumId w:val="${absId}"/></w:num>`)
    }
    for (const r of options.numbering?.restartNums ?? []) {
      const absId = pendingAbs.get(r.abstractNumId) ?? r.abstractNumId
      if (absId.startsWith('pending-')) continue
      const overrides = Object.entries(r.startOverrides)
        .map(
          ([ilvl, v]) =>
            `<w:lvlOverride w:ilvl="${ilvl}"><w:startOverride w:val="${v}"/></w:lvlOverride>`,
        )
        .join('')
      numXmls.push(
        `<w:num w:numId="${r.numId}"><w:abstractNumId w:val="${absId}"/>${overrides}</w:num>`,
      )
    }
    for (const edit of options.numbering?.levelEdits ?? []) {
      if (edit.abstractNumId.startsWith('pending-')) continue
      xml = replaceAbstractNumLevel(xml, edit.abstractNumId, edit.ilvl, edit.level)
    }
    if ((options.numbering?.picBullets?.length ?? 0) > 0) {
      const relsPath = 'word/_rels/numbering.xml.rels'
      const relsFile = zip.file(relsPath)
      let relsXml = relsFile
        ? await relsFile.async('string')
        : '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>'
      let relNum = 1
      for (const m of relsXml.matchAll(RELATIONSHIP_ID_NUMBER))
        relNum = Math.max(relNum, parseInt(m[2], 10) + 1)
      const picXmls: string[] = []
      for (const pic of options.numbering?.picBullets ?? []) {
        const mediaPath = landMedia(pic)
        const rId = `rId${relNum++}`
        relsXml = relsXml.replace(
          '</Relationships>',
          `<Relationship Id="${rId}" Type="${IMAGE_REL_TYPE}" Target="${escapeXmlAttr(mediaPath.replace(/^word\//, ''))}"/></Relationships>`,
        )
        picXmls.push(numPicBulletXml(pic.id, rId))
      }
      // Schema order: numPicBullet* precedes abstractNum*
      xml = /<w:abstractNum[\s>]/.test(xml)
        ? xml.replace(/<w:abstractNum[\s>]/, (m) => picXmls.join('') + m)
        : xml.replace('</w:numbering>', `${picXmls.join('')}</w:numbering>`)
      numberingRelsOut = { path: relsPath, xml: relsXml, isNew: !relsFile }
    }
    // Schema order: abstractNum* comes before num* — insert new abstracts before the first w:num
    if (absXmls.length > 0) {
      xml = /<w:num[\s>]/.test(xml)
        ? xml.replace(/<w:num[\s>]/, (m) => absXmls.join('') + m)
        : xml.replace('</w:numbering>', () => `${absXmls.join('')}</w:numbering>`)
    }
    xml = xml.replace('</w:numbering>', `${numXmls.join('')}</w:numbering>`)
    numberingXmlOut = xml
  }

  // ---- styles: surgical upsert of word/styles.xml (create/modify styles) ----
  const stylesPath = 'word/styles.xml'
  let stylesXmlOut: string | null = null
  if ((options.styleUpserts?.length ?? 0) > 0 || options.defaultFonts !== undefined) {
    const file = zip.file(stylesPath)
    let xml = file
      ? await file.async('string')
      : '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n' +
        '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"></w:styles>'
    for (const up of options.styleUpserts ?? []) xml = upsertStyleXml(xml, up)
    stylesXmlOut = options.defaultFonts ? mergeDefaultFontsXml(xml, options.defaultFonts) : xml
  }

  // ---- comments: regenerate word/comments.xml from the full desired list ----
  const commentsPath = 'word/comments.xml'
  const commentsExtPath = 'word/commentsExtended.xml'
  let commentsXml: string | null = null
  let commentsIsNew = false
  let commentsExtXml: string | null = null
  let commentsExtIsNew = false
  if (options.comments) {
    // Ensure every comment has a paraId (the commentsExtended link key; old comments
    // carry theirs in the original bytes)
    let paraSeq = 1
    const withParaIds = options.comments.map((c) =>
      c.paraId
        ? c
        : {
            ...c,
            paraId: (0x10000000 + paraSeq++ * 0x1111 + parseInt(c.id, 10))
              .toString(16)
              .toUpperCase()
              .padStart(8, '0'),
          },
    )
    const commentsFile = zip.file(commentsPath)
    commentsXml = buildCommentsXml(
      withParaIds,
      commentsFile ? await commentsFile.async('string') : null,
    )
    if (!zip.file(commentsPath)) {
      commentsIsNew = true
      newRels.push({
        rId: `rId${nextRelNum++}`,
        type: COMMENTS_REL_TYPE,
        target: 'comments.xml',
        external: false,
      })
    }
    // Regenerate commentsExtended.xml in step when replies/resolved flags exist, or the
    // part already exists
    const needExt =
      zip.file(commentsExtPath) !== null ||
      withParaIds.some((c) => c.parentId !== undefined || c.done !== undefined)
    if (needExt) {
      commentsExtXml = buildCommentsExtendedXml(withParaIds)
      if (!zip.file(commentsExtPath)) {
        commentsExtIsNew = true
        newRels.push({
          rId: `rId${nextRelNum++}`,
          type: COMMENTS_EXT_REL_TYPE,
          target: 'commentsExtended.xml',
          external: false,
        })
      }
    }
  }

  // ---- footnotes / endnotes: regenerate the part from the full desired list (built
  // once the body is final: the ids follow the references there) ----
  const notesParts: Array<{ path: string; xml: string; isNew: boolean; kind: NoteKind }> = []
  const notePlans: Array<{ kind: NoteKind; notes: NoteInfo[]; originalXml: string | null }> = []
  const planNotes = async (kind: NoteKind, notes: NoteInfo[] | undefined) => {
    if (!notes) return
    const path = NOTE_PART_PATH[kind]
    const file = zip.file(path)
    const originalXml = file ? await file.async('string') : null
    notePlans.push({ kind, notes, originalXml })
    if (!file) {
      newRels.push({
        rId: `rId${nextRelNum++}`,
        type: NOTE_REL_TYPE[kind],
        target: path.replace(/^word\//, ''),
        external: false,
      })
    }
  }
  await planNotes('footnote', options.footnotes)
  await planNotes('endnote', options.endnotes)

  // ---- bibliography sources: the b:Sources customXml part ----
  let sourcesPart: { path: string; propsPath: string; xml: string; isNew: boolean } | null = null
  if (options.sources) {
    const existing = await findSourcesPart(zip)
    const xml = buildSourcesXml(
      options.sources,
      existing ? await zip.file(existing)!.async('string') : null,
    )
    if (existing) {
      const n = /item(\d+)\.xml$/.exec(existing)?.[1] ?? '1'
      sourcesPart = { path: existing, propsPath: `customXml/itemProps${n}.xml`, xml, isNew: false }
    } else {
      let n = 1
      while (zip.file(`customXml/item${n}.xml`)) n++
      sourcesPart = {
        path: `customXml/item${n}.xml`,
        propsPath: `customXml/itemProps${n}.xml`,
        xml,
        isNew: true,
      }
      newRels.push({
        rId: `rId${nextRelNum++}`,
        type: CUSTOM_XML_REL_TYPE,
        target: `../customXml/item${n}.xml`,
        external: false,
      })
    }
  }

  // ---- theme fonts / colors: patch or create word/theme/theme1.xml ----
  let themePart: { xml: string; isNew: boolean } | null = null
  if (options.themeFonts || options.themeColors) {
    const themeFile = zip.file(THEME_PART_PATH)
    if (themeFile) {
      let xml = await themeFile.async('string')
      if (options.themeFonts) xml = applyThemeFonts(xml, options.themeFonts)
      if (options.themeColors) xml = applyThemeColors(xml, options.themeColors)
      themePart = { xml, isNew: false }
    } else {
      themePart = {
        xml: buildThemeXml(
          options.themeFonts ?? { major: 'Calibri Light', minor: 'Calibri', eastAsia: '' },
          options.themeColors ?? {},
        ),
        isNew: true,
      }
      newRels.push({
        rId: `rId${nextRelNum++}`,
        type: THEME_REL_TYPE,
        target: 'theme/theme1.xml',
        external: false,
      })
    }
  }

  const retainedIndexes = new Set<number>()
  for (const block of finalBlocks) {
    if (block.kind === 'original') retainedIndexes.add(block.docxIndex)
    else if (
      (block.kind === 'xml' || block.kind === 'generated' || block.kind === 'table') &&
      block.docxIndex !== undefined
    ) {
      retainedIndexes.add(block.docxIndex)
    }
  }
  for (const block of parsed.blocks) {
    if (block.hidden && block.docxIndex !== null) retainedIndexes.add(block.docxIndex)
  }
  // an sdt shell is re-emitted from its raw openXml/closeXml bytes, so opaque
  // markup inside the shell (a comment in w:sdtPr) is already carried along
  const sdtShellByIndex = new Map<number, SdtShell>()
  for (const block of parsed.blocks) {
    if (block.sdtShell && block.docxIndex !== null)
      sdtShellByIndex.set(block.docxIndex, block.sdtShell)
  }
  const insideSdtShell = (index: number, region: { start: number; end: number }): boolean => {
    const shell = sdtShellByIndex.get(index)
    const element = elements[index]
    if (!shell || !element) return false
    return (
      region.end <= element.start + shell.openXml.length ||
      region.start >= element.end - shell.closeXml.length
    )
  }
  const opaqueBefore = new Map<number, string[]>()
  const opaqueAfter = new Map<number, string[]>()
  const nestedOpaque = new Map<number, string[]>()
  const detachedOpaque: string[] = []
  for (const region of opaqueRegions) {
    if (region.start < bodyContentStart || region.end > bodyContentEnd) continue
    const containingIndex = elements.findIndex(
      (element) => region.start >= element.start && region.end <= element.end,
    )
    const xml = documentXml.slice(region.start, region.end)
    if (containingIndex !== -1) {
      if (insideSdtShell(containingIndex, region)) continue
      if (retainedIndexes.has(containingIndex)) {
        const regions = nestedOpaque.get(containingIndex) ?? []
        regions.push(xml)
        nestedOpaque.set(containingIndex, regions)
      } else {
        detachedOpaque.push(xml)
      }
      continue
    }
    let afterIndex = -1
    let beforeIndex = -1
    for (let index = 0; index < elements.length; index++) {
      if (elements[index].end <= region.start) afterIndex = index
      if (elements[index].start >= region.end) {
        beforeIndex = index
        break
      }
    }
    if (afterIndex !== -1 && retainedIndexes.has(afterIndex)) {
      const regions = opaqueAfter.get(afterIndex) ?? []
      regions.push(xml)
      opaqueAfter.set(afterIndex, regions)
    } else if (beforeIndex !== -1 && retainedIndexes.has(beforeIndex)) {
      const regions = opaqueBefore.get(beforeIndex) ?? []
      regions.push(xml)
      opaqueBefore.set(beforeIndex, regions)
    } else {
      detachedOpaque.push(xml)
    }
  }

  const parts: string[] = [...detachedOpaque]
  const keepParaId = paraIdKeeper(documentXml, elements, finalBlocks)
  // comments some paragraph's runs write (one split by Enter goes with the runs, not twice)
  const carriedComments = new Set(
    finalBlocks.flatMap((fb) =>
      fb.kind === 'generated' ? fb.block.runs.flatMap((r) => r.commentIds ?? []) : [],
    ),
  )
  for (let i = 0; i < finalBlocks.length; i++) {
    const fb = finalBlocks[i]
    let xml: string
    let fbDocxIndex: number | undefined
    if (fb.kind === 'original') {
      const el = elements[fb.docxIndex]
      if (!el) throw new Error(`invalid docxIndex ${fb.docxIndex}`)
      xml = documentXml.slice(el.start, el.end)
      fbDocxIndex = fb.docxIndex
    } else if (fb.kind === 'generated') {
      if (fb.docxIndex !== undefined) fbDocxIndex = fb.docxIndex
      // the original paragraph's bookmarks, the comment markers and resultless fields the
      // rewrite lost keep their ids and places at its ends, so one that ends in another
      // paragraph stays paired; only a bookmark name new to it is written anew
      const el = fb.docxIndex !== undefined ? elements[fb.docxIndex] : undefined
      const whole = el ? documentXml.slice(el.start, el.end) : ''
      // a paragraph in a content control: its own markup, inside the control's shell
      const shell = fb.docxIndex !== undefined ? sdtShellByIndex.get(fb.docxIndex) : undefined
      const original =
        shell && whole.startsWith(shell.openXml) && whole.endsWith(shell.closeXml)
          ? whole.slice(shell.openXml.length, whole.length - shell.closeXml.length)
          : whole
      const isPara = /^<w:p[\s>]/.test(original)
      const names = new Set([...(fb.block.bookmarks ?? []), ...(fb.block.hiddenBookmarks ?? [])])
      const marks = isPara
        ? bookmarkMarkers(original, (n) => names.has(n))
        : { starts: '', ends: '', names: new Set<string>() }
      const fresh = (list?: string[]) => list?.filter((n) => !marks.names.has(n))
      xml = generateParagraphXml(
        {
          ...fb.block,
          bookmarks: fresh(fb.block.bookmarks),
          hiddenBookmarks: fresh(fb.block.hiddenBookmarks),
          runs: embedInlinePictures(fb.block.runs),
        },
        genCtx,
      )
      const lost = isPara
        ? lostMarkers(original, commentKeys(xml), carriedComments)
        : { starts: '', ends: '' }
      xml = keepParaId(
        withMarkers(xml, {
          ...lost,
          starts: marks.starts + lost.starts,
          ends: marks.ends + lost.ends,
        }),
        fb.docxIndex,
      )
    } else if (fb.kind === 'table') {
      fbDocxIndex = fb.docxIndex
      xml = keepParaId(
        generateTableModelXml(embedTablePictures(fb.table), fb.originalXml),
        fb.docxIndex,
      )
    } else if (fb.kind === 'xml') {
      xml = keepParaId(fb.xml, fb.docxIndex)
      fbDocxIndex = fb.docxIndex
      if (fb.replaceImage) {
        const { svg, rId, ...raster } = fb.replaceImage
        const to = embedImageMedia(raster)
        const svgTo = svg ? embedImageMedia({ base64: svg, mime: 'image/svg+xml' }) : undefined
        xml = onPicture(xml, rId, (run) => retargetImageBlip(run, to, svgTo))
      }
      for (const { xml: drawing, image } of fb.retarget ?? [])
        xml = xml.replace(drawing, () => retargetImageBlip(drawing, embedImageMedia(image)))
      if (fb.replaceDiagram) xml = retargetDiagram(xml, fb.replaceDiagram)
    } else if (fb.kind === 'chart') {
      xml = await embedChart(fb.chart, fb.extentPx)
    } else if (fb.kind === 'diagram') {
      xml = newDiagramXml(fb)
    } else if (fb.kind === 'images') {
      xml = embedImages(fb.images)
    } else {
      xml = embedImage(fb.image)
    }
    // Inject newly created per-section header/footer references into the section's sectPr
    // (the reference must be the first sectPr child)
    const refTags = fbDocxIndex !== undefined ? sectionRefTags.get(fbDocxIndex) : undefined
    if (fbDocxIndex !== undefined) xml = unlinkSectionHf(xml, fbDocxIndex)
    if (refTags && refTags.length > 0) {
      xml = injectIntoSectPr(xml, refTags.join(''))
    }
    // The ink list is authoritative: old aidocs-ink runs go away, the desired
    // set is re-injected at its (possibly new) anchor paragraphs.
    if (options.inks !== undefined) xml = stripInkRuns(xml)
    // check anchor viability BEFORE allocating media, so a non-paragraph
    // anchor doesn't leave orphan relationship/media entries behind
    const blockInks = inksByBlock.get(i)
    if (blockInks && /^<w:p[\s/>]/.test(xml)) {
      const injected = injectInkRunsIntoParagraph(xml, blockInks.map(inkRunXml).join(''))
      if (injected !== null) xml = injected
    }
    if (fb.revision) {
      // patched original bytes may still carry the content control's open (or close)
      // tags: the revision goes on the paragraph inside them, never around them
      const split = splitSdtShell(xml)
      const single = splitXmlChildren(split.inner).length === 1
      const { head, inner, tail } = single ? split : { head: '', inner: xml, tail: '' }
      if (
        !new RegExp(`^<w:${fb.revision.kind}(?:\\s|>)`).test(inner) &&
        (fb.revision.over || !readParagraphRevision(inner))
      ) {
        // a revision without an id (a new tracked block) takes a fresh one: ids are unique,
        // also beside the ids the block's runs kept from the model
        for (const m of inner.matchAll(/\bw:id\s*=\s*["'](\d{1,9})["']/g))
          raiseRevisionIds(Number(m[1]))
        const revision = { ...fb.revision, id: fb.revision.id ?? nextRevisionId() }
        const attrs =
          ` w:id="${escapeXmlAttr(revision.id)}"` +
          ` w:author="${escapeXmlAttr(revision.author)}"` +
          (revision.date ? ` w:date="${escapeXmlAttr(revision.date)}"` : '')
        // a paragraph or table is written Word's way (its runs, paragraph marks and rows
        // marked); other blocks keep the block-level wrapper
        const marked = (block: string, mark: BlockRevisionMark) =>
          paragraphRevisionXml(block, mark, nextRevisionId) ??
          (/^<w:tbl[\s>]/.test(block) ? tableRevisionXml(block, mark, nextRevisionId) : null)
        const { over } = revision
        const under = over
          ? (marked(inner, { ...over, id: over.id ?? nextRevisionId() }) ?? inner)
          : inner
        xml =
          head +
          (marked(under, revision) ?? `<w:${revision.kind}${attrs}>${inner}</w:${revision.kind}>`) +
          tail
      }
    }
    // Paragraph revisions belong inside the content control, on the paragraph's runs and mark.
    const shell =
      fb.kind === 'generated' ? fb.block.sdtShell : fb.kind === 'table' ? fb.sdtShell : undefined
    if (shell) xml = shell.openXml + xml + shell.closeXml
    if (fb.kind !== 'original') xml = unranged(xml)
    if (fbDocxIndex !== undefined && fb.kind !== 'original') {
      // a block patched from its original bytes still holds its comments
      const nested = (nestedOpaque.get(fbDocxIndex) ?? []).filter((c) => !xml.includes(c)).join('')
      if (nested) xml = insertBeforeClosingTag(xml, nested)
    }
    if (fbDocxIndex !== undefined) {
      const leadingOpaque = (opaqueBefore.get(fbDocxIndex) ?? []).join('')
      const trailingOpaque = (opaqueAfter.get(fbDocxIndex) ?? []).join('')
      if (leadingOpaque || trailingOpaque) xml = leadingOpaque + xml + trailingOpaque
    }
    parts.push(xml)
  }
  // Trailing hidden elements (w:sectPr) always keep their original bytes and position,
  // unless the editor changed the page setup.
  for (const block of parsed.blocks) {
    if (block.hidden && block.docxIndex !== null) {
      const el = elements[block.docxIndex]
      let xml = documentXml.slice(el.start, el.end)
      if (xml.includes('<w:sectPr')) {
        if (options.trailingSectPr) xml = options.trailingSectPr
        if (options.section) xml = applySectionSettings(xml, options.section)
        if (options.sectionStartType) xml = applySectionStartType(xml, options.sectionStartType)
        if (options.pgNumType)
          xml = applyPageNumType(xml, options.pgNumType.fmt, options.pgNumType.start)
        if (options.titlePg !== undefined) xml = applyTitlePg(xml, options.titlePg)
        xml = unlinkSectionHf(xml, block.docxIndex)
        for (const swap of trailingSwaps) xml = removeHfReference(xml, swap.kind, swap.variant)
        // headerReference/footerReference must be the first sectPr children
        if (hfRefTags.length > 0) {
          xml = injectIntoSectPr(xml, hfRefTags.join(''))
        }
      }
      const index = block.docxIndex
      if (index !== null) {
        const leadingOpaque = (opaqueBefore.get(index) ?? []).join('')
        const trailingOpaque = (opaqueAfter.get(index) ?? []).join('')
        if (leadingOpaque || trailingOpaque) xml = leadingOpaque + xml + trailingOpaque
      }
      parts.push(xml)
    }
  }

  let newDocumentXml =
    documentXml.slice(0, bodyContentStart) +
    balanceFieldChars(parts.join('')) +
    documentXml.slice(bodyContentEnd)
  const passParts = new Map<string, string>()
  if (options.documentPass)
    newDocumentXml = await options.documentPass(newDocumentXml, {
      read: async (path) => passParts.get(path) ?? zip.file(path)?.async('string'),
      names: Object.keys(zip.files),
      base: documentXml,
      // a part another option writes is not the pass's
      write: (path, xml) =>
        path !== sourcesPart?.path &&
        options.partXml?.[path] === undefined &&
        !!passParts.set(path, xml),
    })

  // every ref-less body sectPr picks up the new header/footer references
  // (the trailing sectPr already received them above and is skipped by the
  // lookahead; sections that carry their own references keep them)
  if (options.hfAllSections && hfRefTags.length > 0) {
    newDocumentXml = newDocumentXml.replace(
      /(<w:sectPr(?:\s[^>]*)?>)(?!<w:headerReference|<w:footerReference)/g,
      `$1${hfRefTags.join('')}`,
    )
  }

  newDocumentXml = oneMarkerPerComment(newDocumentXml)
  if (options.comments !== undefined) {
    newDocumentXml = removeDeletedCommentMarkers(
      newDocumentXml,
      new Set(options.comments.map((comment) => comment.id)),
    )
  }

  // editor-generated formulas, links and pictures need their namespaces on the document
  // root; docx produced by non-Word generators may not declare them, and Word refuses a
  // part with an unbound prefix
  for (const [prefix, uri, used] of [
    ['m', 'http://schemas.openxmlformats.org/officeDocument/2006/math', '<m:'],
    ['r', 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', ' r:'],
    ['wp', 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing', '<wp:'],
  ] as const) {
    if (
      newDocumentXml.includes(used) &&
      !new RegExp(`<w:document[^>]*xmlns:${prefix}=`).test(newDocumentXml)
    )
      newDocumentXml = newDocumentXml.replace(
        /<w:document /,
        `<w:document xmlns:${prefix}="${uri}" `,
      )
  }

  if (options.pageColor !== undefined) {
    newDocumentXml = applyPageColor(newDocumentXml, options.pageColor)
  }

  // every body paragraph has an id once the body is written, as after Word's first save; the
  // ids of paragraphs this save removed are not given again (an agent may still hold them);
  // Word wants an id once in the whole file, so the headers' and footers' count too
  const storyXml = await Promise.all(
    zip.file(/^word\/(?:header|footer)\d*\.xml$/).map((file) => file.async('string')),
  )
  newDocumentXml = await assignParaIds(newDocumentXml, [
    ...(options.comments ?? parsed.comments).flatMap((c) => (c.paraId ? [c.paraId] : [])),
    ...[documentXml, ...storyXml, ...hfParts.map((p) => p.xml)].flatMap((xml) =>
      [...xml.matchAll(/\sw14:paraId="([0-9A-Fa-f]{8})"/g)].map((m) => m[1]!),
    ),
  ])

  // note ids follow the references (LibreOffice pairs by id rank), and a part whose notes
  // did not change keeps its bytes (docs/spec/docs-source-roundtrip.md, Writer hygiene)
  for (const { kind, notes, originalXml } of notePlans) {
    const newIds = noteIdsInReferenceOrder(kind, notes, newDocumentXml, originalXml)
    if (newIds) newDocumentXml = renumberNoteReferences(newDocumentXml, kind, newIds)
    else if (originalXml !== null && notesUnchanged(kind, notes, originalXml)) continue
    notesParts.push({
      path: NOTE_PART_PATH[kind],
      xml: buildNotesXml(kind, notes, originalXml, newIds),
      isNew: originalXml === null,
      kind,
    })
  }

  const settingsPath = 'word/settings.xml'
  let settingsXml: string | null = null
  let settingsIsNew = false
  if (
    options.pageColor ||
    options.protection !== undefined ||
    options.writeProtection !== undefined ||
    options.removePersonalInfo !== undefined ||
    options.evenAndOddHeaders !== undefined ||
    options.mirrorMargins !== undefined
  ) {
    const file = zip.file(settingsPath)
    let xml: string
    let touched = false
    if (file) {
      xml = await file.async('string')
    } else {
      xml =
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
        '<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"></w:settings>'
      settingsIsNew = true
      touched = true
      newRels.push({
        rId: `rId${nextRelNum++}`,
        type: SETTINGS_REL_TYPE,
        target: 'settings.xml',
        external: false,
      })
    }
    // Word only renders w:background when settings.xml opts in.
    if (options.pageColor && !xml.includes('<w:displayBackgroundShape')) {
      xml = insertSettingsChild(xml, 'displayBackgroundShape', '<w:displayBackgroundShape/>')
      touched = true
    }
    // Each apply* places its element at its CT_Settings position, so the order
    // these run in does not matter: the part comes out in schema sequence
    // whatever combination of options the save carried.
    if (options.protection !== undefined) {
      xml = applyProtection(xml, options.protection)
      touched = true
    }
    if (options.removePersonalInfo !== undefined) {
      xml = applyRemovePersonalInfo(xml, options.removePersonalInfo)
      touched = true
    }
    if (options.writeProtection !== undefined) {
      xml = applyWriteProtection(xml, options.writeProtection)
      touched = true
    }
    if (options.evenAndOddHeaders !== undefined) {
      xml = applyEvenAndOddHeaders(xml, options.evenAndOddHeaders)
      touched = true
    }
    if (options.mirrorMargins !== undefined) {
      xml = applySettingsFlag(xml, 'w:mirrorMargins', options.mirrorMargins)
      touched = true
    }
    if (touched) settingsXml = xml
  }

  let relsChanged = false
  if (newRels.length > 0 && relsXml) {
    const inserts = newRels
      .map(
        (r) =>
          `<Relationship Id="${escapeXmlAttr(r.rId)}" Type="${r.type}" Target="${escapeXmlAttr(r.target)}"${r.external ? ' TargetMode="External"' : ''}/>`,
      )
      .join('')
    relsXml = relsXml.replace('</Relationships>', () => `${inserts}</Relationships>`)
    relsChanged = true
  }

  const contentTypesPath = '[Content_Types].xml'
  let contentTypesXml: string | null = null
  const hasNewParts =
    usedExtensions.size > 0 ||
    hfOverrides.length > 0 ||
    newChartParts.length > 0 ||
    newChartWorkbooks.length > 0 ||
    newDiagramParts.length > 0 ||
    settingsIsNew ||
    commentsIsNew ||
    commentsExtIsNew ||
    numberingIsNew ||
    notesParts.some((p) => p.isNew) ||
    sourcesPart?.isNew ||
    themePart?.isNew ||
    customPropertiesIsNew
  if (hasNewParts) {
    const file = zip.file(contentTypesPath)
    if (file) {
      contentTypesXml = await file.async('string')
      const addOverride = (partName: string, contentType: string) => {
        if (!contentTypesXml!.includes(`PartName="${partName}"`)) {
          contentTypesXml = contentTypesXml!.replace(
            '</Types>',
            `<Override PartName="${partName}" ContentType="${contentType}"/></Types>`,
          )
        }
      }
      for (const ext of usedExtensions) {
        if (!new RegExp(`Extension="${ext}"`).test(contentTypesXml)) {
          const mime =
            (Object.keys(IMAGE_EXT) as (keyof typeof IMAGE_EXT)[]).find(
              (type) => IMAGE_EXT[type] === ext,
            ) ?? 'image/jpeg'
          contentTypesXml = contentTypesXml.replace(
            '</Types>',
            `<Default Extension="${ext}" ContentType="${mime}"/></Types>`,
          )
        }
      }
      for (const override of hfOverrides) {
        const partName = /PartName="([^"]+)"/.exec(override)?.[1] ?? ''
        if (!contentTypesXml.includes(`PartName="${partName}"`)) {
          contentTypesXml = contentTypesXml.replace('</Types>', `${override}</Types>`)
        }
      }
      if (commentsIsNew) {
        addOverride(
          '/word/comments.xml',
          'application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml',
        )
      }
      if (commentsExtIsNew) {
        addOverride(
          '/word/commentsExtended.xml',
          'application/vnd.openxmlformats-officedocument.wordprocessingml.commentsExtended+xml',
        )
      }
      if (settingsIsNew) {
        addOverride(
          '/word/settings.xml',
          'application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml',
        )
      }
      if (numberingIsNew) {
        addOverride(
          '/word/numbering.xml',
          'application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml',
        )
      }
      for (const part of newChartParts) addOverride(`/${part.path}`, CHART_CONTENT_TYPE)
      for (const wb of newChartWorkbooks) addOverride(`/${wb.xlsxPath}`, XLSX_CONTENT_TYPE)
      for (const part of newDiagramParts) if (part.type) addOverride(`/${part.path}`, part.type)
      for (const part of notesParts) {
        if (part.isNew) addOverride(`/${part.path}`, NOTE_CONTENT_TYPE[part.kind])
      }
      if (sourcesPart?.isNew) {
        addOverride(
          `/${sourcesPart.propsPath}`,
          'application/vnd.openxmlformats-officedocument.customXmlProperties+xml',
        )
      }
      if (themePart?.isNew) addOverride(`/${THEME_PART_PATH}`, THEME_CONTENT_TYPE)
      if (customPropertiesIsNew) {
        addOverride(`/${CUSTOM_PROPERTIES_PATH}`, CUSTOM_PROPERTIES_CONTENT_TYPE)
      }
    }
  }

  const coreEntry = zip.file(CORE_PROPS_PATH)
  const coreXmlOut = coreEntry
    ? patchCoreProps(
        passParts.get(CORE_PROPS_PATH) ?? (await coreEntry.async('string')),
        options.savedAt,
      )
    : null

  const out = new JSZip()
  for (const [name, entry] of Object.entries(zip.files)) {
    if (entry.dir) {
      out.folder(name)
      continue
    }
    const hfPart = hfParts.find((p) => p.path === name)
    if (name === docPath) {
      out.file(name, newDocumentXml, { date: entry.date })
    } else if (hfPart) {
      out.file(name, hfPart.xml, { date: entry.date })
    } else if (hfRelsOut.has(name)) {
      out.file(name, hfRelsOut.get(name)!, { date: entry.date })
    } else if (name === relsPath && relsChanged && relsXml) {
      out.file(name, relsXml, { date: entry.date })
    } else if (name === contentTypesPath && contentTypesXml !== null) {
      out.file(name, contentTypesXml, { date: entry.date })
    } else if (name === rootRelsPath && rootRelsXml !== null) {
      out.file(name, rootRelsXml, { date: entry.date })
    } else if (name === settingsPath && settingsXml !== null) {
      out.file(name, settingsXml, { date: entry.date })
    } else if (name === commentsPath && commentsXml !== null) {
      out.file(name, commentsXml, { date: entry.date })
    } else if (name === commentsExtPath && commentsExtXml !== null) {
      out.file(name, commentsExtXml, { date: entry.date })
    } else if (name === numberingPath && numberingXmlOut !== null) {
      out.file(name, numberingXmlOut, { date: entry.date })
    } else if (numberingRelsOut && name === numberingRelsOut.path) {
      out.file(name, numberingRelsOut.xml, { date: entry.date })
    } else if (name === stylesPath && stylesXmlOut !== null) {
      out.file(name, stylesXmlOut, { date: entry.date })
    } else if (notesParts.some((p) => p.path === name)) {
      out.file(name, notesParts.find((p) => p.path === name)!.xml, { date: entry.date })
    } else if (sourcesPart && name === sourcesPart.path) {
      out.file(name, sourcesPart.xml, { date: entry.date })
    } else if (themePart && name === THEME_PART_PATH) {
      out.file(name, themePart.xml, { date: entry.date })
    } else if (name === CUSTOM_PROPERTIES_PATH && customPropertiesXml !== null) {
      out.file(name, customPropertiesXml, { date: entry.date })
    } else if (name === CORE_PROPS_PATH && coreXmlOut !== null) {
      out.file(name, coreXmlOut, { date: entry.date })
    } else if (passParts.has(name)) {
      out.file(name, passParts.get(name)!, { date: entry.date })
    } else if (options.partXml && options.partXml[name] !== undefined) {
      out.file(name, options.partXml[name], { date: entry.date })
    } else if (options.partBinary && options.partBinary[name] !== undefined) {
      out.file(name, options.partBinary[name], { base64: true, date: entry.date })
    } else {
      out.file(name, await entry.async('uint8array'), { date: entry.date })
    }
  }
  for (const media of newMedia) {
    out.file(media.path, media.base64, { base64: true })
  }
  for (const part of hfParts) {
    if (!zip.file(part.path)) out.file(part.path, part.xml)
  }
  for (const [path, xml] of hfRelsOut) {
    if (!zip.file(path)) out.file(path, xml)
  }
  if (relsChanged && relsXml && !zip.file(relsPath)) {
    out.file(relsPath, relsXml)
  }
  if (commentsIsNew && commentsXml !== null) {
    out.file(commentsPath, commentsXml)
  }
  if (commentsExtIsNew && commentsExtXml !== null) {
    out.file(commentsExtPath, commentsExtXml)
  }
  if (numberingIsNew && numberingXmlOut !== null) {
    out.file(numberingPath, numberingXmlOut)
  }
  if (numberingRelsOut?.isNew) {
    out.file(numberingRelsOut.path, numberingRelsOut.xml)
  }
  if (stylesXmlOut !== null && !zip.file(stylesPath)) {
    out.file(stylesPath, stylesXmlOut)
  }
  if (settingsIsNew && settingsXml !== null) {
    out.file(settingsPath, settingsXml)
  }
  for (const part of newChartParts) {
    out.file(part.path, part.xml)
  }
  for (const part of newDiagramParts) out.file(part.path, part.xml)
  for (const wb of newChartWorkbooks) {
    if (!zip.file(wb.relsPath)) {
      out.file(wb.relsPath, wb.relsXml)
    }
    out.file(wb.xlsxPath, wb.base64, { base64: true })
  }
  for (const part of notesParts) {
    if (part.isNew) out.file(part.path, part.xml)
  }
  if (sourcesPart?.isNew) {
    out.file(sourcesPart.path, sourcesPart.xml)
    out.file(sourcesPart.propsPath, buildSourcesItemPropsXml())
    const relsName = sourcesPart.path.replace(/^customXml\//, '').replace(/\.xml$/, '')
    out.file(
      `customXml/_rels/${relsName}.xml.rels`,
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/customXmlProps" Target="${sourcesPart.propsPath.replace(/^customXml\//, '')}"/>` +
        '</Relationships>',
    )
  }
  if (themePart?.isNew) {
    out.file(THEME_PART_PATH, themePart.xml)
  }
  if (customPropertiesIsNew && customPropertiesXml !== null) {
    out.file(CUSTOM_PROPERTIES_PATH, customPropertiesXml)
  }
  await cleanupDocxOwnedResources(out, docPath)
  if (scrubPersonalInfo) await scrubPersonalMetadata(out)
  const { dropOldContent } = await import('@gladoffice/ooxml-repair/old-content')
  await dropOldContent(
    {
      read: async (name) => out.file(name)?.async('string'),
      write: (name, xml) => void out.file(name, xml),
      remove: async (name) => void out.remove(name),
    },
    'docx',
  )
  return out.generateAsync({
    type: 'uint8array',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  })
}

function insertBeforeClosingTag(xml: string, content: string): string {
  const close = xml.lastIndexOf('</')
  return close === -1 ? xml + content : xml.slice(0, close) + content + xml.slice(close)
}

/**
 * A comment-list edit is authoritative. Remove body markers for ids no longer
 * present even when their paragraphs were copied through as original XML.
 */
function opaqueMarkupEnd(xml: string, start: number): number | null {
  if (xml.startsWith('<!--', start)) {
    const at = xml.indexOf('-->', start + 4)
    return at === -1 ? xml.length : at + 3
  }
  if (xml.startsWith('<![CDATA[', start)) {
    const at = xml.indexOf(']]>', start + 9)
    return at === -1 ? xml.length : at + 3
  }
  if (xml.startsWith('<?', start)) {
    const at = xml.indexOf('?>', start + 2)
    return at === -1 ? xml.length : at + 2
  }
  if (!xml.startsWith('<!', start)) return null
  let quote = ''
  let subsetDepth = 0
  for (let index = start + 2; index < xml.length; index += 1) {
    const character = xml[index]
    if (quote) {
      if (character === quote) quote = ''
    } else if (character === '"' || character === "'") {
      quote = character
    } else if (character === '[') {
      subsetDepth += 1
    } else if (character === ']') {
      subsetDepth = Math.max(0, subsetDepth - 1)
    } else if (character === '>' && subsetDepth === 0) {
      return index + 1
    }
  }
  return xml.length
}

function xmlTagEnd(xml: string, start: number): number {
  let quote = ''
  for (let index = start + 1; index < xml.length; index += 1) {
    const character = xml[index]
    if (quote) {
      if (character === quote) quote = ''
    } else if (character === '"' || character === "'") {
      quote = character
    } else if (character === '>') {
      return index + 1
    }
  }
  return xml.length
}

/** a comment's first start and last end and reference: Enter inside its text writes its
 * markers in both halves */
function oneMarkerPerComment(xml: string): string {
  // a text box's VML fallback repeats its markers for readers that take that branch
  const fallbacks = [...xml.matchAll(/<mc:Fallback\b[\s\S]*?<\/mc:Fallback>/g)]
  const all = [...xml.matchAll(COMMENT_MARKER_RE)].filter(
    (m) => !fallbacks.some((f) => m.index > f.index && m.index < f.index + f[0].length),
  )
  const keyOf = (m: RegExpMatchArray) => `${m[1] ?? m[2]}:${/\bw:id=(["'])(.*?)\1/.exec(m[0])?.[2]}`
  // the first start, the last end and reference of each comment
  const kept = new Map<string, number>()
  all.forEach((m, i) => {
    if (!m[1]?.startsWith('Start') || !kept.has(keyOf(m))) kept.set(keyOf(m), i)
  })
  // a range missing one of its ends (paragraphs joined) goes; its reference stays
  const unpaired = (key: string) =>
    !key.startsWith('Reference') &&
    !kept.has(key.replace(/^(Start|End)/, (k) => (k === 'Start' ? 'End' : 'Start')))
  let out = ''
  let cursor = 0
  all.forEach((m, i) => {
    if (kept.get(keyOf(m)) === i && !unpaired(keyOf(m))) return
    out += xml.slice(cursor, m.index)
    cursor = m.index + m[0].length
  })
  return cursor ? out + xml.slice(cursor) : xml
}

function removeDeletedCommentMarkers(xml: string, liveIds: Set<string>): string {
  let out = ''
  let cursor = 0
  while (cursor < xml.length) {
    const start = xml.indexOf('<', cursor)
    if (start === -1) return out + xml.slice(cursor)
    out += xml.slice(cursor, start)
    const opaqueEnd = opaqueMarkupEnd(xml, start)
    if (opaqueEnd !== null) {
      out += xml.slice(start, opaqueEnd)
      cursor = opaqueEnd
      continue
    }
    const end = xmlTagEnd(xml, start)
    const tag = xml.slice(start, end)
    const match = /^<w:(commentRangeStart|commentRangeEnd|commentReference)\b/.exec(tag)
    const id = /\bw:id\s*=\s*(?:"([^"]*)"|'([^']*)')/.exec(tag)
    if (match && id && !liveIds.has(id[1] ?? id[2])) {
      const name = match[1]!
      if (tag.endsWith('/>')) {
        cursor = end
        continue
      }
      const close = new RegExp(`^\\s*</w:${name}\\s*>`).exec(xml.slice(end))
      if (close) {
        cursor = end + close[0].length
        continue
      }
    }
    out += tag
    cursor = end
  }
  return out
}

/**
 * Standalone header/footer part: one centered paragraph, optional PAGE field.
 * PAGE_MARK in the text marks where the page number goes; a user-typed '#'
 * still counts when no PAGE_MARK exists (e.g. "- # -"). Headers additionally
 * carry the page watermark shape when one is set.
 */
/** Add the namespaces a VML watermark needs to the original part's root tag (existing ones untouched) */
function withWatermarkNs(openTag: string): string {
  let out = openTag
  for (const ns of [
    'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"',
    'xmlns:v="urn:schemas-microsoft-com:vml"',
    'xmlns:o="urn:schemas-microsoft-com:office:office"',
    'xmlns:w10="urn:schemas-microsoft-com:office:word"',
  ]) {
    if (!out.includes(ns.split('=')[0] + '=')) out = out.replace(/>$/, ` ${ns}>`)
  }
  return out
}

function hfBoxesByIndex(paras: HfParagraph[]): Map<number, HfParagraph[]> {
  const boxes = new Map<number, HfParagraph[]>()
  for (const para of paras) {
    if (para.txbxIndex === undefined) continue
    const group = boxes.get(para.txbxIndex)
    if (group) group.push(para)
    else boxes.set(para.txbxIndex, [para])
  }
  return boxes
}

function hfTextboxPatches(
  edited: HfParagraph[],
  original: HfParagraph[],
): Array<Array<TextboxParaPatch | null> | undefined> | null {
  const originals = hfBoxesByIndex(original)
  const byIndex: Array<Array<TextboxParaPatch | null> | undefined> = []
  for (const [index, paras] of hfBoxesByIndex(edited)) {
    const before = originals.get(index)
    if (!before) return null
    if (before[0]!.locked) continue
    const patches = paras.map((p, i) => {
      if (
        p.align === before[i]?.align &&
        JSON.stringify(p.runs) === JSON.stringify(before[i]?.runs)
      )
        return null
      const runs = p.runs.flatMap((run) => {
        if (!run.text.includes(PAGE_MARK) && !run.text.includes(TOTAL_PAGES_MARK)) return [run]
        return run.text
          .split(/([\uE000\uE001])/)
          .filter(Boolean)
          .map((text) => {
            if (text === PAGE_MARK || text === TOTAL_PAGES_MARK) {
              return { ...run, text: '1', instrField: text === PAGE_MARK ? 'PAGE' : 'NUMPAGES' }
            }
            return { ...run, text }
          })
      })
      return { runs, ...(p.align !== before[i]?.align ? { align: p.align ?? null } : {}) }
    })
    if (patches.length !== before.length || patches.some(Boolean)) byIndex[index] = patches
  }
  return byIndex
}

const R_NS = ' xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
const WP_NS = ' xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"'

/**
 * `hf`: null leaves every line as it is. `watermarkXml`: undefined keeps the part's own
 * watermark child, '' drops it, otherwise replaces it
 */
function headerFooterPartXml(
  kind: 'header' | 'footer',
  hf: HeaderFooter | null,
  watermarkXml: string | undefined = undefined,
  originalXml: string | null = null,
  originalPart?: HfPartInfo,
): string {
  const root = kind === 'header' ? 'w:hdr' : 'w:ftr'
  const read = originalPart?.paras ?? (originalXml ? hfContentFromXml(originalXml, kind).paras : [])
  hf ??= { text: '', paras: read }
  // without paragraphs: one centred line, its page number last unless the text places it
  const number = hf.pageNumber && !hf.text.includes(PAGE_MARK) && !hf.text.includes('#')
  const text = hf.text + (number ? (hf.text && ' ') + PAGE_MARK : '')
  const lines: HfParagraph[] = hf.paras ?? [{ align: 'center', runs: text ? [{ text }] : [] }]
  const models = new Map(read.filter((p) => p.source !== undefined).map((p) => [p.source!, p]))
  // rich paragraphs; every PAGE_MARK becomes a PAGE field and every
  // TOTAL_PAGES_MARK a NUMPAGES field. Only when no PAGE_MARK exists does a
  // user-typed '#' stand in (first occurrence only — literal '#' text in a
  // part that has real marks must stay literal).
  const hasPageMark = lines.some((p) =>
    [p.runs, ...(p.cells?.flatMap((c) => c.paras) ?? [])].some((rs) =>
      rs.some((r) => r.text.includes(PAGE_MARK)),
    ),
  )
  let pageEmitted = !hf.pageNumber || hasPageMark
  if (originalXml && originalPart && lines.some((para) => para.txbxIndex !== undefined)) {
    const patches = hfTextboxPatches(lines, originalPart.paras)
    const patched = patches && patchTextboxContents(originalXml, patches)
    originalXml = patched?.complete ? patched.xml : null
  }
  const originals = originalXml ? hfPartParagraphs(originalXml) : []
  const bytes = (i: number) => originalXml!.slice(originals[i]!.start, originals[i]!.end)
  const dropsWatermark = (i: number) => watermarkXml !== undefined && originals[i]!.watermark
  const taken = new Set<number>()
  /** the lines in the model's order, each with the original paragraph it is written in */
  const content: { xml: string; source?: number }[] = lines
    // Table rows and box contents are already in the original w:tbl or drawing kept below.
    .filter(
      (para) => !para.cells && !(originalXml && (para.boxAnchored || para.txbxIndex !== undefined)),
    )
    // the empty line of a watermark's paragraph goes with the watermark
    .filter(
      ({ lineOnly, runs, source = -1 }) =>
        !(lineOnly && !runs.length && originals[source] && dropsWatermark(source)),
    )
    .map((para) => {
      // the parsed format, not just w:jc: hand-building it here dropped w:bidi and wrote
      // the visual align back as the logical one, flipping RTL headers to LTR
      let pPr = mergePPrFormat('<w:pPr/>', para)
      let written = para.runs
      // the line's own paragraph: its bytes when nothing changed, else its properties,
      // bookmarks and what the model does not show around the new text. A line split in two
      // has them once.
      const own = para.source ?? -1
      const model = originals[own] && !taken.has(own) ? models.get(own) : undefined
      if (model) {
        taken.add(own)
        const numbers = !pageEmitted && para.runs.some((r) => r.text.includes('#'))
        const same = !numbers && JSON.stringify(para) === JSON.stringify(model)
        if (!dropsWatermark(own) && (same || model.locked)) return { xml: bytes(own), source: own }
        pPr = mergePPrFormat(rawPPrOf(bytes(own)) ?? '<w:pPr/>', para, model)
        written = withHiddenRuns(para.runs, bytes(own), model, !dropsWatermark(own))
      }
      const runs: Run[] = [...(para.anchors ?? [])]
      // a page-number field takes its run's format, as Word formats the result
      const field = (run: Run, instr: string): Run => ({ ...run, text: '1', instrField: instr })
      for (const run of withoutStaleBindings(written)) {
        if (
          run.text.includes(TOTAL_PAGES_MARK) ||
          run.text.includes(PAGE_MARK) ||
          (!pageEmitted && run.text.includes('#'))
        ) {
          run.text.split(TOTAL_PAGES_MARK).forEach((seg, k) => {
            if (k > 0) runs.push(field(run, 'NUMPAGES'))
            if (seg.includes(PAGE_MARK)) {
              seg.split(PAGE_MARK).forEach((piece, j) => {
                if (j > 0) runs.push(field(run, 'PAGE'))
                if (piece) runs.push({ ...run, text: piece })
              })
            } else if (!pageEmitted && seg.includes('#')) {
              const [before, ...rest] = seg.split('#')
              if (before) runs.push({ ...run, text: before })
              runs.push(field(run, 'PAGE'))
              if (rest.join('#')) runs.push({ ...run, text: rest.join('#') })
              pageEmitted = true
            } else if (seg) {
              runs.push({ ...run, text: seg })
            }
          })
        } else {
          runs.push(run)
        }
      }
      const xml = `<w:p>${pPr}${inlineRunsXml(runs)}</w:p>`
      return model ? { xml: withMarkers(xml, bookmarkMarkers(bytes(own))), source: own } : { xml }
    })
  if (!pageEmitted) {
    const field = inlineRunsXml([{ text: '1', instrField: 'PAGE' }])
    content.push({ xml: `<w:p><w:pPr><w:jc w:val="center"/></w:pPr>${field}</w:p>` })
  }
  const body = (watermarkXml ?? '') + content.map((p) => p.xml).join('')
  const open = originalXml ? new RegExp(`<${root}[^>]*>`).exec(originalXml) : null
  // Only paragraphs are replaced, each where it was; tables, controls and every paragraph
  // without a line keep their bytes. Lines go in the model's order: moved ones fill the places
  // of the paragraphs they came from, a new one follows the line before it.
  if (originalXml && open && originalXml.includes(`</${root}>`)) {
    const slots = content.flatMap((p) => p.source ?? []).sort((a, b) => a - b)
    const written = new Map<number | undefined, string>(slots.map((i) => [i, '']))
    let slot = slots[0] ?? models.keys().next().value
    let next = 0
    for (const { xml, source } of content) {
      if (source !== undefined) slot = slots[next++]
      written.set(slot, (written.get(slot) ?? '') + xml)
    }
    const edits: { start: number; end: number; xml: string }[] = []
    originals.forEach((p, i) => {
      const model = models.get(i)
      let xml = written.get(i) ?? ''
      if (!slots.includes(i)) {
        if (!dropsWatermark(i) && (!model || model.lineOnly || model.locked)) xml += bytes(i)
        else {
          // its text was deleted; what the model does not show was not there to delete
          const left = withHiddenRuns([], bytes(i), model ?? { runs: [] }, !dropsWatermark(i))
          if (left.length) xml += `<w:p>${rawPPrOf(bytes(i)) ?? ''}${inlineRunsXml(left)}</w:p>`
        }
      }
      if (xml === bytes(i)) return
      // Word would put the old text back into a bound control
      for (const binding of p.bindings)
        if (!edits.some((e) => e.start === binding.start)) edits.push({ ...binding, xml: '' })
      edits.push({ start: p.start, end: p.end, xml })
    })
    let inner = ''
    let at = open.index + open[0].length
    for (const edit of edits.sort((a, b) => a.start - b.start)) {
      inner += originalXml.slice(at, edit.start) + edit.xml
      at = edit.end
    }
    inner += originalXml.slice(at)
    for (let prev = ''; edits.length && prev !== inner;)
      [prev, inner] = [inner, inner.replace(EMPTY_SDT, '')]
    // a picture line written from the model needs the part's own root namespace declarations
    // (a:, pic: and the like)
    let rootOpen = watermarkXml ? withWatermarkNs(open[0]) : open[0]
    // a picture added here (embedHfPictures) is a wp:inline drawing
    if (body.includes('<wp:') && !rootOpen.includes('xmlns:wp='))
      rootOpen = rootOpen.replace(/>$/, `${WP_NS}>`)
    if (body.includes(' r:embed=') && !rootOpen.includes('xmlns:r='))
      rootOpen = rootOpen.replace(/>$/, `${R_NS}>`)
    let lead = (watermarkXml ?? '') + (written.get(undefined) ?? '')
    // a part needs one block
    if (!lead && /^\s*<\/w:(?:hdr|ftr)>/.test(inner)) lead = '<w:p/>'
    return originalXml.slice(0, open.index) + rootOpen + lead + inner
  }
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    `<${root} xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"` +
    ' xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"' +
    `${WP_NS}${WATERMARK_NS}>` +
    `${body || '<w:p/>'}</${root}>`
  )
}

/** word/comments.xml regenerated from the comment list (plain-text bodies). */
/**
 * Surgical rebuild of comments.xml: existing comments whose text is unchanged keep
 * their original bytes (rich formatting/multiple paragraphs/inline hyperlinks are
 * preserved); only new or edited comments fall back to a plain-text rebuild.
 */
const COMMENTS_NS =
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ' +
  'xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml"'

function buildCommentsXml(comments: CommentInfo[], originalXml: string | null): string {
  const originals = new Map<string, { text: string; xml: string }>()
  if (originalXml) {
    for (const m of originalXml.match(/<w:comment\s[^>]*>[\s\S]*?<\/w:comment>/g) ?? []) {
      const id = /w:id="([^"]+)"/.exec(m)?.[1]
      if (id) originals.set(id, { text: commentPlainText(m), xml: m })
    }
  }
  const body = comments
    .map((c) => {
      const orig = originals.get(c.id)
      if (orig && orig.text === c.text) return orig.xml
      if (orig) {
        // In-paragraph w:t-level patch: text edits keep the comment's rich formatting,
        // multiple paragraphs, and inline links
        const patched = patchParagraphTexts(orig.xml, c.text)
        if (patched !== null) return patched
      }
      const attrs =
        `w:id="${escapeXmlAttr(c.id)}" w:author="${escapeXmlAttr(c.author)}"` +
        (c.initials ? ` w:initials="${escapeXmlAttr(c.initials)}"` : '') +
        (c.date ? ` w:date="${escapeXmlAttr(c.date)}"` : '')
      const lines = c.text.split('\n')
      const paras = lines
        .map((line, i) => {
          // The last paragraph carries w14:paraId (the commentsExtended link key)
          const pid =
            i === lines.length - 1 && c.paraId ? ` w14:paraId="${escapeXmlAttr(c.paraId)}"` : ''
          return `<w:p${pid}><w:r><w:t xml:space="preserve">${escapeXmlText(line)}</w:t></w:r></w:p>`
        })
        .join('')
      return `<w:comment ${attrs}>${paras}</w:comment>`
    })
    .join('')
  // Rebuilt comments always emit w14:paraId (ensured above), so w14 must be bound even
  // when the original root — e.g. from a non-Word producer — never declared it.
  const ns = rootAttributes(originalXml, 'w:comments', COMMENTS_NS, {
    w14: 'http://schemas.microsoft.com/office/word/2010/wordml',
  })
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:comments ${ns}>${body}</w:comments>`
}

/** word/commentsExtended.xml: one commentEx per comment (reply parent-child + resolved flag) */
function buildCommentsExtendedXml(comments: CommentInfo[]): string {
  const paraIdOf = new Map(comments.map((c) => [c.id, c.paraId]))
  const body = comments
    .filter((c) => c.paraId)
    .map((c) => {
      const parentParaId = c.parentId ? paraIdOf.get(c.parentId) : undefined
      return (
        `<w15:commentEx w15:paraId="${escapeXmlAttr(c.paraId!)}"` +
        (parentParaId ? ` w15:paraIdParent="${escapeXmlAttr(parentParaId)}"` : '') +
        ` w15:done="${c.done ? '1' : '0'}"/>`
      )
    })
    .join('')
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<w15:commentsEx xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"' +
    ' xmlns:w15="http://schemas.microsoft.com/office/word/2012/wordml" mc:Ignorable="w15">' +
    `${body}</w15:commentsEx>`
  )
}

/** Aligned with parseComments' textOf: each w:p's w:t text, '\n' between paragraphs */
function commentPlainText(commentXml: string): string {
  const paras: string[] = []
  // the self-closing form first: the open-to-close alternative would swallow it
  const pRe = /<w:p(?:\s[^>]*)?\/>|<w:p[\s>][\s\S]*?<\/w:p>/g
  let p: RegExpExecArray | null
  while ((p = pRe.exec(commentXml)) !== null) {
    const texts: string[] = []
    const tRe = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g
    let t: RegExpExecArray | null
    while ((t = tRe.exec(p[0])) !== null) texts.push(t[1])
    paras.push(
      texts
        .join('')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .replace(/&amp;/g, '&'),
    )
  }
  return paras.join('\n')
}

/** set or remove <w:documentProtection> at its CT_Settings position */
function applyProtection(xml: string, protection: DocProtection | null): string {
  // CT_DocumentProtection is empty-content, so a producer may write either
  // spelling. Removing only the self-closing form left a paired element in
  // place: clearing protection did nothing, and setting it appended a second
  // zero-or-one element, which is schema-invalid. Same idiom as applySettingsFlag.
  let out = xml.replace(
    /<w:documentProtection(?=[\s/>])[^>]*?(?:\/\s*>|>\s*<\/w:documentProtection\s*>)/,
    '',
  )
  if (protection) {
    const crypt = protection.hash
      ? ' w:cryptProviderType="rsaAES" w:cryptAlgorithmClass="hash" w:cryptAlgorithmType="typeAny"' +
        ` w:cryptAlgorithmSid="${protection.algorithmSid ?? 14}"` +
        ` w:cryptSpinCount="${protection.spinCount ?? 100000}"` +
        ` w:hash="${escapeXmlAttr(protection.hash)}"` +
        (protection.salt ? ` w:salt="${escapeXmlAttr(protection.salt)}"` : '')
      : ''
    const tag =
      `<w:documentProtection w:edit="${escapeXmlAttr(protection.edit)}"` +
      (protection.enforced ? ' w:enforcement="1"' : '') +
      crypt +
      '/>'
    out = insertSettingsChild(out, 'documentProtection', tag)
  }
  return out
}

/** set or remove <w:writeProtection> (password to modify) at its CT_Settings position */
function applyWriteProtection(xml: string, wp: WriteProtection | null): string {
  // same both-forms removal as applyProtection: a paired <w:writeProtection>
  // is legal and used to survive, so clearing it did nothing and setting it
  // left two zero-or-one elements behind
  let out = xml.replace(
    /<w:writeProtection(?=[\s/>])[^>]*?(?:\/\s*>|>\s*<\/w:writeProtection\s*>)/,
    '',
  )
  if (wp && (wp.recommended || wp.hash)) {
    const crypt = wp.hash
      ? ' w:cryptProviderType="rsaAES" w:cryptAlgorithmClass="hash" w:cryptAlgorithmType="typeAny"' +
        ` w:cryptAlgorithmSid="${wp.algorithmSid ?? 14}"` +
        ` w:cryptSpinCount="${wp.spinCount ?? 100000}"` +
        ` w:hash="${escapeXmlAttr(wp.hash)}"` +
        (wp.salt ? ` w:salt="${escapeXmlAttr(wp.salt)}"` : '')
      : ''
    const tag = `<w:writeProtection${wp.recommended ? ' w:recommended="1"' : ''}${crypt}/>`
    out = insertSettingsChild(out, 'writeProtection', tag)
  }
  return out
}

/** Set or remove removePersonalInformation while retaining the settings part's prefix. */
function applyRemovePersonalInfo(xml: string, on: boolean): string {
  const prefixes = namespacePrefixes(xml, WORDPROCESSINGML_NAMESPACES)
  const prefix = prefixes.find(Boolean) ?? (prefixes.includes('') ? '' : 'w')
  const propertyName = prefix ? `${prefix}:removePersonalInformation` : 'removePersonalInformation'
  const escapedProperty = regexEscape(propertyName)
  const out = xml.replace(
    new RegExp(`<${escapedProperty}\\b[^>]*(?:\\/\\s*>|>\\s*<\\/${escapedProperty}\\s*>)`, 'g'),
    '',
  )
  if (!on) return out
  return insertSettingsChild(out, 'removePersonalInformation', `<${propertyName}/>`)
}

const WORDPROCESSINGML_NAMESPACES = [
  'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
  'http://purl.oclc.org/ooxml/wordprocessingml/main',
] as const
const CORE_PROPERTIES_NAMESPACE =
  'http://schemas.openxmlformats.org/package/2006/metadata/core-properties'
const DUBLIN_CORE_NAMESPACE = 'http://purl.org/dc/elements/1.1/'
const EXTENDED_PROPERTIES_NAMESPACES = [
  'http://schemas.openxmlformats.org/officeDocument/2006/extended-properties',
  'http://purl.oclc.org/ooxml/officeDocument/extendedProperties',
] as const
const PEOPLE_NAMESPACE = 'http://schemas.microsoft.com/office/word/2012/wordml'

const regexEscape = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Rewrite start tags only; text, CDATA, comments and processing instructions stay byte-identical. */
function mapXmlStartTags(xml: string, rewrite: (tag: string) => string): string {
  let out = ''
  let cursor = 0
  while (cursor < xml.length) {
    const start = xml.indexOf('<', cursor)
    if (start < 0) return out + xml.slice(cursor)
    out += xml.slice(cursor, start)

    const opaqueEnd = opaqueMarkupEnd(xml, start)
    if (opaqueEnd !== null) {
      out += xml.slice(start, opaqueEnd)
      cursor = opaqueEnd
      continue
    }

    const end = xmlTagEnd(xml, start)
    const tag = xml.slice(start, end)
    out += tag.startsWith('</') || tag.startsWith('<!') ? tag : rewrite(tag)
    cursor = end
  }
  return out
}

/** Namespace prefixes declared anywhere in this standalone XML part. */
function namespacePrefixes(xml: string, namespaces: readonly string[]): string[] {
  const wanted = new Set(namespaces)
  const found = new Set<string>()
  const declaration = /\bxmlns(?::([A-Za-z_][\w.-]*))?\s*=\s*(["'])([^"']*)\2/g
  let match: RegExpExecArray | null
  while ((match = declaration.exec(xml)) !== null) {
    if (wanted.has(match[3])) found.add(match[1] ?? '')
  }
  return [...found]
}

function replaceQualifiedAttributes(
  xml: string,
  prefixes: readonly string[],
  replacements: Readonly<Record<string, string>>,
): string {
  const qualifiedPrefixes = prefixes.filter(Boolean)
  if (qualifiedPrefixes.length === 0) return xml
  const prefixPattern = qualifiedPrefixes.map(regexEscape).join('|')
  const localPattern = Object.keys(replacements).map(regexEscape).join('|')
  const attribute = new RegExp(
    `(\\b(?:${prefixPattern}):(${localPattern})\\s*=\\s*)(["'])([\\s\\S]*?)\\3`,
    'g',
  )
  return mapXmlStartTags(xml, (tag) =>
    tag.replace(
      attribute,
      (_whole, start: string, localName: string, quote: string) =>
        `${start}${quote}${replacements[localName]}${quote}`,
    ),
  )
}

function replaceUnqualifiedAttributes(
  xml: string,
  replacements: Readonly<Record<string, string>>,
): string {
  const localPattern = Object.keys(replacements).map(regexEscape).join('|')
  const attribute = new RegExp(`(\\s(${localPattern})\\s*=\\s*)(["'])([\\s\\S]*?)\\3`, 'g')
  return mapXmlStartTags(xml, (tag) =>
    tag.replace(
      attribute,
      (_whole, start: string, localName: string, quote: string) =>
        `${start}${quote}${replacements[localName]}${quote}`,
    ),
  )
}

function clearQualifiedElements(
  xml: string,
  namespaces: readonly string[],
  localNames: readonly string[],
): string {
  const qNames = namespacePrefixes(xml, namespaces).flatMap((prefix) =>
    localNames.map((localName) => (prefix ? `${prefix}:${localName}` : localName)),
  )
  let out = xml
  for (const qName of qNames) {
    const escaped = regexEscape(qName)
    out = out.replace(
      new RegExp(`(<${escaped}\\b[^>]*>)[\\s\\S]*?(<\\/${escaped}\\s*>)`, 'g'),
      '$1$2',
    )
  }
  return out
}

function scrubWordprocessingMetadata(xml: string): string {
  const prefixes = namespacePrefixes(xml, WORDPROCESSINGML_NAMESPACES)
  if (prefixes.length === 0) return xml
  const replacements = { author: 'Author', initials: 'A' }
  return replaceUnqualifiedAttributes(
    replaceQualifiedAttributes(xml, prefixes, replacements),
    replacements,
  )
}

function scrubPeopleMetadata(xml: string): string {
  const prefixes = namespacePrefixes(xml, [PEOPLE_NAMESPACE])
  if (prefixes.length === 0) return xml
  let out = xml
  for (const prefix of prefixes) {
    const qName = prefix ? `${prefix}:person` : 'person'
    const escaped = regexEscape(qName)
    out = out.replace(
      new RegExp(`<${escaped}\\b[^>]*(?:\\/\\s*>|>[\\s\\S]*?<\\/${escaped}\\s*>)`, 'g'),
      '',
    )
  }
  return out
}

/**
 * Strict final-package scrub. It runs after generated and copy-through parts
 * have been assembled, so headers, footers, notes, glossary and people data all
 * receive the same namespace-aware treatment. Custom XML/properties and binary
 * parts are deliberately untouched.
 */
async function scrubPersonalMetadata(zip: JSZip): Promise<void> {
  for (const [name, entry] of Object.entries(zip.files)) {
    if (entry.dir || !/\.xml$/i.test(name)) continue
    const isCustomData = name.startsWith('customXml/') || name === 'docProps/custom.xml'
    const isCore = name === CORE_PROPS_PATH
    const isApp = name === 'docProps/app.xml'
    const isPeople = name === 'word/people.xml'
    if (isCustomData) continue

    const original = await entry.async('string')
    let scrubbed = scrubWordprocessingMetadata(original)
    if (isCore) {
      scrubbed = clearQualifiedElements(scrubbed, [DUBLIN_CORE_NAMESPACE], ['creator'])
      scrubbed = clearQualifiedElements(scrubbed, [CORE_PROPERTIES_NAMESPACE], ['lastModifiedBy'])
    }
    if (isApp) {
      scrubbed = clearQualifiedElements(scrubbed, EXTENDED_PROPERTIES_NAMESPACES, [
        'Manager',
        'Company',
      ])
    }
    if (isPeople) scrubbed = scrubPeopleMetadata(scrubbed)
    if (scrubbed !== original) zip.file(name, scrubbed, { date: entry.date })
  }
}

/** set or remove <w:titlePg/> ("different first page"), before w:docGrid per schema order */
/** drop a sectPr's header/footer reference of one variant (default also covers Word's odd and untyped) */
export function removeHfReference(
  sectXml: string,
  kind: 'header' | 'footer',
  variant: 'default' | 'first' | 'even',
): string {
  // LibreOffice writes the reference as an empty element pair, which the reader accepts too
  const re = new RegExp(`<w:${kind}Reference\\b[^>]*?(?:/>|>\\s*</w:${kind}Reference>)`, 'g')
  return sectXml.replace(re, (tag) => {
    // Quote-agnostic, like hfReferenceType / onOffTagIn: a single-quoted
    // w:type went unread here, so its undefined type matched isDefault and
    // unlinking the default took the first/even references with it.
    const m = /\bw:type=(?:"([^"]+)"|'([^']*)')/.exec(tag)
    const type = m?.[1] ?? m?.[2]
    const isDefault = type === undefined || type === 'default' || type === 'odd'
    return (variant === 'default' ? isDefault : type === variant) ? '' : tag
  })
}

/** set or remove an on/off settings flag at its CT_Settings position */
function applySettingsFlag(xml: string, tag: string, on: boolean): string {
  // Match the start tag and an optional paired end tag. Matching only the
  // self-closing form left a paired element in place, so switching the flag ON
  // then appended a second one and the output held both spellings of a
  // zero-or-one element, which is schema-invalid; switching it OFF did nothing
  // at all. A producer that writes <w:mirrorMargins></w:mirrorMargins> is legal.
  const out = xml.replace(new RegExp(`<${tag}(?=[\\s/>])[^>]*>(?:<\\/${tag}>)?`), '')
  if (!on) return out
  return insertSettingsChild(out, tag.slice(tag.indexOf(':') + 1), `<${tag}/>`)
}

/** set or remove <w:evenAndOddHeaders/> at its CT_Settings position */
function applyEvenAndOddHeaders(xml: string, on: boolean): string {
  const out = xml.replace(/<w:evenAndOddHeaders(?=[\s/>])[^>]*>(?:<\/w:evenAndOddHeaders>)?/, '')
  return on ? insertSettingsChild(out, 'evenAndOddHeaders', '<w:evenAndOddHeaders/>') : out
}

/** Set, replace or remove <w:background> (must be the first child of w:document). */
function applyPageColor(documentXml: string, color: string | null): string {
  // Both spellings are valid OOXML: the background is written self-closing
  // (<w:background w:color="..."/>) or as an element pair carrying a VML fill
  // (<w:background ...><v:background .../></w:background>). Removing only the
  // self-closing form left the paired copy behind, so a save emitted two
  // w:background children; CT_Document admits one and Word then reports the
  // file as corrupt. Strip the pair whole, VML child included, and re-emit the
  // canonical self-closing form, for the same reason stripElement() does.
  let xml = documentXml.replace(
    /<w:background[^>]*\/>|<w:background[^>]*>[\s\S]*?<\/w:background>/g,
    '',
  )
  if (color) {
    xml = xml.replace(/(<w:document[^>]*>)/, `$1<w:background w:color="${escapeXmlAttr(color)}"/>`)
  }
  return xml
}

/**
 * Highest rIdN already present in a .rels part, or 1000 when the part is
 * absent (so a generated document starts well clear of Word's own ids).
 */
function maxRelId(relsXml: string | null): number {
  if (!relsXml) return 1000
  let max = 0
  for (const match of relsXml.matchAll(RELATIONSHIP_ID_NUMBER)) {
    const n = parseInt(match[2], 10)
    if (n > max) max = n
  }
  return max
}

/** SHA-256 as hex, loaded by the first save that writes new parts (not at Docs' opening) */
let sha256Hex: ((bytes: Uint8Array) => string) | undefined

async function loadHash(): Promise<void> {
  sha256Hex ??= await loadSha256Hex()
}

/** SHA-256 of bytes as hex (after loadHash) */
function bytesHash(bytes: Uint8Array): string {
  return sha256Hex!(bytes)
}

/** SHA-256 of base64-encoded bytes as hex */
function mediaHash(base64: string): string {
  return bytesHash(Uint8Array.from(atob(base64.replace(/\s+/g, '')), (c) => c.charCodeAt(0)))
}

/**
 * wp:docPr/@id values the document's story parts already use (the body, headers, footers,
 * notes, comments). Word wants them unique across the document; quote-agnostic, since a
 * writer that single-quotes its attributes still owns those ids.
 */
async function usedDocPrIds(
  zip: JSZip,
  docPath: string,
  documentXml: string,
): Promise<Set<number>> {
  const used = new Set<number>()
  const read = (xml: string) => {
    for (const m of xml.matchAll(DRAWING_DOCPR_ID)) used.add(parseInt(m[2], 10))
  }
  read(documentXml)
  for (const [name, entry] of Object.entries(zip.files)) {
    if (entry.dir || name === docPath || !STORY_PART.test(name)) continue
    read(await entry.async('string'))
  }
  return used
}

/**
 * Ids for new drawings: taken from a hash of what the drawing shows (in DOCPR_ID_MIN to
 * DOCPR_ID_MAX), the next free one when that is taken, so that two edits adding different
 * pictures do not both take the same id the way a counter does (docs-source-roundtrip.md,
 * Writer hygiene).
 */
function docPrIdAllocator(used: Set<number>): (hashHex: string) => number {
  const span = DOCPR_ID_MAX - DOCPR_ID_MIN + 1
  return (hashHex) => {
    let id = DOCPR_ID_MIN + (parseInt(hashHex.slice(0, 8), 16) % span)
    while (used.has(id)) id = id === DOCPR_ID_MAX ? DOCPR_ID_MIN : id + 1
    used.add(id)
    return id
  }
}

/**
 * Allocator handing out w:bookmarkStart/@w:id values for one save, seeded above
 * every id the part already holds. w:id is unique within the part, so a rebuilt
 * bookmark that reused an id already in use made Word pair the two bookmarks
 * wrongly and land a cross-reference on the wrong target.
 */
function nextBookmarkIdAllocator(documentXml: string): (name: string) => number {
  let next = maxBookmarkId(documentXml) + 1
  return () => next++
}

/** Highest w:bookmarkStart/@w:id in the document, 0 when it holds no bookmark. */
function maxBookmarkId(documentXml: string): number {
  let max = 0
  // quote-agnostic, and the end tag carries the same id as its start
  for (const m of documentXml.matchAll(BOOKMARK_ID)) max = Math.max(max, parseInt(m[2], 10))
  return max
}

/**
 * Re-point a drawing paragraph's first <a:blip> at a new image relationship
 * (external r:link becomes embedded) and drop a stale <a:srcRect> crop — the
 * editor shows the full image, so a Word-authored crop window applied to the
 * swapped bytes would show an arbitrary region. A VML picture (alone, or as the
 * mc:Fallback beside the drawing) is re-pointed the same way, else its old
 * uncropped bytes would stay in the file.
 */
function retargetImageBlip(xml: string, rId: string, svgRId?: string): string {
  const blip = /<a:blip\b[^>]*\/?>/.exec(xml)
  if (!blip) return retargetVmlImage(xml, 0, xml.length, rId)
  // the mc:Fallback beside the drawing, in the same run, holds the same picture as VML
  const runEnd = xml.indexOf('</w:r>', blip.index)
  xml = retargetVmlImage(xml, blip.index, runEnd < 0 ? xml.length : runEnd, rId)
  let tag = blip[0]
  // Word "insert and link" pictures carry both attributes: a surviving r:link
  // would let Word refresh from the old external file, discarding the swap
  if (/r:embed="/.test(tag))
    tag = tag.replace(/r:embed="[^"]*"/, `r:embed="${rId}"`).replace(/\s+r:link="[^"]*"/, '')
  else if (/r:link="/.test(tag)) tag = tag.replace(/r:link="[^"]*"/, `r:embed="${rId}"`)
  else tag = tag.replace(/<a:blip\b/, `<a:blip r:embed="${rId}"`)
  return (
    (xml.slice(0, blip.index) + tag + xml.slice(blip.index + blip[0].length))
      .replace(/<a:srcRect\b[^>]*\/>/, '')
      // A non-default fill window would clip the swapped bytes the same way a
      // crop would — reset it (the editor clears its imageFillRect in step)
      .replace(/<a:fillRect\b[^>]+\/>/, '<a:fillRect/>')
      // The replacement is always raster and Word prefers a leftover Office-2016
      // <asvg:svgBlip> extension over the retargeted r:embed — drop the extension
      .replace(/<a:ext\b[^>]*>\s*<\w+:svgBlip\b[\s\S]*?<\/a:ext>/, '')
      // Word's artistic effects keep the old picture in their image layer
      .replace(/<a:ext\b[^>]*>\s*<\w+:imgProps\b[\s\S]*?<\/a:ext>/, '')
      .replace(/<a:extLst>\s*<\/a:extLst>/, '')
      // a replacement with an SVG puts a new svgBlip on the re-pointed blip (extLst comes last)
      .replace(
        /<a:blip\b([^>]*?)(\/?)>([\s\S]*?)(?=<\/a:blip>|$)/,
        (whole, attrs, empty, inner) => {
          if (!svgRId) return whole
          const ext = svgBlipExt(svgRId)
          if (empty) return `<a:blip${attrs}><a:extLst>${ext}</a:extLst></a:blip>${inner}`
          return inner.includes('</a:extLst>')
            ? `<a:blip${attrs}>${inner.replace('</a:extLst>', `${ext}</a:extLst>`)}`
            : `<a:blip${attrs}>${inner}<a:extLst>${ext}</a:extLst>`
        },
      )
  )
}

const VML_PICTURE = /<v:imagedata\b[^>]*\br:id\s*=\s*["'][^>]*>/

// v:imagedata holds the VML picture's bytes and crop; the first one with an r:id in [from, to)
function retargetVmlImage(xml: string, from: number, to: number, rId: string): string {
  const tag = VML_PICTURE.exec(xml.slice(from, to))
  if (!tag) return xml
  const at = from + tag.index
  const next = tag[0]
    // r:pict is a second copy of the old picture
    .replace(/\s(?:r:id|r:pict|crop(?:top|bottom|left|right))\s*=\s*(?:"[^"]*"|'[^']*')/g, '')
    .replace(/^<v:imagedata\b/, `<v:imagedata r:id="${rId}"`)
  return xml.slice(0, at) + next + xml.slice(at + tag[0].length)
}
