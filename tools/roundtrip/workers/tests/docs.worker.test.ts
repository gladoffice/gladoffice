// SPDX-License-Identifier: Apache-2.0
// The Word worker of the round-trip harness (tools/roundtrip/README.md). run.mjs starts it
// under the checked checkout's own apps/docs Vitest config (jsdom, its aliases), so every
// product module below is that checkout's: parseDocx, blocksToPmDoc into a Tiptap editor,
// pmDocToSavePlan, saveDocx and the save's field checks (a refusal is a failed save), the way
// the Docs editor opens and saves. Skipped unless
// RT_LIST names the files to run; one JSON line per file goes to RT_OUT.
import { readFileSync } from 'node:fs'
import { basename } from 'node:path'
import { describe, it, vi } from 'vitest'
import { unzipSync } from 'fflate'
import { compare, mainPart, textOf } from '../../../../apps/docs/tests/helpers/corpus-compare'
import { CorpusTimeout } from '../../../corpus/corpus.mjs'
import { normalizeParts, packageCheck } from '../../checks.mjs'
import { keepSaved, passwordProtected, randomRuns, runList, timed } from '../worker-loop.mjs'
import { differences, editAtRandom, loadEdits } from '../docs-random'
import { randomOf } from '../random'

const repo = process.env.RT_REPO ?? ''

// jsdom has no canvas, so EMF and WMF pictures would fail to convert and parse would leave
// them out, unlike the browser; any picture stands in for the converted one
vi.mock(`${process.env.RT_REPO}/packages/docx-engine/src/metafile.ts`, async (original) => ({
  ...(await original<Record<string, unknown>>()),
  metafileToDataUrl: async () =>
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
}))

const MARKER = 'QZXV'

/* eslint-disable @typescript-eslint/no-explicit-any -- the checked checkout's modules are loaded by path */
type Any = any

async function load() {
  const engine: Any = await import(/* @vite-ignore */ `${repo}/packages/docx-engine/src/index.ts`)
  const convert: Any = await import(
    /* @vite-ignore */ `${repo}/packages/docs-core/src/editor/convert.ts`
  )
  const extensions: Any = await import(
    /* @vite-ignore */ `${repo}/packages/docs-core/src/editor/extensions.ts`
  )
  const large: Any = await import(
    /* @vite-ignore */ `${repo}/apps/docs/src/renderer/large-document.ts`
  )
  const tiptap: Any = await import(
    /* @vite-ignore */ `${repo}/node_modules/@tiptap/core/dist/index.js`
  )
  // the save's field check, as the app runs it after the writer (a checkout without it saves
  // without)
  const fields: Any = await import(
    /* @vite-ignore */ `${repo}/packages/docs-core/src/editor/convert/field-check.ts`
  ).catch(() => null)
  const random = randomRuns.length
    ? {
        by: await loadEdits(repo),
        app: (await import(
          /* @vite-ignore */ `${repo}/apps/docs/src/renderer/doc-bytes.ts`
        )) as Any,
      }
    : null
  return { engine, convert, extensions, large, Editor: tiptap.Editor, fields, random }
}

type Mods = Awaited<ReturnType<typeof load>>

/** Where an edit goes: the position to type at and the marks the typed text takes. */
interface Target {
  pos: number
  marks?: Any[]
}

/** The first text block (with text, when `withText`) for which `inside` holds. */
function findBlock(doc: Any, inside: (node: Any, ancestors: Any[]) => boolean, withText: boolean) {
  let found: Target | null = null
  const walk = (node: Any, pos: number, ancestors: Any[]) => {
    node.forEach((child: Any, offset: number) => {
      if (found) return
      const at = pos + offset
      if (child.isTextblock) {
        if ((!withText || child.textContent.trim()) && inside(child, ancestors))
          found = { pos: at + 1 }
      } else if (!child.isLeaf) walk(child, at + 1, [...ancestors, child])
    })
  }
  walk(doc, 0, [])
  return found as Target | null
}

const inCell = (_node: Any, ancestors: Any[]) =>
  ancestors.some((a) => ['cell', 'header_cell'].includes(a.type.spec.tableRole))

