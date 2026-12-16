// SPDX-License-Identifier: Apache-2.0
/**
 * Package checks of the Office round-trip harness (tools/roundtrip/README.md), plain
 * functions over unzipped packages ({ part name: bytes }):
 *
 * - partDiff: which parts were lost, added or rewritten by a save;
 * - structure: what a format's parts hold that a small edit must not change (content
 *   controls, bookmarks, revisions, comments, fields; sheets, defined names, validations,
 *   conditional formats; slides, shapes, connectors), counted per part kind;
 * - idProblems: revision ids used twice, bookmarks without their other end;
 * - packageCheck: the problems a save added (lost parts, malformed or dangling parts,
 *   structure changes, new id problems, parts rewritten outside the ones it may change).
 *
 * Problem strings start with their kind (`part lost:`, `count changed:` …) so the report
 * groups them; they name parts and element names, never document content.
 */
import { malformedParts, packageProblems, referencedParts } from '../corpus/corpus.mjs'

const decoder = new TextDecoder()

/** A package's parts by name, a producer's backslash separators read as forward slashes. */
export function normalizeParts(entries) {
  const out = {}
  for (const [name, data] of Object.entries(entries))
    if (!name.endsWith('/')) out[name.replace(/\\/g, '/')] = data
  return out
}

function sameBytes(a, b) {
  if (a === b) return true
  if (!a || !b || a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

/** Parts the save lost, added and rewrote. */
export function partDiff(original, saved) {
  const lost = []
  const changed = []
  for (const name of Object.keys(original)) {
    if (!(name in saved)) lost.push(name)
    else if (!sameBytes(original[name], saved[name])) changed.push(name)
  }
  const added = Object.keys(saved).filter((name) => !(name in original))
  return { lost, added, changed }
}

const text = (bytes) => (bytes ? decoder.decode(bytes) : '')
/** Markup without mc:Fallback copies, which repeat what their mc:Choice holds. */
const primary = (xml) => xml.replace(/<mc:Fallback\b[\s\S]*?<\/mc:Fallback>/g, '')
const count = (xml, re) => xml.match(re)?.length ?? 0
/**
 * An element by its local name with any prefix: a save may write `p:sp` where a Strict or
 * hand-made file wrote `pml:sp` or a default namespace, and Excel's x14 extensions repeat
 * the names of the main ones (`x14:cfRule` counts with `cfRule`).
 */
const tag = (name) => new RegExp(`<(?:[\\w.-]+:)?${name.split(':').pop()}[\\s>/]`, 'g')

/** The kind of a part for counting: its folder and its name without a number. */
function kindOf(name) {
  return name.replace(/\d+(?=\.xml$)/, 'N')
}

const DOCX_STORY = /^word\/(document|header\d*|footer\d*|footnotes|endnotes|comments)\.xml$/
const DOCX_ELEMENTS = [
  'w:sdt',
  'w:bookmarkStart',
  'w:bookmarkEnd',
  'w:ins',
  'w:del',
  'w:moveFrom',
  'w:moveTo',
  'w:rPrChange',
  'w:pPrChange',
  'w:tblPrChange',
  'w:trPrChange',
  'w:tcPrChange',
  'w:sectPrChange',
  'w:comment',
  'w:commentRangeStart',
  'w:commentRangeEnd',
  'w:commentReference',
  'w:fldSimple',
  'w:instrText',
  'w:hyperlink',
  'w:footnoteReference',
  'w:endnoteReference',
  'w:drawing',
  'w:tbl',
  'w:tc',
  'm:oMath',
]

const XLSX_SHEET = /^xl\/(worksheets|chartsheets|dialogsheets|macrosheets)\/[^/]+\.xml$/
const XLSX_SHEET_ELEMENTS = [
  'dataValidation',
  'conditionalFormatting',
  'cfRule',
  'mergeCell',
  'hyperlink',
  'tablePart',
  'drawing',
  'legacyDrawing',
  'protectedRange',
  'sparklineGroup',
  'autoFilter',
]

const PPTX_SLIDE = /^ppt\/slides\/slide\d+\.xml$/
const PPTX_ELEMENTS = [
  'p:sp',
  'p:cxnSp',
  'p:pic',
  'p:graphicFrame',
  'p:grpSp',
  'p:contentPart',
  'a:tbl',
  'p:transition',
]

/**
 * Counts that a small edit must leave as they were, keyed `<part kind> <element>` and
 * summed over the parts of a kind (header1.xml and header2.xml are `word/headerN.xml`).
 */
export function structure(format, parts) {
  const out = {}
  const add = (key, n) => {
    if (n) out[key] = (out[key] ?? 0) + n
  }
  for (const [name, bytes] of Object.entries(parts)) {
    if (format === 'docx' && DOCX_STORY.test(name)) {
      const xml = primary(text(bytes))
      for (const el of DOCX_ELEMENTS) add(`${kindOf(name)} ${el}`, count(xml, tag(el)))
      add(`${kindOf(name)} fldChar begin`, count(xml, /<w:fldChar\b[^>]*w:fldCharType="begin"/g))
    } else if (format === 'xlsx') {
      if (name === 'xl/workbook.xml') {
        const xml = text(bytes)
        add('workbook sheet', count(xml, tag('sheet')))
        add('workbook definedName', count(xml, tag('definedName')))
      } else if (XLSX_SHEET.test(name)) {
        const xml = text(bytes)
        for (const el of XLSX_SHEET_ELEMENTS) add(`sheets ${el}`, count(xml, tag(el)))
      } else if (/^xl\/(comments\d*|threadedComments\/[^/]+)\.xml$/.test(name)) {
        const xml = text(bytes)
        add('comments comment', count(xml, tag('comment')) + count(xml, tag('threadedComment')))
      } else if (/^xl\/tables\/[^/]+\.xml$/.test(name)) add('tables table', 1)
      else if (/^xl\/charts\/chart\d*\.xml$/.test(name)) add('charts chart', 1)
      else if (/^xl\/pivotTables\/[^/]+\.xml$/.test(name)) add('pivotTables pivotTable', 1)
    } else if (format === 'pptx') {
      if (name === 'ppt/presentation.xml')
        add('presentation sldId', count(text(bytes), tag('p:sldId')))
      else if (PPTX_SLIDE.test(name)) {
        const xml = primary(text(bytes))
        for (const el of PPTX_ELEMENTS) add(`slides ${el}`, count(xml, tag(el)))
        // animation effects, not the timing element: PowerPoint writes an empty main
        // sequence on slides without animations, which a save may leave out
        add('slides animation effect', count(xml, /<(?:[\w.-]+:)?cTn\b[^>]*\bpresetClass=/g))
      } else if (/^ppt\/notesSlides\/[^/]+\.xml$/.test(name)) add('notesSlides part', 1)
      else if (/^ppt\/comments\/[^/]+\.xml$/.test(name))
        add('comments comment', count(text(bytes), /<p(?:188)?:cm[\s>]/g))
      else if (/^ppt\/charts\/chart\d*\.xml$/.test(name)) add('charts chart', 1)
    }
  }
  return out
}

/** `count changed:` problems between two structure counts. */
export function structureChanges(before, after) {
  const problems = []
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const a = before[key] ?? 0
    const b = after[key] ?? 0
    if (a !== b) problems.push(`count changed: ${key} ${a} → ${b}`)
  }
  return problems
}

const REVISION =
  /<w:(ins|del|moveFrom|moveTo|rPrChange|pPrChange|tblPrChange|trPrChange|tcPrChange|sectPrChange|numberingChange|cellIns|cellDel|cellMerge|tblGridChange)\b[^>]*?\bw:id="([^"]*)"/g

