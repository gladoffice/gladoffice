// SPDX-License-Identifier: Apache-2.0
// What our reader and writer add to the document model, merged into upstream's interfaces so
// that its types.ts stays its own text (UPSTREAM.md, "Where a change of ours goes"). A field
// inside a nested object type of upstream's cannot be merged and stands there.
import type { Diagram } from '@gladoffice/diagram-core'
import type { CharIndents } from '../types'
import type { Locks } from './control-locks'
import type { DocumentPass } from './document-pass'
import type { SpacingLines } from './line-units'
import type { ShapeGradient } from './shape-gradient'
import type { ShapeShadow } from './shape-shadow'

/** An inline content control: its properties as written and the text it held. */
export interface InlineSdt {
  /** tells a part's controls apart; the same file always gives the same keys */
  key: number
  /** the w:sdtPr element ('' when the file had none) */
  pr: string
  /** the w:sdtEndPr element */
  endPr?: string
  /** the text the control held when read; other text drops w:showingPlcHdr on save */
  text: string
  /** the control this one sits in, when it sits in another inline control */
  parent?: InlineSdt
}

/**
 * A hidden (w:vanish) or moved-away piece of a text, and the text right before it; or, without
 * text, a note's mark at that place, which an export shows.
 */
export type LeftOutText = {
  text: string
  before: string
  hidden: boolean
  note?: { kind: 'footnote' | 'endnote'; id: string }
}

/** paint of a VML WordArt string stretched to its shape box (textpath fitshape) */
export interface WordArtPaint {
  text: string
  fontFamily?: string
  bold?: boolean
  italic?: boolean
  /** letter fill, hex without '#' */
  colorHex: string
  /** fill opacity 0..1 (0 = no fill) */
  opacity: number
  /** letter outline, hex without '#'; absent = no outline */
  strokeHex?: string
  /** outline width in CSS px */
  strokeWidthPx?: number
  /** textpath trim: the ink of the letters fills the box, not their line */
  trim?: true
}

/** Where an anchored SmartArt or chart sits relative to its anchor paragraph */
export interface AnchorPlacement {
  /** anchored-drawing offset of the drawing's own wp:anchor (EMU) */
  offsetXEmu?: number
  offsetYEmu?: number
  /** wrapNone/behind/front anchor (or sharing a paragraph with other drawings): leaves the flow like Word */
  floating?: boolean
  /** square-wrapped anchor beside the anchor paragraph's text: floats to this
   *  column side (edge distance and text clearance as on TextboxDisplay) */
  wrapSide?: 'left' | 'right'
  wrapEdgePx?: number
  wrapGapPx?: number
}

declare module '../patch' {
  interface SaveOptions {
    /** the host's pass over the written main part; the parts it writes are saved too */
    documentPass?: DocumentPass
    /** give every body paragraph without a w14:paraId one, as Word does (para-id.ts) */
    paraIds?: boolean
  }
}

declare module '../notes' {
  interface NoteParagraph {
    /** as NoteInfo.indent */
    indent?: { leftTwips?: number; firstLineTwips?: number }
  }
}

declare module '../types' {
  interface NumberingDef {
    /** A restart needs the list's own levels, which may differ from its abstract definition. */
    levelOverrides?: { numId: string; xml: Record<number, string> }
  }

  interface ParaFormat {
    /** character-unit indents to write on a rebuilt w:ind next to their twips twins,
     *  set by an edit in characters (the parser never sets it: it fills charIndents) */
    indentChars?: CharIndents
    /** spacing in hundredths of a line to write on a rebuilt w:spacing next to its twips
     *  twins, set by an edit in lines (the parser never sets it: it fills linesInForce) */
    spacingLines?: SpacingLines
    /** the nonzero line values (style chain under direct) spaceBefore / spaceAfter were
     *  resolved from. Parse-side only: a save that rebuilds w:spacing keeps the unchanged
     *  ones and cancels the rest with `*Lines="0"`, like charIndents. */
    linesInForce?: SpacingLines
  }

  interface StyleDisplay {
    /** w:beforeLines / w:afterLines of the style (zeros kept); resolved per paragraph */
    spacingLines?: SpacingLines
  }

  interface DocDefaults {
    spacingLines?: SpacingLines
  }

  interface NoteRun {
    href?: string
    /** drawn in place of the text a field without a result does not have (display only) */
    label?: string
    /** raised or lowered by the run or its character style (display only) */
    vertAlign?: 'superscript' | 'subscript'
  }