/** An inline content control's first text, or a paragraph of a block content control. */
function findControl(doc: Any): Target | null {
  let found: Target | null = null
  doc.descendants((node: Any, pos: number) => {
    if (found) return false
    if (node.isText && node.marks.some((m: Any) => m.type.name === 'inlineSdt')) {
      found = { pos, marks: node.marks }
      return false
    }
    return true
  })
  return found ?? findBlock(doc, (node) => !!node.attrs?.sdtShell, false)
}

/** Whether `marker` sits inside an element `name` of the part (open tags before it outnumber closes). */
function inside(xml: string, marker: string, name: string): boolean {
  const at = xml.indexOf(marker)
  if (at < 0) return false
  const before = xml.slice(0, at)
  const opens = before.match(new RegExp(`<${name}[\\s>]`, 'g'))?.length ?? 0
  const closes = before.match(new RegExp(`</${name}>`, 'g'))?.length ?? 0
  return opens > closes
}

/** what the app's save reads of the open document (apps/docs, file-actions.ts) */
function appContext(engine: Any, parsed: Any, editor: Any) {
  const state: Record<string, unknown> = {
    editor,
    doc: { parsed },
    comments: parsed.comments,
    sections: engine.readSections(parsed),
    inkAnnotations: [],
    sectionsDirty: [],
    pgNumDirtySections: [],
    sectionHfEdits: {},
    hfLinks: {},
    styleUpserts: {},
  }
  return state
}