/**
 * Id problems of a Word package: a revision id used by two revisions of the stories
 * (Word repairs such a file), a bookmark start without its end or an end without its
 * start, a bookmark id or name used twice. Each kind is listed once with its count.
 */
export function idProblems(format, parts) {
  if (format !== 'docx') return {}
  const revisionIds = new Map()
  const out = {}
  for (const [name, bytes] of Object.entries(parts)) {
    if (!DOCX_STORY.test(name)) continue
    const xml = primary(text(bytes))
    for (const m of xml.matchAll(REVISION)) revisionIds.set(m[2], (revisionIds.get(m[2]) ?? 0) + 1)
    const starts = new Map()
    const ends = new Set()
    const names = new Map()
    for (const m of xml.matchAll(/<w:bookmarkStart\b[^>]*>/g)) {
      const id = /\bw:id="([^"]*)"/.exec(m[0])?.[1]
      const bm = /\bw:name="([^"]*)"/.exec(m[0])?.[1]
      if (id !== undefined) starts.set(id, (starts.get(id) ?? 0) + 1)
      if (bm) names.set(bm, (names.get(bm) ?? 0) + 1)
    }
    for (const m of xml.matchAll(/<w:bookmarkEnd\b[^>]*>/g)) {
      const id = /\bw:id="([^"]*)"/.exec(m[0])?.[1]
      if (id !== undefined) ends.add(id)
    }
    const story = kindOf(name)
    const note = (key, n) => {
      if (n) out[`${story} ${key}`] = (out[`${story} ${key}`] ?? 0) + n
    }
    note('bookmark start without end', [...starts.keys()].filter((id) => !ends.has(id)).length)
    note('bookmark end without start', [...ends].filter((id) => !starts.has(id)).length)
    note('bookmark id used twice', [...starts.values()].filter((n) => n > 1).length)
    note('bookmark name used twice', [...names.values()].filter((n) => n > 1).length)
  }
  const twice = [...revisionIds.values()].filter((n) => n > 1).length
  if (twice) out['revision id used twice'] = twice
  return out
}

