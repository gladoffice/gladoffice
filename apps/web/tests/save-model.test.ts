// @vitest-environment jsdom
// SPDX-License-Identifier: Apache-2.0
// The save model test (docs/spec/shell.md, Save state): random sequences of edits, saves,
// failures, other programs' writes, closes, crashes and restarts against the real workspace
// code and platform (save-model-world.ts). What must hold: no edit is lost, nothing is
// overwritten unasked, what the dot shows is true, a failed or cancelled save changes nothing.
// A longer run: SAVE_MODEL_RUNS=2000 SAVE_MODEL_SEED=1; one sequence again: SAVE_MODEL_RUNS=1
// with the seed it named.
import { afterEach, expect, it, vi } from 'vitest'
import type { EditorKind } from '@gladoffice/platform'
import {
  type Fault,
  type PlayedEditor,
  type Process,
  type Tab,
  World,
  encode,
  random,
} from './save-model-world'

type Random = ReturnType<typeof random>
interface Step {
  op: string
  seed: number
  /** a second one, started while the first runs */
  also?: string
  crash?: boolean
}

const ready = (process: Process) =>
  [...process.editors.values()].filter(({ tab }) => !tab.closed && !tab.closing && tab.mounted)
const agentError = { agent: true, onError: () => {} }

/** what a person, an agent or another program does; undefined when it cannot be done now */
const OPS: Record<string, (world: World, process: Process, r: Random) => unknown> = {
  type: (world, process, r) =>
    each(process, r, (editor) => {
      if (!editor.tab.openElsewhere) world.type(editor)
    }),
  save: (_w, process, r) => saves(process, r, (tab) => process.shell.saveTab(tab)),
  saveAs: (world, process, r) => {
    world.asked.saveAs = true
    return saves(process, r, (tab) => process.shell.saveTab(tab, true))
  },
  saveFormat: (world, process, r) => {
    world.asked.saveAs = true
    return saves(process, r, (tab, { formats }) =>
      process.shell.saveTab(tab, true, { ...agentError, format: r.pick(formats).id }),
    )
  },
  agentSave: (world, process, r) => {
    world.asked.agent = true
    return saves(process, r, (tab) => process.shell.saveTab(tab, false, agentError))
  },
  failingSave: (world, process, r) => {
    world.fail(r.pick<Fault>(['capture', 'hang', 'write', 'storage', 'permission']))
    return saves(process, r, (tab) =>
      process.shell.saveTab(tab, (world.asked.saveAs ||= r.chance(0.2))),
    )
  },
  outside: (world, _p, r) => {
    const name = r.pick([...world.disk.keys()])
    world.outside(name)
  },
  wait: (_w, process, r) => process.advance(r.pick([300, 2000, 16_000, 130_000])),
  close: (_w, process, r) => each(process, r, ({ tab }) => process.shell.closeTab(tab)),
  discard: (world, process, r) =>
    each(process, r, ({ tab }) => {
      world.discards(process)
      return process.shell.closeTab(tab, { discard: true })
    }),
  open: (world, process, r) => openDisk(world, process, r.pick([...world.disk.keys()])),
  // a text file in Docs, whose recovery copy is a Word document
  openText: (world, process) => {
    if (!world.disk.has('n.txt')) world.disk.set('n.txt', 'txt::n')
    world.seen.add('n')
    return openDisk(world, process, 'n.txt', 'docs')
  },
  recent: (_w, process, r) => {
    const file = r.pick(process.shell.recent.files)
    return file && process.shell.openRecent(file)
  },
  fresh: (_w, process, r) =>
    void process.shell.createTab(r.pick<EditorKind>(['docs', 'sheets', 'image'])),
  duplicate: (_w, process, r) => each(process, r, ({ tab }) => process.shell.duplicateTab(tab)),
  rename: (world, process, r) =>
    each(process, r, ({ tab }) => process.shell.renameTab(tab, world.word('name'))),
  // File › Inspect document… › Remove (HiddenDataDialog.svelte)
  inspect: (_w, process, r) =>
    each(process, r, async ({ tab }) => {
      if (!process.tabs.hiddenDataKind(tab)) return
      const file = await process.shell.captureTab(tab).catch(() => undefined)
      if (!file) return
      const rev = process.shell.captureRev(file) ?? tab.editRev
      await process.gate()
      await process.tabs.reopenUnsaved(tab, file, {
        carried: true,
        canClose: () => !tab.closed && tab.editRev <= rev,
      })
    }),
  // Version history… › Restore (versions/actions.ts); an agent's may be aborted
  restore: (world, process, r) =>
    each(process, r, async ({ tab }) => {
      const own = tab.file
      // a linked picture has no versions of its own
      if (!own || tab.link) return
      // a tab restored from the notice knows no path before its first save
      const path = () => process.platform.files.path?.(own.id) ?? own.name
      const old = world.word('old')
      const before = world.disk.get(path())
      let aborted = false
      const canClose = () => !tab.closed && !aborted
      const bytes = encode(`${own.name.split('.').pop()}::${old}`)
      const restoring = process.tabs.reopenUnsaved(tab, { ...own, bytes }, { canClose })
      if (r.chance(0.3)) void process.gate().then(() => (aborted = true))
      await restoring
      // a Save in its question wrote the file, or made another one the tab's
      world.mayReplace.set(old, [before, world.disk.get(path())])
    }),
  // an outside agent took the content, wrote it itself and says so (document_mark_saved)
  outsideSave: (world, process, r) =>
    each(process, r, async ({ tab }) => {
      const file = await process.shell.captureTab(tab).catch(() => undefined)
      if (!file) return
      const revision = tab.editRev
      await process.gate()
      const extension = file.name.split('.').pop()!
      const name = `${world.word('agent')}.${extension}`
      world.asked.picked.add(name)
      world.written(name, new TextDecoder().decode(file.bytes))
      await process.shell.markTabSaved(tab, { ...file, name }, revision).catch(() => {})
    }),
  part: (_w, process, r) =>
    each(process, r, (editor) => {
      if (editor.tab.kind === 'docs' && editor.doc.words.length)
        editor.openPart(r.pick(editor.doc.words), r.pick(['png', 'svg', 'svg']))
    }),
  // the picture of a linked tab is deleted from its document; its Save offers Save As
  deletePart: async (world, process, r) => {
    const parts = ready(process).filter(({ tab }) => tab.link && tab.dirty)
    if (!parts.length) return
    const { tab } = r.pick(parts)
    const host = ready(process).find((editor) => editor.tab.id === tab.link!.hostId)
    if (!host) return
    host.deleteParts()
    await process.shell.saveTab(tab)
    const { actions } = world.notices.find(({ text }) => /gone/i.test(text)) ?? {}
    world.asked.saveAs = true
    actions?.[0]!.run()
  },
  // File › Open with: the document in an editor of its format, in the tab's place
  openWith: (world, process, r) =>
    each(process, r, async ({ tab }) => {
      if (r.chance(0.3)) world.fail('load')
      const played: EditorKind[] = ['docs', 'sheets', 'code', 'svg']
      const kinds = process.tabs
        .fileMenuState(tab)
        .openWith.flatMap(({ kind, current }) =>
          current ? [] : played.filter((each) => each === kind),
        )
      if (kinds.length) await process.tabs.openWith(tab, r.pick(kinds))
      else await process.tabs.reopenTab(tab, tab.kind)
    }),
  retry: (_w, process) =>
    process.open().forEach((tab) => {
      if (tab.failure) process.tabs.retryTab(tab)
    }),
  // a file this window shows is edited in another one, which then saves, goes on or closes
  otherWindow: async (world, process, r) => {
    const { other } = world
    if (!other) {
      const shown = ready(process).flatMap(({ tab }) => {
        const path = !tab.link && tab.file && process.platform.files.path?.(tab.file.id)
        return path ? [{ tab, path }] : []
      })
      if (shown.length) {
        const { tab, path } = r.pick(shown)
        await world.otherOpens(tab, path)
      }
    } else if (!other.opened) return
    else if (!other.holds) other.close()
    else if (r.chance(0.5)) await other.edit()
    else {
      await other.save()
      if (!other.copied && r.chance(0.5)) other.close()
    }
  },
  editHere: async (_w, process, r) => {
    const { takeOver } = await import('../src/lib/workspace/file-lock')
    const elsewhere = ready(process).filter(({ tab }) => tab.openElsewhere)
    if (elsewhere.length) takeOver(r.pick(elsewhere).tab)
  },
  // the browser's storage is full, until there is room again
  storageFull: (world) => {
    world.full = !world.full
    world.trace.push(world.full ? '  storage is full' : '  storage has room')
  },
  hide: (_w, process) => {
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    process.fire('visibilitychange')
    hidden.mockRestore()
  },
}
async function openDisk(world: World, process: Process, name: string, kind?: EditorKind) {
  process.allowed.add(name)
  const { files } = process.platform
  const opening = world.pickers
    ? files.openHandles([process.handleOf(name) as never]).then(([file]) => file!)
    : files.fromFile(new File([world.disk.get(name)!], name, { lastModified: 1 }))
  // storage that fails opens nothing, and the app says so
  const opened = await opening.catch(() => undefined)
  if (opened) await process.shell.openFile(opened, kind ? { kind } : {})
}
function each<T>(process: Process, r: Random, run: (editor: PlayedEditor) => T): T | undefined {
  const open = ready(process)
  return open.length ? run(r.pick(open)) : undefined
}
const saves = (
  process: Process,
  r: Random,
  save: (tab: Tab, editor: PlayedEditor) => Promise<boolean>,
) =>
  each(process, r, async (editor) => ({ tab: editor.tab, saved: await save(editor.tab, editor) }))