async function roundTrip(mods: Mods, file: string) {
  const { engine, convert, extensions, large, Editor, fields, random } = mods
  const bytes = new Uint8Array(readFileSync(file))
  if (passwordProtected(bytes)) return { status: 'refused', reason: 'password-protected' }
  let original: Record<string, Uint8Array>
  let parsed: Any
  try {
    original = normalizeParts(unzipSync(bytes))
    parsed = await timed(engine.parseDocx(bytes))
  } catch (error) {
    if (error instanceof CorpusTimeout) throw error
    return { status: 'refused', reason: String((error as Error)?.message ?? error) }
  }
  const main = mainPart(original)
  const tier = large.openTierFor(large.docWeight(parsed.blocks))
  const open = (doc: Any) => {
    const editor = new Editor({
      // Large files use the same Tiptap document and transactions without laying out every cell in jsdom.
      element: tier === 'normal' ? document.createElement('div') : null,
      extensions: extensions.editorExtensions,
    })
    editor.storage.listNumbering.styles = doc.styles
    editor.storage.listNumbering.docDefaults = doc.docDefaults
    editor.storage.listNumbering.defs = doc.numbering
    // as the app opens a file: a body that ends with a table gets no paragraph after it
    editor
      .chain()
      .setMeta(extensions.TABLE_TRAILING_SKIP, true)
      .setContent(
        convert.blocksToPmDoc(doc.blocks, engine.readSections(doc), convert.pmDocOptions(doc)),
      )
      .run()
    return editor
  }
  /** Saves the editor's document and checks the result; `edited` is the part typed into. */
  const save = async (
    phase: string,
    editor: Any,
    marker: string,
    inDeletion: boolean,
    within?: string,
  ) => {
    const expected = textOf(editor.state.doc)
    const json = editor.getJSON()
    const plan = convert.pmDocToSavePlan(json, parsed.blocks)
    let out: Uint8Array
    try {
      out = await timed(engine.saveDocx(parsed, plan.saveBlocks))
      fields?.checkFields(parsed.internal.originalBytes, out, fields.heldFields(json))
    } catch (error) {
      return { problems: [`save failed: ${String((error as Error)?.message ?? error)}`] }
    }
    if (!marker && out === bytes) return { problems: [], identical: true, regenerated: 0 }
    const saved = normalizeParts(unzipSync(out))
    const problems = new Set<string>([
      ...compare(original, saved, marker, inDeletion),
      ...packageCheck('docx', original, saved, {
        edited: marker ? new Set([main]) : undefined,
      }),
    ])
    if (within && marker) {
      const xml = new TextDecoder().decode(saved[main] ?? new Uint8Array())
      if (xml.includes(marker) && !inside(xml, marker, within))
        problems.add(`edit missing: the typed text is outside its ${within}`)
    }
    try {
      const reopened = await timed(engine.parseDocx(out))
      const pm = editor.schema.nodeFromJSON(
        convert.blocksToPmDoc(
          reopened.blocks,
          engine.readSections(reopened),
          convert.pmDocOptions(reopened),
        ),
      )
      if (textOf(pm) !== expected) problems.add('reopened editor text differs')
    } catch (error) {
      problems.add(`does not reopen: ${String((error as Error)?.message ?? error)}`)
    }
    keepSaved(file, phase, out, [...problems])
    return { problems: [...problems], identical: false, regenerated: plan.changedCount }
  }
  const edit = async (
    phase: string,
    find: (doc: Any) => Target | null,
    within?: string,
  ): Promise<string[] | null> => {
    // each edit starts from the file as opened
    const editor = open(parsed)
    try {
      const target = find(editor.state.doc)
      if (!target) return null
      const tr = target.marks
        ? editor.state.tr.insert(target.pos, editor.schema.text(MARKER, target.marks))
        : editor.state.tr.insertText(MARKER, target.pos)
      editor.view.dispatch(tr)
      const at = editor.state.doc.resolve(target.pos)
      let inDeletion = !!at.nodeAfter?.marks.some((mark: Any) => mark.type.name === 'del')
      for (let depth = at.depth; depth > 0 && !inDeletion; depth--)
        inDeletion = at.node(depth).attrs.blockRevision?.kind === 'del'
      return (await save(phase, editor, MARKER, inDeletion, within)).problems
    } finally {
      editor.destroy()
    }
  }
  /** some ordinary edits, saved as the app saves: the file opens as the editor showed it */
  const atRandom = async (seed: number) => {
    const editor = open(parsed)
    try {
      const opened = editor.state.doc
      const { by, app } = random!
      const did = editAtRandom(editor, randomOf(basename(file), seed), by)
      if (!did.length) return null
      const edited = editor.state.doc
      const problems = new Set<string>()
      let out: Uint8Array | undefined
      try {
        out = await timed(
          app.buildDocBytes(appContext(engine, parsed, editor), { embedFonts: false }),
        )
      } catch (error) {
        problems.add(`save failed: ${String((error as Error)?.message ?? error)}`)
      }
      if (out) {
        const saved = normalizeParts(unzipSync(out))
        // what an edit deleted takes its parts, bookmarks and counts with it
        for (const problem of packageCheck('docx', original, saved, { edited: new Set([main]) }))
          if (/^(malformed|missing target|unknown r:id|no content type|ids)/.test(problem))
            problems.add(problem)
        try {
          const again = await timed(engine.parseDocx(out))
          const json = convert.blocksToPmDoc(
            again.blocks,
            engine.readSections(again),
            convert.pmDocOptions(again),
          )
          for (const problem of differences(
            opened,
            edited,
            editor.schema.nodeFromJSON(json).toJSON(),
          ))
            problems.add(problem)
        } catch (error) {
          problems.add(`does not reopen: ${String((error as Error)?.message ?? error)}`)
        }
        keepSaved(file, `random-${seed}`, out, [...problems])
      }
      return { seed, did, problems: [...problems] }
    } finally {
      editor.destroy()
    }
  }
  const editor = open(parsed)
  let unchanged
  try {
    unchanged = await save('unedited', editor, '', false)
  } finally {
    editor.destroy()
  }
  const sequences: { seed: number; did: string[]; problems: string[] }[] = []
  for (const seed of randomRuns) {
    const sequence = await atRandom(seed)
    if (sequence) sequences.push(sequence)
  }
  const edits = {
    ...(sequences.length
      ? { random: [...new Set(sequences.flatMap(({ problems }) => problems))] }
      : {}),
    paragraph: await edit('paragraph', (doc) => findBlock(doc, () => true, true)),
    cell: await edit(
      'cell',
      (doc) => findBlock(doc, inCell, true) ?? findBlock(doc, inCell, false),
      'w:tc',
    ),
    control: await edit('control', findControl, 'w:sdt'),
  }
  return {
    status: 'opened',
    tier,
    unchanged: unchanged.problems,
    identical: unchanged.identical,
    regenerated: unchanged.regenerated,
    edits,
    ...(randomRuns.length
      ? { sequences: sequences.filter(({ problems }) => problems.length) }
      : {}),
  }
}

describe.skipIf(!process.env.RT_LIST)('round-trip harness', () => {
  it('docx files round-trip', { timeout: 0 }, async () => {
    const mods = await load()
    await runList('docx', (file) => roundTrip(mods, file))
  })
})