const unescapeXml = (s) =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')

// Any prefix: some producers write <x:sheet>, <ns3:Relationship> or ns2:id for r:id.
const RELATIONSHIP = /<(?:[\w.-]+:)?Relationship\b[^>]*>/g
const REL_ID = /\s[\w.-]+:id="([^"]*)"/

/** Relationship targets by id, resolved against the owner's folder. */
function relTargets(rels, folder) {
  const targets = new Map()
  for (const r of text(rels).matchAll(RELATIONSHIP))
    targets.set(
      /\bId="([^"]*)"/.exec(r[0])?.[1],
      resolvePart(folder, /\bTarget="([^"]*)"/.exec(r[0])?.[1] ?? ''),
    )
  return targets
}

/** The part of a workbook's sheet named `name`, from xl/workbook.xml and its relationships. */
export function xlsxSheetPart(parts, name) {
  const targets = relTargets(parts['xl/_rels/workbook.xml.rels'], 'xl/')
  for (const m of text(parts['xl/workbook.xml']).matchAll(/<(?:[\w.-]+:)?sheet\b[^>]*>/g))
    if (unescapeXml(/\bname="([^"]*)"/.exec(m[0])?.[1] ?? '') === name)
      return targets.get(REL_ID.exec(m[0])?.[1])
  return undefined
}

const CALC_CHAIN =
  /^http:\/\/(schemas\.openxmlformats\.org\/officeDocument\/2006|purl\.oclc\.org\/ooxml\/officeDocument)\/relationships\/calcChain$/

/** The calculation chain: the part the workbook's calcChain relationship names (spreadsheet.md). */
export function xlsxCalcChainPart(parts) {
  const rels = text(parts['xl/_rels/workbook.xml.rels']).replace(/<!--[\s\S]*?-->/g, '')
  for (const r of rels.matchAll(RELATIONSHIP)) {
    const attr = (name) => new RegExp(`\\b${name}=(["'])(.*?)\\1`).exec(r[0])?.[2] ?? ''
    if (CALC_CHAIN.test(attr('Type'))) return resolvePart('xl/', attr('Target'))
  }
  return undefined
}

/** A relationship target against its owner's folder (`xl/`, `ppt/`). */
function resolvePart(folder, target) {
  if (target.startsWith('/')) return target.slice(1)
  const stack = folder.split('/').filter(Boolean)
  for (const seg of target.split('/')) {
    if (seg === '..') stack.pop()
    else if (seg && seg !== '.') stack.push(seg)
  }
  return stack.join('/')
}

/** The slide parts in show order, from ppt/presentation.xml and its relationships. */
export function pptxSlideParts(parts) {
  const targets = relTargets(parts['ppt/_rels/presentation.xml.rels'], 'ppt/')
  return [...text(parts['ppt/presentation.xml']).matchAll(/<(?:[\w.-]+:)?sldId\b[^>]*>/g)].map(
    (m) => targets.get(REL_ID.exec(m[0])?.[1]),
  )
}