const WEIGHTS: [string, number][] = [
  ['type', 14],
  ['save', 14],
  ['saveAs', 6],
  ['saveFormat', 3],
  ['agentSave', 2],
  ['failingSave', 6],
  ['outside', 5],
  ['wait', 10],
  ['close', 5],
  ['discard', 1],
  ['open', 5],
  ['openText', 4],
  ['recent', 2],
  ['fresh', 3],
  ['duplicate', 2],
  ['rename', 3],
  ['inspect', 3],
  ['restore', 3],
  ['outsideSave', 2],
  ['part', 3],
  ['deletePart', 4],
  ['openWith', 9],
  ['retry', 4],
  ['hide', 2],
  ['quit', 4],
  ['reload', 2],
  ['otherWindow', 6],
  ['editHere', 2],
  ['storageFull', 2],
]
const BAG = WEIGHTS.flatMap(([op, weight]) => Array.from({ length: weight }, () => op))

function sequence(seed: number, length: number): Step[] {
  const r = random(seed)
  return Array.from({ length }, () => ({
    op: r.pick(BAG),
    seed: Math.floor(r.next() * 2 ** 31),
    ...(r.chance(0.2) ? { also: r.pick(BAG) } : {}),
    ...(r.chance(0.12) ? { crash: true } : {}),
  }))
}

const state = (tab: Tab) =>
  [tab.file?.id, tab.file?.name, tab.seed?.id, tab.title, tab.dirty, tab.asks?.saveAsFirst].join()