  interface Run {
    imageHref?: string
    sectionPagesResult?: string
    /** a field without a result, whole as read: the run has no text and stands in an index
     * entry's slot (an empty `xeTerm`), its instruction in `instrField` */
    fldXml?: string
    /** the format of `fldBookmarkText`, whose run stands in the same slot; beside `fldXml` the
     * code's own, which a result put in takes */
    fldFormat?: Partial<Run>
    /** A citation's or an unmodeled field's code as read, from its begin run through its
     * separate run (citation-fields.ts); written back in place of a code made from `instrField` */
    fldCodeXml?: string
    /** read from a w:fldSimple with these other attributes (w:fldLock...), written back as one */
    fldSimple?: string
    /** an inline content control (w:sdt in a paragraph) around this run, written back around
     * every run that carries the same control */
    sdt?: InlineSdt
    /** a run that is only a positional tab (its text a tab): the w:ptab element, written back as it was */
    ptab?: string
    /** what follows a note reference with a mark of its own (note-marks.ts) */
    noteMark?: string
    /** the run with the whole old format of its tracked format change (`rPrChange`) */
    was?: Run
    /** a run made while writing (glad/run-markup.ts): it is this markup and nothing else */
    markup?: string
  }

  interface HfParagraph {
    /** Text in a box, floating or in line: index of its w:txbxContent in this part, excluding
     *  fallback copies. */
    txbxIndex?: number
    /** floating pictures of a picture-only paragraph, placed from it (parse.ts, isHfPictureLine):
     *  the strip's editor carries them as run pictures, the save writes them before `runs` */
    anchors?: Run[]
    /** number of the part's paragraph this line was read from (hf-paragraphs.ts): the save keeps
     *  that paragraph's bytes while the line is as read, else takes over what `runs` leaves out */
    source?: number
    /** an edit cannot write that paragraph whole (canRewriteHfPara): it keeps its bytes */
    locked?: true
  }

  interface HeaderFooter {
    /**
     * rId of the part this one was copied from (Link to Previous switched off): a new part
     * starts from that part's XML and relationships, so its pictures and tables survive.
     */
    sourcePart?: string
  }

  interface CommentInfo {
    /** the true time of the comment (commentsExtensible.xml); `date` is the writer's clock time */
    dateUtc?: string
  }

  interface NoteInfo {
    /** what an export leaves out of the text, as Block.leftOut */
    leftOut?: LeftOutText[]
    /** direct w:ind of the first note paragraph (twips; hanging = negative first line) */
    indent?: { leftTwips?: number; firstLineTwips?: number }
  }

  interface FieldDisplay {
    /** text: the paragraph's text comes before its inline chart, on the chart's line
     *  (not a caption under the plot) */
    beforeDrawing?: true
  }

  interface ChartDisplay extends AnchorPlacement {
    /** title text color (c:title rich text solid fill), hex without '#'; absent = renderer default */
    titleColor?: string
    /** chart-area fill (c:chartSpace/c:spPr solid fill), hex without '#'; absent = the paper */
    frameFill?: string
  }

  interface DiagramDisplay {
    /** the outline, when the layout is one of ours (docs/spec/smartart.md, Word files) */
    diagram?: Diagram
    /** as AnchorPlacement */
    wrapSide?: 'left' | 'right'
    wrapEdgePx?: number
    wrapGapPx?: number
  }

  interface TableParagraph {
    /** the cell paragraph it was opened as (both halves of an Enter keep it); set by the editor */
    source?: number
    /** made by Enter at the very start of its source: written before it; set by the editor */
    before?: true
    /** the w:pPrChange it was opened with was rejected; set by the editor */
    pPrRejected?: true
    /** as Block.paraMarkIns */
    paraMarkIns?: RevisionInfo
    /** as Block.paraMarkDel */
    paraMarkDel?: RevisionInfo
    /** the block content control around this cell paragraph (display-only: the cell patch keeps
     *  the control's bytes); group numbers the controls of one cell, item = a repeating-section
     *  item, which takes the line Enter adds before its text; first = the paragraph opens the
     *  control's content, so Enter at its start leaves the control; last = it ends the content of
     *  one that holds no more paragraphs, so what Enter puts after it leaves the control; locks =
     *  all the controls around the paragraph, when one is locked */
    control?: Locks & { alias: string; group: number; item?: true; first?: true; last?: true }
    /** the content control of a paragraph moved or copied into the cell; set by the editor */
    shell?: Pick<SdtShell, 'openXml' | 'closeXml'>
  }