const relsPartOf = (part) => part.replace(/([^/]*)$/, '_rels/$1.rels')
const folderOf = (part) => part.slice(0, part.lastIndexOf('/') + 1)
const GRAPHIC_FRAME = /<(?:[\w.-]+:)?graphicFrame\b[\s\S]*?<\/(?:[\w.-]+:)?graphicFrame>/g

/**
 * Whether a problem of an edited slide is the conversion of its SmartArt frames with these
 * shape ids to shapes, like PowerPoint's Convert to Shapes (pptx-mapping.md, SmartArt):
 * those diagrams' parts (r:dm, r:lo, r:qs, r:cs and the drawing they point to) and their
 * relationships, the frames, at most two shapes per drawing shape (decision 6), and the
 * content types.
 */
export function pptxDiagramLoss(parts, slide, shapeIds) {
  const slideRels = relTargets(parts[relsPartOf(slide)], folderOf(slide))
  const lost = new Set()
  let frames = 0
  for (const [frame] of text(parts[slide]).matchAll(GRAPHIC_FRAME)) {
    const relIds = /<(?:[\w.-]+:)?relIds\b[^>]*>/.exec(frame)?.[0]
    const id = Number(/<(?:[\w.-]+:)?cNvPr\b[^>]*\bid=["'](\d+)["']/.exec(frame)?.[1])
    if (!relIds || !shapeIds.includes(id)) continue
    frames++
    for (const [, rid] of relIds.matchAll(/\s[\w.-]+:(?:dm|lo|qs|cs)=["']([^"']*)["']/g)) {
      const target = slideRels.get(rid)
      if (!target) continue
      lost.add(target).add(relsPartOf(target))
      for (const inner of relTargets(parts[relsPartOf(target)], folderOf(target)).values())
        lost.add(inner).add(relsPartOf(inner))
    }
  }
  let shapes = 0
  for (const name of lost)
    if (name.endsWith('.xml')) shapes += count(text(parts[name]), /<(?:[\w.-]+:)?sp[\s>/]/g)
  return (problem) => {
    if (!frames) return false
    const part = /^(?:part lost|orphan part dropped): (.+)$/.exec(problem)?.[1]
    if (part) return lost.has(part)
    const m = /^count changed: slides p:(graphicFrame|sp) (\d+) → (\d+)$/.exec(problem)
    if (m) {
      const more = Number(m[3]) - Number(m[2])
      return m[1] === 'graphicFrame' ? more === -frames : more > 0 && more <= 2 * shapes
    }
    return problem === 'untouched part rewritten: [Content_Types].xml'
  }
}

/** An A1 cell or range as zero-based rows and columns. */
function a1Range(ref) {
  const cell = (a1) => {
    const m = /^\$?([A-Z]+)\$?(\d+)$/i.exec(a1) ?? ['', 'A', '1']
    let column = 0
    for (const c of m[1].toUpperCase()) column = column * 26 + c.charCodeAt(0) - 64
    return [Number(m[2]) - 1, column - 1]
  }
  const [from, to = from] = ref.split(':')
  const [top, left] = cell(from)
  const [bottom, right] = cell(to)
  return { top, left, bottom, right }
}

/**
 * Two snapshots' cells (sheet → `row:column` → JSON [value, formula, arrayRef]) without
 * what an edited save's formula-results pass removes (spreadsheet.md, Formula results in
 * the saved file): formula values, and the cells of every array or spill range of either
 * snapshot, whose followers carry neither formula nor range and may shrink.
 */
export function withoutFormulaResults(a, b) {
  const ranges = new Map()
  for (const snapshot of [a, b])
    for (const [sheet, cells] of snapshot)
      for (const cell of cells.values()) {
        const ref = JSON.parse(cell)[2]
        if (ref) ranges.set(sheet, [...(ranges.get(sheet) ?? []), a1Range(ref)])
      }
  // a dynamic-array anchor keeps only its own address as its range on such a save; the
  // snapshot cannot tell it from a fixed array, so any anchor cut to its own cell passes
  const anchorRange = (sheet, key, arrayRef) => {
    const was = a.get(sheet)?.get(key)
    const ref = was && JSON.parse(was)[2]
    return ref && arrayRef === ref.split(':')[0] ? ref : arrayRef
  }
  const strip = (snapshot, saved) =>
    new Map(
      [...snapshot].map(([sheet, cells]) => {
        const kept = new Map()
        for (const [key, cell] of cells) {
          const [, formula, arrayRef] = JSON.parse(cell)
          const [row, column] = key.split(':').map(Number)
          const range = saved && arrayRef ? anchorRange(sheet, key, arrayRef) : arrayRef
          if (formula !== null) kept.set(key, JSON.stringify([null, formula, range]))
          else if (
            !(ranges.get(sheet) ?? []).some(
              (r) => row >= r.top && row <= r.bottom && column >= r.left && column <= r.right,
            )
          )
            kept.set(key, cell)
        }
        return [sheet, kept]
      }),
    )
  return [strip(a, false), strip(b, true)]
}

/** `ids:` problems the save added or made worse. */
export function idChanges(before, after) {
  const problems = []
  for (const [key, n] of Object.entries(after))
    if (n > (before[key] ?? 0)) problems.push(`ids: ${key} (${before[key] ?? 0} → ${n})`)
  return problems
}

/**
 * Parts a save may rewrite. `edited` names the parts the edit was in (a worksheet, a
 * slide, the main document part); the others are bookkeeping a changed file updates.
 */
const MAY_CHANGE = {
  docx: [/^docProps\/(core|app|custom)\.xml$/],
  xlsx: [
    /^docProps\/(core|app|custom)\.xml$/,
    /^xl\/sharedStrings\.xml$/,
    /^xl\/workbook\.xml$/,
    /^xl\/_rels\/workbook\.xml\.rels$/,
    /^\[Content_Types\]\.xml$/,
  ],
  pptx: [/^docProps\/(core|app|custom)\.xml$/],
}

/**
 * Problems of a save against the original package. `edited` is the set of parts the edit
 * was in; without it the save is an unedited one, which must change nothing (an edit
 * whose part could not be found passes an empty set).
 * `lostOk(name)` excuses a lost part the format may drop (Excel's calcChain cache).
 */
export function packageCheck(format, original, saved, { edited: editedParts, lostOk } = {}) {
  const unedited = !editedParts
  const edited = editedParts ?? new Set()
  const problems = []
  const diff = partDiff(original, saved)
  const used = referencedParts(original)
  for (const name of diff.lost) {
    if (lostOk?.(name)) continue
    // a relationships part counts as long as the part it belongs to is used
    const owner = name.replace(/(^|\/)_rels\/([^/]*)\.rels$/, '$1$2')
    const counts = used.has(name) || (owner !== name && (owner === '' || used.has(owner)))
    problems.push(counts ? `part lost: ${name}` : `orphan part dropped: ${name}`)
  }
  for (const name of diff.changed) {
    if (edited.has(name)) continue
    // a rewritten slide writes its relationships again (lost targets show as lost parts)
    if (format === 'pptx' && edited.has(name.replace(/(^|\/)_rels\/([^/]*)\.rels$/, '$1$2')))
      continue
    if (prefixRenamedOnly(original[name], saved[name]))
      problems.push(`namespace prefix renamed: ${name}`)
    else if (unedited) problems.push(`unedited save rewrote: ${name}`)
    else if (!MAY_CHANGE[format].some((re) => re.test(name)))
      problems.push(`untouched part rewritten: ${name}`)
  }
  if (unedited) for (const name of diff.added) problems.push(`unedited save added: ${name}`)
  const xmlParts = {}
  for (const name of [...diff.changed, ...diff.added])
    if (/\.(xml|rels)$/i.test(name)) xmlParts[name] = saved[name]
  // a part the original already had malformed is not the save's doing
  const bad = malformedParts(xmlParts)
  const wasBad = new Set(
    malformedParts(Object.fromEntries(bad.filter((n) => original[n]).map((n) => [n, original[n]]))),
  )
  for (const name of bad) if (!wasBad.has(name)) problems.push(`malformed: ${name}`)
  const touched = new Set(Object.keys(xmlParts))
  const old = new Set(packageProblems(original, touched))
  for (const p of packageProblems(saved, touched)) if (!old.has(p)) problems.push(p)
  problems.push(...structureChanges(structure(format, original), structure(format, saved)))
  problems.push(...idChanges(idProblems(format, original), idProblems(format, saved)))
  if (format === 'docx') problems.push(...bookmarksLost(original, saved))
  return problems
}

/**
 * Whether a part differs only in Word 2007's `ve:` prefix for the markup-compatibility
 * namespace written as `mc:`: same content, other bytes.
 */
function prefixRenamedOnly(before, after) {
  if (!before || !after || Math.abs(before.length - after.length) > 64) return false
  const was = text(before)
  if (!was.includes('xmlns:ve=')) return false
  return (
    was.replace(/\bxmlns:ve=/g, 'xmlns:mc=').replace(/\bve:(?=[A-Za-z])/g, 'mc:') === text(after)
  )
}

/** A bookmark name's kind: Word's own (_GoBack, _Toc, _Ref, _Hlk, other _) or the user's. */
function bookmarkKind(name) {
  if (name === '_GoBack') return '_GoBack'
  const internal = /^_(Toc|Ref|Hlk)/.exec(name)
  if (internal) return `_${internal[1]}`
  return name.startsWith('_') ? 'other internal' : 'user'
}

function bookmarkNames(parts) {
  const names = new Map()
  for (const [name, bytes] of Object.entries(parts)) {
    if (!DOCX_STORY.test(name)) continue
    for (const m of primary(text(bytes)).matchAll(/<w:bookmarkStart\b[^>]*\bw:name="([^"]*)"/g))
      names.set(m[1], bookmarkKind(m[1]))
  }
  return names
}

/**
 * `bookmark lost:` problems by kind with their count: a cross-reference or a table of
 * contents points at a _Ref or _Toc bookmark, a user's link at a user bookmark; Word's
 * _GoBack only marks the last edit.
 */
export function bookmarksLost(original, saved) {
  const after = bookmarkNames(saved)
  const lost = new Map()
  for (const [name, kind] of bookmarkNames(original))
    if (!after.has(name)) lost.set(kind, (lost.get(kind) ?? 0) + 1)
  return [...lost].map(([kind, n]) => `bookmark lost: ${kind} (${n})`)
}

/** Kinds by how much they cost a user, worst first: the report sorts examples by this. */
export const SEVERITY = [
  'crash',
  'oom',
  'timeout',
  'save failed',
  'does not reopen',
  'part lost',
  'malformed',
  'missing target',
  'unknown r:id',
  'no content type',
  'edit missing',
  'marker found',
  'body text changed',
  'deleted text changed',
  'cells lost',
  'cells changed',
  'cells appeared',
  'sheet names changed',
  'slides changed',
  'text changed',
  'bookmark lost',
  'count changed',
  'ids',
  'paragraphs',
  'tables',
  'drawings',
  'reopened editor text differs',
  'untouched part rewritten',
  'unedited save rewrote',
  'unedited save added',
  'orphan part dropped',
  'namespace prefix renamed',
  // a change the spec makes on purpose, listed so its count stays visible
  'by design',
]

/** The kind of a problem string: its text before the first colon or number. */
export function problemKind(problem) {
  const head = String(problem).split(':')[0]
  const known = SEVERITY.find((kind) => head === kind || head.startsWith(`${kind} `))
  return known ?? head.replace(/\s*\d.*$/, '')
}

/**
 * A problem's class for counting: numbers become N and quoted text …, part names stay
 * (header2.xml and header3.xml are one class). A failed run keeps only its message's head.
 */
export function problemClass(problem) {
  return (
    String(problem)
      .split('\n')[0]
      .replace(/'[^']*'|"[^"]*"/g, '…')
      // absolute file paths (a crash's stack), not part names
      .replace(/(?<![\w.-])\/(?:[^\s/]+\/)+[^\s:]*/g, '/…')
      .replace(/\d+/g, 'N')
      .slice(0, 160)
  )
}

/** Rank of a kind (lower is worse); unknown kinds sort after the known ones. */
export function severityRank(kind) {
  const i = SEVERITY.indexOf(kind)
  return i < 0 ? SEVERITY.length : i
}