async function restart(world: World) {
  world.afterCrash()
  let restored = await world.start()
  // killed while it starts
  if (!restored.alive) restored = await world.start()
  await offered(world, restored)
  world.checkRestored()
}
/** the person takes what the app offers to restore */
async function offered(world: World, process: Process) {
  for (const { text, actions } of world.notices)
    if (text.startsWith('recoveryAvailable')) actions[0]!.run()
  world.notices = []
  await process.settle()
  await process.mountAll()
  await process.settle()
}

async function play(steps: Step[], seed: number): Promise<World> {
  const world = new World()
  // the editor Open with chose for a format
  localStorage.clear()
  const first = random(seed)
  world.pickers = first.chance(0.85)
  for (const [name, text] of [
    ['a.docx', 'docx::a'],
    ['b.docx', `docx:${first.pick(['', 'signed', 'locked', 'newer'])}:b`],
    ['c.csv', 'csv::c'],
    ['d.png', 'png::d'],
    // not drawn, so that the seeds TODO.md names play as before
    ...(seed % 11 ? [] : [['o.odt', 'odt:newer:o']]),
  ] as [string, string][]) {
    world.disk.set(name, text)
    if (/signed|locked|newer/.test(text)) world.marked.add(name)
    world.seen.add(name[0]!)
  }
  world.begin(first)
  await world.start()
  await OPS.open!(world, world.process, first)
  await world.process.settle()
  await world.process.mountAll()
  for (const step of steps) {
    const { process } = world
    const r = random(step.seed)
    world.trace.push([step.op, step.also, step.crash && 'crash'].filter(Boolean).join(' + '))
    world.begin(r, {
      typing: r.chance(step.op === 'inspect' ? 0.8 : 0.35) ? 0.15 : 0,
      crash: step.crash ? 1 + Math.floor(r.next() * 25) : Infinity,
      closing: step.op === 'inspect',
    })
    if (step.op === 'quit' || step.op === 'reload') {
      if (step.op === 'reload') {
        const agreed = process.shell.readyToReload()
        await process.settle()
        await process.advance(100)
        if (!(await Promise.race([agreed, process.settle().then(() => false)]))) continue
      } else {
        OPS.hide!(world, process, r)
        await process.settle()
        // the browser asks; most people stay
        if (process.fire('beforeunload') && r.chance(0.6)) continue
      }
      process.end()
      if (r.chance(0.2)) world.fail('load')
      await restart(world)
    } else {
      const before = new Map(process.shell.workspace.tabs.map((tab) => [tab, state(tab)]))
      let outcome: { tab: Tab; saved: boolean } | undefined
      const run = Promise.resolve(OPS[step.op]!(world, process, r)).then(
        (value) => (outcome = value as typeof outcome),
      )
      const also = step.also && OPS[step.also]
      if (also) void Promise.resolve().then(() => also(world, process, r))
      await Promise.race([run, process.crashed, process.settle()])
      await process.settle()
      if (!process.alive) await restart(world)
      else {
        const { tab, saved } = outcome ?? {}
        if (tab && saved === false && !also && !world.typed) {
          if (world.writes) world.fault('a save that failed wrote a file')
          if (before.get(tab) !== state(tab)) world.fault('a save that failed changed the tab')
        }
        if (tab && saved && !also && !world.typed && !tab.savedCopy && !tab.closed && tab.dirty)
          world.fault('a save left the tab unsaved')
        world.forgiveDiscarded()
        await process.mountAll()
        // the lock follows a reopened tab a moment later, sooner than a person's next action
        if (world.other) await process.advance(300)
        await process.settle()
      }
    }
    world.check(process !== world.process)
    world.endStep()
    if (world.faults.length) break
  }
  // work 40 s old survives a crash
  if (!world.faults.length && world.process.alive) {
    world.begin(first)
    world.trace.push('20 s, then the app is killed')
    world.full = false
    // a save whose editor never answers ends first
    await world.process.advance(130_000)
    await world.process.advance(20_000)
    await world.process.advance(20_000)
    world.begin(first)
    for (const word of world.owed)
      if (!world.durable().has(word)) world.fault('work 40 s old is in no recovery copy')
    world.process.end()
    await restart(world)
    world.endStep()
  }
  world.process.end()
  vi.unstubAllGlobals()
  return world
}

/** the shortest part of `steps` that still shows one of `faults` */
async function shrink(steps: Step[], seed: number, faults: string[]) {
  let best = steps
  let last: World | undefined
  for (let at = best.length - 1; at >= 0; at--) {
    const without = best.filter((_, index) => index !== at)
    const world = await play(without, seed)
    if (world.faults.some((fault) => faults.includes(fault))) {
      best = without
      last = world
    }
  }
  return last
}

afterEach(() => void vi.unstubAllGlobals())

const RUNS = Number(process.env.SAVE_MODEL_RUNS ?? 40)
const SEED = Number(process.env.SAVE_MODEL_SEED ?? 20261224)
const RUN_TIME = Math.max(600_000, RUNS * 5_000)

it(
  'random edits, saves, failures, outside changes, closes, crashes and restarts keep the promises',
  async () => {
    const found = new Map<string, { seed: number; count: number; trace: string }>()
    for (let run = 0; run < RUNS; run++) {
      const seed = SEED + run
      const steps = sequence(seed, 14)
      const world = await play(steps, seed)
      for (const fault of new Set(world.faults)) {
        const before = found.get(fault)
        if (before) before.count += 1
        else {
          const small = (await shrink(steps, seed, [fault])) ?? world
          found.set(fault, { seed, count: 1, trace: small.trace.join('\n') })
        }
      }
    }
    expect(
      [...found]
        .map(([fault, { seed, count, trace }]) => `${fault} (${count}×, seed ${seed})\n${trace}`)
        .join('\n\n'),
    ).toBe('')
  },
  RUN_TIME,
)

// ---- the faults the random sequences or a review found, each played on its own