  interface TableCell {
    /** what `rawTcPr` still says as the model does: it keeps its bytes */
    ownLook?: ('fill' | 'borders' | 'width')[]
    /** display-only (docs-core autofit): a noWrap line wider than its final columns wraps */
    noWrapSpill?: boolean
    /** the text boxes an edited cell still holds of the opened one, by the paragraph that anchors
     *  them; -1 for one from elsewhere */
    heldBoxes?: number[]
    /** the paragraphs a cell of a nested table had before it was typed in, for their pictures */
    typedOver?: TableParagraph[]
    /** typed in with its changes recorded: `richParas` is what it holds, each with its `source` */
    typedRuns?: true
    /** Opened paragraphs contributing text to each line, in reading order after a join. */
    lineSources?: number[][]
    /** what the cell is written with after its properties; without it that is generated */
    contentXml?: string
    /** the pictures deleted from a cell of a nested table: the places of their runs among all of
     *  the opened cell */
    gonePictures?: number[]
  }

  interface TableModel {
    /** the table with the old properties of its tracked changes (w:tblPrChange, w:trPrChange, w:tcPrChange) */
    before?: TableModel
    /**
     * per row, the index of the original table's row (top-level w:tr of the original table
     * XML) that an edit left as it was: regeneration writes that row's bytes instead of
     * generating it, aligned with rows (docs-source-roundtrip.md, Writer hygiene)
     */
    keepRows?: Array<number | null>
    /** a nested table: its block in the opened file, and which of the tables in that one it is */
    place?: string | null
    /** a nested table: what it is written as; without it it is generated */
    xml?: string
  }

  interface Block {
    imageHref?: string
    /** what an export leaves out of the block's text, which keeps it: a save writes it back */
    leftOut?: LeftOutText[]
    /** the relationship of the picture shown, when it need not be the paragraph's first (a VML
     * stamp beside a photo): the save edits that picture's run (onPicture) */
    imageRId?: string
  }

  interface ImageEffects {
    shadow?: ShapeShadow
    /** the radius of round corners over the shorter side, or a picture cut to an ellipse */
    corners?: number | 'ellipse'
  }

  interface TextboxDisplay {
    /** Cell boxes move together. The first carries the drawings for a copy without a source cell. */
    cellDrawings?: string[]
    /** the preset's own adjustments from a:avLst */
    adjust?: Record<string, number>
    /** the gradient `fill` stands for, display-only */
    gradient?: ShapeGradient
    /** display-only */
    shadow?: ShapeShadow
    /** floating VML WordArt (fitshape textpath, e.g. a body watermark): the box draws the
     *  string stretched to its size instead of its paragraphs, display-only */
    wordArt?: WordArtPaint
    /** z was re-ranked from a producer's own relativeHeight, which the XML still holds */
    zNormalized?: boolean
    /** page/margin-relative wrapTopAndBottom box over the body (single-column
     *  section): its Y on the anchor's page (px, from the page top for `page`,
     *  from the margin top for `margin`). Body text flows down to the box and
     *  resumes below it, wherever on the page the anchor paragraph sits (Word) */
    pageBandYPx?: number
    /** the side-wrapped box is centred (wp:align center): Word's Square wrap, not a side */
    wrapCentered?: true
    /** line/connector shape: its a:prstDash val (lgDash, sysDot…), display-only */
    lineDash?: string
    /** its arrowheads are open (a:headEnd / a:tailEnd type="arrow"), display-only */
    openArrow?: boolean
    /** where a shape in a table cell is aligned in it (wp:align) */
    cellAlign?: 'center' | 'right'
    /** bent or curved connector: its preset, a:avLst values and arrowheads, display-only */
    connector?: {
      prst: string
      adjust: Record<string, number>
      head?: boolean
      tail?: boolean
    }
  }

  interface GeneratedBlock {
    /** `rawPPr` is of the paragraph before it got another style, level or list: those are written anew */
    restyled?: true
  }

  interface TableCondFormat {
    /** explicit w:color w:val="auto": clears a colour inherited through basedOn */
    colorAuto?: true
  }

  interface ParsedDoc {
    /** the page size of a section without w:pgSz in portrait twips, as the parse was given it (A4 when unset) */
    paper?: { w: number; h: number }
    /** settings.xml w:compat <w:splitPgBreakAndParaMark/> — the paragraph mark after a trailing page break moves to the next page */
    splitPgBreakAndParaMark?: boolean
  }
}