/** the app with these files on disk, the first of them open */
async function opened(
  files: Record<string, string>,
  answers?: Partial<Pick<World, 'answerClose'>>,
) {
  const world = Object.assign(new World(), answers)
  for (const [name, text] of Object.entries(files)) world.disk.set(name, text)
  world.begin(random(1))
  await world.start()
  const name = Object.keys(files)[0]!
  const { process } = world
  process.allowed.add(name)
  const [file] = await process.platform.files.openHandles([process.handleOf(name) as never])
  await process.shell.openFile(file!)
  await process.settle()
  await process.mountAll()
  await process.settle()
  return { world, process, tab: process.open()[0]!, editor: [...process.editors.values()][0]! }
}
const holding = (tab: Tab, text: string) => ({ ...tab.file!, bytes: encode(text) })

it("a Save cancelled right after Restore leaves the editing window's recovery copy", async () => {
  const { world, process, tab, editor } = await opened({ 'c.csv': 'csv::c' })
  world.type(editor)
  await process.advance(20_000)
  await world.otherOpens(tab, 'c.csv')
  await process.shell.closeTab(tab, { discard: true })
  await process.advance(300)
  process.end()
  const next = await world.start()
  world.notices.find(({ text }) => text.startsWith('recoveryAvailable'))!.actions[0]!.run()
  await next.settle()
  await next.mountAll()
  await world.other!.edit()
  const theirs = world.other!.copy()!
  const [restored] = next.open()
  // it has not asked for the file's lock yet
  expect(restored!.openElsewhere).toBeFalsy()
  world.answerPicker = () => undefined
  expect(await next.shell.saveTab(restored!)).toBe(false)
  await next.settle()
  expect(world.other!.copy()).toEqual(theirs)
})

it('a crash right after a Save As leaves no question where to save', async () => {
  const { world, process, tab, editor } = await opened({ 'c.csv': 'csv::c' })
  world.type(editor)
  await process.advance(20_000)
  tab.asks = { saveAsFirst: true }
  // of the app under test, not the last one's
  const { scheduleSession } = await import('../src/lib/workspace/state.svelte')
  scheduleSession(true)
  await process.settle()
  world.answerPicker = (name) => (world.asked.picked.add(name), name)
  expect(await process.shell.saveTab(tab)).toBe(true)
  await process.settle()
  process.end()
  await restart(world)
  expect(world.process.open().map((open) => open.asks?.saveAsFirst)).toEqual([undefined])
})

it('an edit made while Inspect document removes the recovery copy is copied again', async () => {
  const { world, process, tab, editor } = await opened({ 'a.docx': 'docx::a' })
  world.type(editor)
  await process.advance(20_000)
  const rev = tab.editRev
  const removing = process.tabs.reopenUnsaved(tab, holding(tab, 'docx::a e1'), {
    carried: true,
    canClose: () => tab.editRev <= rev,
  })
  world.type(editor)
  await removing
  await process.advance(20_000)
  await process.advance(20_000)
  expect(process.open()).toEqual([tab])
  expect([...world.durable()]).toEqual(expect.arrayContaining(['e1', 'e2']))
})

it('a tab reopened with its unsaved work is never without a recovery copy', async () => {
  const { world, process, tab, editor } = await opened({ 'a.docx': 'docx::a' })
  world.type(editor)
  await process.advance(20_000)
  expect(world.durable()).toContain('e1')
  await process.tabs.reopenUnsaved(tab, holding(tab, 'docx::a e1'), { carried: true })
  await process.settle()
  expect(world.durable()).toContain('e1')
})

it('a linked tab keeps its recovery copy until its document has one', async () => {
  const { world, process, editor } = await opened({ 'a.docx': 'docx::a' })
  editor.openPart('a')
  await process.settle()
  await process.mountAll()
  const part = [...process.editors.values()][1]!
  world.type(part)
  await process.advance(20_000)
  expect(world.durable()).toContain('e1')
  expect(await process.shell.saveTab(part.tab)).toBe(true)
  expect(editor.doc.words).toContain('e1')
  expect(world.durable()).toContain('e1')
})

/** a document whose picture, open in a linked tab, has the edit e1 and a recovery copy */
async function linkedPart() {
  const found = await opened({ 'a.docx': 'docx::a' })
  const { world, process, editor } = found
  editor.openPart('a')
  await process.settle()
  await process.mountAll()
  const part = [...process.editors.values()][1]!
  world.type(part)
  await process.advance(20_000)
  const copies = () => process.platform.autosave.list()
  expect(await copies()).toHaveLength(1)
  return { ...found, part, copies }
}

it('a linked tab typed in as the page goes comes back unsaved, so closing it asks', async () => {
  const { world, process, editor } = await opened({ 'a.docx': 'docx::a' })
  editor.openPart('a')
  await process.settle()
  await process.mountAll()
  await process.advance(300)
  world.type([...process.editors.values()][1]!)
  OPS.hide!(world, process, random(1))
  await process.settle()
  process.end()
  await restart(world)
  const part = world.process.open()[1]!
  expect([world.process.editors.get(part)!.doc.words, part.dirty]).toEqual([['a', 'e1'], true])
})

it('a linked tab closed right after its Save leaves its work in a copy until its document has one', async () => {
  const { world, process, editor, part, copies } = await linkedPart()
  const { save } = editor.handle
  let answer = () => {}
  editor.handle.save = async (options) => {
    await new Promise<void>((resolve) => (answer = resolve))
    return save(options)
  }
  expect(await process.shell.saveTab(part.tab)).toBe(true)
  await process.shell.closeTab(part.tab)
  await process.settle()
  expect(world.durable()).toContain('e1')
  answer()
  await process.settle()
  expect(world.durable()).toContain('e1')
  expect(await copies()).toHaveLength(1)
})

it.each(['cannot be copied', 'is being copied'])(
  "a linked tab's copy does not outlive its document's Save, though the document %s meanwhile",
  async (when) => {
    const { world, process, tab, editor, part, copies } = await linkedPart()
    const { save } = editor.handle
    let answer = () => {}
    editor.handle.save = async (options) => {
      if (when === 'cannot be copied') throw new Error('busy')
      const capture = save(options)
      await new Promise<void>((resolve) => (answer = resolve))
      return capture
    }
    if (when === 'is being copied') {
      world.type(editor)
      void process.shell.autosave(tab)
      await process.settle()
    }
    expect(await process.shell.saveTab(part.tab)).toBe(true)
    await process.shell.closeTab(part.tab)
    editor.handle.save = save
    answer()
    await process.settle()
    expect(world.durable()).toContain('e1')
    expect(await process.shell.saveTab(tab)).toBe(true)
    await process.settle()
    expect(await copies()).toEqual([])
  },
)

it('a Save As of a linked tab leaves no edit its document lacks behind a saved dot', async () => {
  const { world, process, editor } = await opened({ 'a.docx': 'docx::a' })
  editor.openPart('a')
  await process.settle()
  await process.mountAll()
  const part = [...process.editors.values()][1]!
  world.type(part)
  world.answerPicker = () => 'copy.png'
  expect(await process.shell.saveTab(part.tab, true, { agent: true, format: 'png' })).toBe(true)
  expect(part.tab.dirty || !part.tab.link).toBe(true)
})

it('a signed file behind a password is not replaced unasked after a restart', async () => {
  const { world, process, editor } = await opened({ 'a.docx': 'docx:locked:a' })
  world.type(editor)
  await process.advance(20_000)
  process.end()
  const next = await world.start()
  const tab = next.open()[0]!
  next.allowed.add('a.docx')
  world.answerType = () => undefined
  await next.shell.saveTab(tab)
  expect(world.disk.get('a.docx')).toBe('docx:locked:a')
})

it('a signed file behind a password saved with no change still asks once a version is restored', async () => {
  const { world, process, tab } = await opened({ 'a.docx': 'docx:locked:a' })
  // unsaved work a crash took: the tab says unsaved, and its editor shows the file as it was
  tab.savedRev = -1
  world.answerType = (_, current) => current
  world.answerPicker = () => 'a.docx'
  expect(await process.shell.saveTab(tab)).toBe(true)
  expect(world.disk.get('a.docx')).toBe('docx:locked:a')
  const next = (await process.tabs.reopenUnsaved(tab, holding(tab, 'docx::old')))!
  await process.mountAll()
  await process.settle()
  expect(next.mounted).toBe(true)
  world.answerType = () => undefined
  await process.shell.saveTab(next)
  expect(world.disk.get('a.docx')).toBe('docx:locked:a')
})

it("a signed file behind a password still asks after an outside tool's save of it unchanged", async () => {
  const { world, process, tab, editor } = await opened({ 'a.docx': 'docx:locked:a' })
  const saved = async () => {
    const file = await process.shell.captureTab(tab)
    await process.shell.markTabSaved(tab, { ...file, name: 'b.docx' }, tab.editRev)
    await process.settle()
    return tab.asks?.signedInside
  }
  expect(await saved()).toBe(true)
  // an edit ends the signature, so the file it writes has none
  world.type(editor)
  expect(await saved()).toBeUndefined()
})

it('a duplicate of a signed file behind a password still asks once it is saved unchanged', async () => {
  const { world, process, tab } = await opened({ 'a.docx': 'docx:locked:a' })
  await process.shell.duplicateTab(tab)
  await process.settle()
  await process.mountAll()
  await process.settle()
  const copy = process.open()[1]!
  world.answerPicker = () => 'b.docx'
  expect(await process.shell.saveTab(copy)).toBe(true)
  expect([world.disk.get('b.docx'), copy.asks?.signedInside]).toEqual(['docx:locked:a', true])
})

it('a duplicate of an .odt that lost something warns on its first Save, as the original does', async () => {
  const { world, process, tab } = await opened({ 'o.odt': 'odt:newer:o' })
  await process.shell.duplicateTab(tab)
  await process.settle()
  await process.mountAll()
  await process.settle()
  const asked = vi.fn((_formats: unknown, _current?: unknown) => undefined)
  world.answerType = asked
  world.answerPicker = () => 'o.odt'
  for (const each of process.open()) expect(await process.shell.saveTab(each)).toBe(false)
  expect(asked).toHaveBeenCalledTimes(2)
  expect(world.disk.get('o.odt')).toBe('odt:newer:o')
})

it('a duplicate of an .odt that lost something warns after its Save As under another name too', async () => {
  const { world, process, tab } = await opened({ 'o.odt': 'odt:newer:o' })
  world.answerType = (_formats, current) => current
  world.answerPicker = () => 'moved.odt'
  expect(await process.shell.saveTab(tab, true)).toBe(true)
  await process.settle()
  await process.shell.duplicateTab(process.open()[0]!)
  await process.settle()
  await process.mountAll()
  await process.settle()
  const asked = vi.fn((_formats: unknown, _current?: unknown) => undefined)
  world.answerType = asked
  world.answerPicker = () => 'o.odt'
  expect(await process.shell.saveTab(process.open()[1]!)).toBe(false)
  expect(asked).toHaveBeenCalledOnce()
  expect(world.disk.get('o.odt')).toBe('odt:newer:o')
})

it('a rename while a save runs that makes it ask where still says what an .odt loses', async () => {
  const { world, process, tab, editor } = await opened({ 'o.odt': 'odt::o' })
  world.type(editor)
  const asked = vi.fn((_formats: unknown, _current?: unknown) => undefined)
  world.answerType = asked
  world.answerPicker = () => 'o.odt'
  const send = tab.send.bind(tab)
  tab.send = (message) => {
    // what a rename leaves when nothing names the file on disk any more (renameTab)
    if (message.type === 'serialize' && !message.background)
      tab.asks = { ...tab.asks, saveAsFirst: true }
    send(message)
  }
  expect(await process.shell.saveTab(tab)).toBe(false)
  expect(asked).toHaveBeenCalledOnce()
  expect(world.disk.get('o.odt')).toBe('odt::o')
})

it('a save waits for a rename still being stored, which may make it ask where', async () => {
  const { world, process, tab, editor } = await opened({ 'o.odt': 'odt::o' })
  world.type(editor)
  const asked = vi.fn((_formats: unknown, _current?: unknown) => undefined)
  world.answerType = asked
  world.answerPicker = () => 'o.odt'
  let stored = (_outcome: 'save-as') => {}
  process.platform.files.rename = () => new Promise((resolve) => (stored = resolve))
  void process.shell.renameTab(tab, 'other')
  const saving = process.shell.saveTab(tab)
  await process.settle()
  expect(asked).not.toHaveBeenCalled()
  stored('save-as')
  expect(await saving).toBe(false)
  expect(asked).toHaveBeenCalledOnce()
  expect(world.disk.get('o.odt')).toBe('odt::o')
})

it('a duplicate of an .odt that lost nothing asks only where to save', async () => {
  const { world, process, tab } = await opened({ 'o.odt': 'odt::o' })
  await process.shell.duplicateTab(tab)
  await process.settle()
  await process.mountAll()
  await process.settle()
  const asked = vi.fn((_formats: unknown, _current?: unknown) => undefined)
  world.answerType = asked
  world.answerPicker = () => 'p.odt'
  expect(await process.shell.saveTab(process.open()[1]!)).toBe(true)
  expect(asked).not.toHaveBeenCalled()
})

it('a version restored after Save in its question asks nothing about its own file', async () => {
  const { world, process, tab, editor } = await opened(
    { 'a.docx': 'docx::a' },
    { answerClose: () => 'save' },
  )
  world.type(editor)
  const next = (await process.tabs.reopenUnsaved(tab, holding(tab, 'docx::old')))!
  expect(world.disk.get('a.docx')).toBe('docx::a e1')
  await process.mountAll()
  await process.shell.saveTab(next)
  expect(world.asked.changed).toBe(0)
})

it('a version git Restore opened still asks before it replaces the file once inspected', async () => {
  const { process, tab } = await opened({ 'a.docx': 'docx::a' })
  tab.asks = { restoredFrom: 'monday' }
  const next = (await process.tabs.reopenUnsaved(tab, holding(tab, 'docx::a'), {
    carried: true,
  }))!
  expect(next.asks?.restoredFrom).toBe('monday')
})

it('a text file with a Word copy comes back beside it: the copy as a document of its own, the file as it was', async () => {
  const { world, process } = await opened({ 'a.docx': 'docx::a' })
  await OPS.openText!(world, process, random(1))
  await process.settle()
  await process.mountAll()
  world.type([...process.editors.values()][1]!)
  await process.advance(20_000)
  process.end()
  await restart(world)
  const next = world.process
  const copy = next.open().find((tab) => tab.title === 'n.docx')!
  expect([copy.file, copy.dirty, next.editors.get(copy)!.doc.words]).toEqual([
    undefined,
    true,
    ['n', 'e1'],
  ])
  await OPS.openText!(world, next, random(1))
  await next.settle()
  await next.mountAll()
  const file = next.open().find((tab) => tab.title === 'n.txt')!
  expect([file.dirty, next.editors.get(file)!.doc.words]).toEqual([false, ['n']])
  next.end()
  await restart(world)
  // in either order: the crash may come before the session holds the restored copy's tab
  const titles = world.process.open().map((tab) => tab.title)
  expect(titles.sort()).toEqual(['a.docx', 'n.docx', 'n.txt'])
  expect(world.disk.get('n.txt')).toBe('txt::n')
})

it('a tab closed right after a Save As comes back under the file it saves to', async () => {
  const { world, process, tab } = await opened({ 'a.docx': 'docx::a' })
  await process.advance(300)
  world.answerPicker = () => 'new.docx'
  expect(await process.shell.saveTab(tab, true, { agent: true, format: 'docx' })).toBe(true)
  process.end()
  const next = await world.start()
  const restored = next.open()[0]!
  expect(next.platform.files.path?.(restored.file!.id)).toBe('new.docx')
  expect(restored.title).toBe('new.docx')
})

it('a file written though its record failed is not shown as it was before', async () => {
  const { world, process, tab, editor } = await opened({ 'a.docx': 'docx::a' })
  world.type(editor)
  world.fail('storage')
  expect(await process.shell.saveTab(tab)).toBe(true)
  expect(world.disk.get('a.docx')).toBe('docx::a e1')
  await process.advance(300)
  process.end()
  const restored = (await world.start()).open()[0]!
  // the disk may not be read before the user's click: the stored copy is the older text
  expect([new TextDecoder().decode(restored.file!.bytes), restored.dirty]).toEqual([
    'docx::a',
    true,
  ])
  expect(world.notices.map(({ text }) => text)).toContain('changedOnDiskOpen')
  // read from the disk, it is simply the saved file
  world.process.end()
  const reading = world.start((next) => Promise.resolve(next.allowed.add('a.docx')))
  const read = (await reading).open()[0]!
  expect([new TextDecoder().decode(read.file!.bytes), read.dirty]).toEqual(['docx::a e1', false])
})

it('a crash at any moment of a save never lets older work replace the saved file unasked', async () => {
  const faults: string[] = []
  for (let gate = 1; gate <= 40 && !faults.length; gate++) {
    const { world, process, tab, editor } = await opened({ 'a.docx': 'docx::a' })
    // an edit made while a save writes: its recovery copy is taken as the save ends, before
    // the saved file's digest is counted (its code still loads, or the file is large)
    const digest = vi.mocked(crypto.subtle.digest)
    const count = digest.getMockImplementation()!
    digest.mockImplementation(async (...args) => {
      for (let i = 0; i < 8; i++) await new Promise((resolve) => setImmediate(resolve))
      return count(...args)
    })
    const { written } = world
    world.written = (name, text) => {
      written.call(world, name, text)
      world.written = written
      world.type(editor)
    }
    await process.shell.saveTab(tab)
    await process.settle()
    world.type(editor)
    world.begin(random(1), { crash: gate })
    void process.shell.saveTab(tab)
    await process.settle()
    process.end()
    await restart(world)
    // a crash the save and the start did not reach is spent: the last Save has to answer
    world.endStep()
    const [restored] = world.process.open()
    world.process.allowed.add('a.docx')
    world.answerChanged = () => undefined
    if (restored) await world.process.shell.saveTab(restored)
    faults.push(...world.faults)
  }
  expect(faults).toEqual([])
})

it('a file opened from Recent files is never tied to the file an unrecorded save of it wrote', async () => {
  const { world, process, tab } = await opened({ 'a.docx': 'docx::a' })
  await process.shell.renameTab(tab, 'b')
  world.answerPicker = () => 'new.docx'
  world.fail('storage')
  expect(await process.shell.saveTab(tab)).toBe(true)
  expect(world.disk.has('new.docx')).toBe(true)
  await process.shell.closeTab(tab, { discard: true })
  await process.shell.openRecent(process.shell.recent.files[0]!)
  await process.settle()
  const [again] = process.open()
  expect(again!.title).toBe('b.docx')
  expect(process.platform.files.path?.(again!.file!.id)).toBeUndefined()
})

it.each(['the picker', 'Recent files'])(
  'a file opened again from %s before the Save As of its tab is recorded opens in a tab of its own',
  async (from) => {
    const { world, process, tab } = await opened({ 'a.docx': 'docx::a' })
    world.answerPicker = () => 'new.docx'
    let opening: unknown
    const { written } = world
    world.written = (name, text) => {
      written.call(world, name, text)
      opening ??=
        from === 'the picker'
          ? openDisk(world, process, 'a.docx')
          : process.shell.openRecent({ id: tab.file!.id, name: 'a.docx' })
    }
    await process.shell.saveTab(tab, true, { agent: true, format: 'docx' })
    await opening
    await process.settle()
    await process.mountAll()
    const paths = process.open().map(({ file }) => process.platform.files.path?.(file!.id))
    expect(paths).toEqual(['new.docx', 'a.docx'])
    world.type(process.editors.get(tab)!)
    expect(await process.shell.saveTab(tab)).toBe(true)
    expect([world.disk.get('a.docx'), world.disk.get('new.docx')]).toEqual([
      'docx::a',
      'docx::a e1',
    ])
  },
)

it('Open with after a Save As storage did not record goes on with the saved document, and asks where', async () => {
  const { world, process, tab, editor } = await opened({ 'a.docx': 'docx::a' })
  world.type(editor)
  const picks = vi.spyOn(world, 'answerPicker').mockReturnValue('new.docx')
  world.fail('storage')
  expect(await process.shell.saveTab(tab, true, { agent: true, format: 'docx' })).toBe(true)
  const next = (await process.tabs.reopenTab(tab, 'docs'))!
  await process.settle()
  await process.mountAll()
  expect([next.title, process.editors.get(next)!.doc.words]).toEqual(['new.docx', ['a', 'e1']])
  await process.shell.saveTab(next)
  expect(picks).toHaveBeenCalledTimes(2)
})

it("a Save after an outside tool's save never writes the file the tab had before, whatever its editor knows", async () => {
  const { world, process, tab, editor } = await opened({ 'b.docx': 'docx:newer:b' })
  const file = await process.shell.captureTab(tab)
  // another capture takes the place of the one the save will name
  await process.shell.captureTab(tab)
  await process.shell.markTabSaved(tab, { ...file, name: 'agent.docx' }, tab.editRev)
  world.type(editor)
  world.answerPicker = () => 'new.docx'
  expect(await process.shell.saveTab(tab)).toBe(true)
  expect([world.disk.get('b.docx'), world.disk.has('new.docx')]).toEqual(['docx:newer:b', true])
})

it('a file with unsaved work, opened in another kind of editor, shows its tab and asks nothing', async () => {
  const { world, process, tab, editor } = await opened({ 'n.txt': 'txt::n' })
  expect(tab.kind).not.toBe('docs')
  world.type(editor)
  await process.advance(20_000)
  world.type(editor)
  const { copy } = tab
  await openDisk(world, process, 'n.txt', 'docs')
  expect(process.open()).toEqual([tab])
  expect(tab.copy).toBe(copy)
  await process.advance(20_000)
  expect([...world.durable()]).toContain('e2')
})

it("Discard in a read-only window leaves the editing window's recovery copy", async () => {
  const { process, tab, editor, world } = await opened({ 'a.docx': 'docx::a' })
  world.type(editor)
  await process.advance(20_000)
  tab.openElsewhere = true
  await process.shell.closeTab(tab, { discard: true })
  expect(tab.closed).toBe(true)
  expect(await process.platform.autosave.list()).toHaveLength(1)
})

it("Discard of an offered recovery copy leaves another window's", async () => {
  const { world, process, tab, editor } = await opened({ 'a.docx': 'docx::a' })
  world.type(editor)
  await process.advance(20_000)
  await world.otherOpens(tab, 'a.docx')
  await process.shell.closeTab(tab, { discard: true })
  await world.other!.edit()
  const theirs = world.other!.copy()!
  // the question as the file opens
  world.random = { ...random(1), pick: (() => 'other') as never }
  await openDisk(world, process, 'a.docx')
  await process.settle()
  expect(world.trace).toContain('  discards the recovery copy')
  expect(world.other!.copy()).toEqual(theirs)
  await process.shell.closeTab(process.open()[0]!)
  await process.advance(300)
  process.end()
  // the notice at the start
  const next = await world.start()
  world.notices.find(({ text }) => text.startsWith('recoveryAvailable'))!.actions[1]!.run()
  await next.settle()
  expect(world.other!.copy()).toEqual(theirs)
})

it('Open with after Inspect document or Restore opens the file, not the work just discarded', async () => {
  const { process, tab } = await opened({ 'a.docx': 'docx::a' })
  const restored = (await process.tabs.reopenUnsaved(tab, holding(tab, 'docx::old')))!
  await process.settle()
  await process.mountAll()
  process.world.answerClose = () => 'discard'
  const next = (await process.tabs.reopenTab(restored, 'docs'))!
  await process.settle()
  await process.mountAll()
  expect([next.dirty, process.editors.get(next)!.doc.words]).toEqual([false, ['a']])
})

it.each(['before', 'in the question of'])(
  'a linked picture saved %s Open with goes on as it is in the document',
  async (when) => {
    const { world, process, editor } = await opened({ 'a.docx': 'docx::a' })
    editor.openPart('a', 'svg')
    await process.settle()
    await process.mountAll()
    const [part] = editor.parts
    const shown = [...process.editors.values()][1]!
    world.type(shown)
    if (when === 'before') await process.shell.saveTab(shown.tab)
    world.answerClose = () => 'save'
    await process.tabs.openWith(shown.tab, 'code')
    await process.settle()
    await process.mountAll()
    const next = process.open().find(({ kind }) => kind === 'code')!
    expect(process.editors.get(next)!.doc.words).toEqual(['a', 'e1'])
    expect([next.dirty, next.title]).toEqual([false, 'linkedTitle'])
    world.type(process.editors.get(next)!)
    expect(await process.shell.saveTab(next)).toBe(true)
    expect(part!.words).toEqual(['a', 'e1', 'e2'])
  },
)

it('a CSV opened with another editor after its workbook copy was discarded saves over its file unasked', async () => {
  const { world, process, editor } = await opened({ 'c.csv': 'csv::c' })
  world.type(editor)
  await process.advance(20_000)
  process.end()
  await restart(world)
  const [restored] = world.process.open()
  expect(restored!.asks?.saveAsFirst).toBeTruthy()
  world.answerClose = () => 'discard'
  await world.process.tabs.openWith(restored!, 'code')
  await world.process.mountAll()
  const [next] = world.process.open()
  world.type(world.process.editors.get(next!)!)
  expect(await world.process.shell.saveTab(next!)).toBe(true)
  expect(world.disk.get('c.csv')).toBe('csv::c e2')
})

it('Try again on work no recovery copy holds stays unsaved', async () => {
  const { process, tab } = await opened({ 'a.docx': 'docx::a' })
  process.world.fail('load')
  const work = holding(tab, 'docx::a e1')
  const failed = (await process.tabs.reopenUnsaved(tab, work, { discard: true }))!
  await process.settle()
  await process.mountAll()
  expect(failed.failure).toBeTruthy()
  process.tabs.retryTab(failed)
  await process.settle()
  await process.mountAll()
  const [next] = process.open()
  expect([next!.dirty, process.editors.get(next!)!.doc.words]).toEqual([true, ['a', 'e1']])
})

it('Save As of a linked tab whose part was deleted makes it a document of its own', async () => {
  const { world, process, editor, part } = await linkedPart()
  editor.deleteParts()
  world.answerPicker = () => 'part.png'
  world.answerType = (formats, current) => current ?? formats[0]
  expect(await process.shell.saveTab(part.tab)).toBe(false)
  world.notices.find(({ text }) => /gone/i.test(text))!.actions[0]!.run()
  await process.settle()
  expect([part.tab.link, part.tab.dirty, part.tab.file?.name]).toEqual([
    undefined,
    false,
    'part.png',
  ])
  world.type(part)
  world.answerClose = () => 'save'
  await process.shell.closeTab(part.tab)
  expect([part.tab.closed, world.disk.get('part.png')]).toEqual([true, 'png::a e1 e2'])
})

it("a document that goes on in a reopened tab removes a linked tab's copy once it is saved", async () => {
  const { process, editor, part, copies } = await linkedPart()
  const { save } = editor.handle
  editor.handle.save = async (options) => {
    if (options?.background) throw new Error('busy')
    return save(options)
  }
  expect(await process.shell.saveTab(part.tab)).toBe(true)
  await process.shell.closeTab(part.tab)
  const host = editor.tab
  const file = await process.shell.captureTab(host)
  const next = (await process.tabs.reopenUnsaved(host, file, { carried: true }))!
  await process.settle()
  await process.mountAll()
  expect(await process.shell.saveTab(next)).toBe(true)
  await process.settle()
  expect(await copies()).toEqual([])
})

it('an outside tool cannot save a tab whose file is edited in another window', async () => {
  const { process, tab } = await opened({ 'a.docx': 'docx::a' })
  tab.openElsewhere = true
  const file = await process.shell.captureTab(tab)
  await expect(process.shell.markTabSaved(tab, { ...file, name: 'b.docx' }, 0)).rejects.toThrow()
})
