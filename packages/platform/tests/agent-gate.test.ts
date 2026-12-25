// SPDX-License-Identifier: Apache-2.0
// The one gate every tool call takes (docs/spec/agent-rpc.md, Places), on a text of lines.
import { describe, expect, it, vi } from 'vitest'
import { changedParts, changedValues, createAgentSurface } from '../src/agent-surface'
import type { AgentToolCapability } from '../src/agent'
import { COMPARED, documentEdits } from '../src/document-edits'

const spliced = <T>(all: readonly T[], at: number, count: number, ...put: T[]): readonly T[] => [
  ...all.slice(0, at),
  ...put,
  ...all.slice(at + count),
]
const numbered = (lines: readonly string[]) => lines.map((line, i) => `${i + 1}: ${line}`)

interface Part {
  line: number
  text: string
  /** the tool finds that it cannot make it */
  fails?: true
}
/**
 * Lines a person types in and AIs write by number. A call waits for `release` before it writes
 * (`slow`), before each of its `parts` but the first, and before it answers (`lingers`).
 */
function text(options: { names?: boolean; swallows?: boolean } = {}) {
  const edits = documentEdits({ onEdit() {}, onDirty() {} })
  let lines: readonly string[] = ['one', 'two', 'three']
  const st = {
    get lines() {
      return lines
    },
    set lines(now) {
      lines = now
      edits.changed(options.names === false ? null : COMPARED)
    },
    selected: null as string | null,
    /** what the person does while a call with `meanwhile` waits */
    person: () => {},
  }
  const waiting: (() => void)[] = []
  const wrote = new Map<string, { before: readonly string[]; after: readonly string[] }>()
  const tool = (name: string, effect: 'read' | 'edit'): AgentToolCapability => ({
    tool: { name, description: name, inputSchema: {} },
    effect,
    destructive: () => ({ kind: 'delete-content', count: 1 }),
  })
  const surface = createAgentSurface<string>({
    domain: 'text',
    systemPrompt: () => '',
    tools: () => [tool('read', 'read'), tool('set', 'edit'), tool('none', 'edit')],
    edits: () => edits,
    content: () => lines,
    changes: (before, now) => (before === now ? '' : numbered(now as string[]).join('\n')),
    selection: () => st.selected,
    summarize: (s) => s,
    document: () => numbered(st.lines).join('\n'),
    async execute({ name, input }, run) {
      if (name === 'none') return { output: 'refused by the tool', isError: true, summary: '' }
      if (name === 'read') {
        if (input.bad) return { output: 'no such line', isError: true, summary: '' }
        const [from = 0, to = 99] = (input.lines ?? []) as number[]
        return { output: numbered(st.lines).slice(from, to).join('\n'), summary: '' }
      }
      const go = () => new Promise<void>((resolve) => waiting.push(resolve))
      if (input.slow) await go()
      if (input.meanwhile) {
        await Promise.resolve()
        st.person()
      }
      const at = st.lines
      const write = ({ line, text }: Part) => {
        const before = st.lines
        st.lines = spliced(before, line - 1, 1, text)
        wrote.set(run.id, { before, after: st.lines })
      }
      const parts = (input.parts ?? [input]) as Part[]
      let failed: unknown
      for (const [index, part] of parts.entries())
        try {
          if (index) await go()
          if (part.fails) throw new Error('no such font')
          run.commit(() => write(part))
        } catch (error) {
          failed = error
          if (!input.stubborn) break
        }
      if (input.lingers) await go()
      if (!failed) return { output: 'done', summary: '', mutated: true }
      run.ifAlone(() => void (st.lines === at || (st.lines = at)))
      if (!options.swallows && !parts.some((part) => part.fails)) throw failed
      return { output: 'no such font', isError: true, summary: '' }
    },
    undoRun(runId) {
      const last = wrote.get(runId)
      if (last?.after !== st.lines) return 'not-latest'
      st.lines = last.before
      return 'undone'
    },
  })
  let id = 0
  const call = async (runId: string, name: string, input = {}, turn?: number | 'app') => {
    const reply = await surface.execute({
      runId,
      call: { id: String(++id), name, input, ...(turn === undefined ? {} : { turn }) },
    })
    return reply.ok ? reply.value.output : `${reply.code}: ${reply.message}`
  }
  const type = (at: number, word: string) => (st.lines = spliced(st.lines, at, 0, word))
  const release = async () => {
    await vi.waitFor(() => expect(waiting).not.toHaveLength(0))
    waiting.splice(0).forEach((go) => go())
  }
  const set = (line: number, word: string) => ({ line, text: word })
  const waits = () => waiting.length
  return { st, edits, wrote, surface, call, type, release, waits, set }
}
/** An app's own run that has read the document. */
async function own(options?: Parameters<typeof text>[0]) {
  const t = text(options)
  await t.surface.inspect({})
  await t.surface.beginRun({ runId: 'r', attachmentIds: [] })
  return t
}
const outside = (reader: string) => ({ outside: true, reader })

describe('the gate of a tool call', () => {
  it('a caller that never looked reads first', async () => {
    const t = text()
    await t.surface.beginRun({ runId: 'r', attachmentIds: [] })
    expect(await t.call('r', 'set', t.set(1, 'x'))).toMatch(/^stale: You have not looked/)
    expect(await t.call('r', 'read')).toContain('1: one')
    expect(await t.call('r', 'set', t.set(1, 'x'))).toBe('done')
  })

  it("an edit after the person's change is refused once, with the change in words", async () => {
    const t = await own()
    expect(await t.call('r', 'set', t.set(1, 'ONE'), 1)).toBe('done')
    expect(await t.call('r', 'set', t.set(2, 'TWO'), 1)).toBe('done')
    t.type(0, 'typed')
    expect(await t.call('r', 'set', t.set(3, 'x'), 2)).toMatch(
      /^stale: [^]*1: typed\n2: ONE\n3: TWO/,
    )
    expect(t.st.lines).toEqual(['typed', 'ONE', 'TWO', 'three'])
    expect(await t.call('r', 'set', t.set(4, 'x'), 3)).toBe('done')
  })

  it('a call written before the answer of its own turn does not pass by it', async () => {
    const t = await own()
    t.type(0, 'typed')
    expect(await t.call('r', 'set', t.set(1, 'x'), 1)).toMatch(/^stale/)
    expect(await t.call('r', 'set', t.set(2, 'y'), 1)).toMatch(/^stale/)
    expect(await t.call('r', 'read', {}, 1)).toContain('typed')
    expect(await t.call('r', 'set', t.set(2, 'y'), 1)).toMatch(/^stale/)
    expect(await t.call('r', 'set', t.set(2, 'y'), 2)).toBe('done')
    // one burst of typing is one refusal, however many calls the turn had
    t.type(0, 'more')
    expect(await t.call('r', 'set', t.set(2, 'y'), 3)).toContain('Fit your edit')
  })

  it('a refusal asks to read first what it names without its words', async () => {
    const t = await own()
    t.edits.changed('Data B2:F400 first')
    const refused = await t.call('r', 'set', t.set(1, 'x'), 1)
    expect(refused).toMatch(/^stale: [^]*Data B2:F400 first/)
    expect(refused).toContain('read first every place named above without all its words')
  })

  it('a change nobody can name opens the gate only for a look at the whole document', async () => {
    const t = await own({ names: false })
    const before = t.st.lines
    t.type(0, 'typed')
    const refused = await t.call('r', 'set', t.set(1, 'x'), 1)
    expect(refused).toContain('look at the whole document again (tab_inspect)')
    expect(await t.call('r', 'read', { lines: [2, 3] }, 2)).toContain('cannot be named')
    expect(await t.call('r', 'set', t.set(1, 'x'), 3)).toMatch(/^stale/)
    // taken back: the look before it is right again, what the read showed is not
    t.st.lines = before
    expect(await t.call('r', 'set', t.set(1, 'x'), 4)).toMatch(/^stale/)
    const context = await t.surface.inspect({})
    expect(context.ok && context.value.document).toMatch(
      /cannot be named\. If [^]*cut[^]*\n\n1: one/,
    )
    expect(await t.call('r', 'set', t.set(1, 'x'), 5)).toBe('done')
  })

  it('a change longer than an answer prints is not taken as told', async () => {
    const t = await own()
    t.type(0, 'w'.repeat(13_000))
    const refused = await t.call('r', 'set', t.set(1, 'x'), 1)
    expect(refused).toContain('look at the whole document again')
    expect(refused.length).toBeLessThan(500)
    expect(await t.call('r', 'read', { lines: [2, 3] }, 2)).toContain('cannot be named')
    expect(await t.call('r', 'set', t.set(1, 'x'), 3)).toMatch(/^stale/)
  })

  it('a change the person takes back is told, and closes the gate once', async () => {
    const t = await own()
    const before = t.st.lines
    for (const read of [true, false]) {
      t.type(0, 'typed')
      t.st.lines = before
      if (read) expect(await t.call('r', 'read', {}, 1)).toContain('and changed it back.')
      else
        expect(await t.call('r', 'set', t.set(1, 'one'), 3)).toMatch(/^stale: [^]*changed it back/)
      expect(await t.call('r', 'set', t.set(1, 'one'), 4)).toBe('done')
      t.st.lines = before
      await t.call('r', 'read', {}, 5)
    }
  })

  it("what is saved and nobody's closes nothing, and hides no change made with it", async () => {
    const t = await own()
    const late = () => t.edits.nobody('3D poster')
    late()
    expect(await t.call('r', 'set', t.set(1, 'x'), 1)).toBe('done')
    for (const turn of [2, 4]) {
      if (turn === 2) late()
      t.type(0, 'typed')
      if (turn === 4) late()
      expect(await t.call('r', 'set', t.set(1, 'x'), turn)).toMatch(/^stale: [^]*1: typed/)
      expect(await t.call('r', 'set', t.set(1, 'x'), turn + 1)).toBe('done')
    }
  })

  it('a read of another part, and the context, say what changed too', async () => {
    const t = await own()
    t.type(3, 'typed')
    expect(await t.call('r', 'read', { lines: [0, 1] }, 1)).toMatch(/4: typed[^]*\n\n1: one$/)
    expect(await t.call('r', 'read', { lines: [0, 1] }, 2)).toBe('1: one')
    t.type(3, 'again')
    await t.surface.endRun({ runId: 'r' })
    const context = await t.surface.inspect({})
    expect(context.ok && context.value.document).toMatch(/^The document changed[^]*4: again/)
  })

  it('an edit that waits looks again right before it writes', async () => {
    const t = await own()
    const reply = t.call('r', 'set', { ...t.set(1, 'x'), slow: true }, 1)
    await Promise.resolve()
    t.type(0, 'typed')
    await t.release()
    expect(await reply).toMatch(/^stale: [^]*1: typed/)
    expect(t.st.lines).toEqual(['typed', 'one', 'two', 'three'])
  })

  it('a write that waits is refused, and what it writes late is nobody’s it knows', async () => {
    const edits = documentEdits({ onEdit() {}, onDirty() {} })
    let write: () => unknown
    let late = Promise.resolve()
    const surface = createAgentSurface<string>({
      domain: 'text',
      systemPrompt: () => '',
      tools: () => [{ tool: { name: 'set', description: '', inputSchema: {} }, effect: 'edit' }],
      edits: () => edits,
      selection: () => null,
      summarize: (s) => s,
      document: () => '',
      execute(_call, run) {
        // @ts-expect-error a write that waits is a type error
        void (() => run.commit(async () => {}))
        // a caller without types has nothing else to stop it
        run.commit(write as () => void)
        return { output: 'done', summary: '' }
      },
      undoRun: () => 'gone',
    })
    await surface.inspect({})
    await surface.beginRun({ runId: 'r', attachmentIds: [] })
    let id = 0
    const call = () =>
      surface.execute({ runId: 'r', call: { id: String(++id), name: 'set', input: {} } })
    write = () =>
      (late = Promise.resolve().then(() => {
        edits.changed('late')
      }))
    expect(await call()).toMatchObject({ ok: false, code: 'invalid' })
    await late
    write = () => edits.changed('mine')
    expect(await call()).toMatchObject({ ok: false, code: 'stale' })
    await surface.inspect({})
    expect(await call()).toMatchObject({ ok: true })
    expect(await call()).toMatchObject({ ok: true })
  })

  it('a write that fails after a wait does not take the person’s change for its own', async () => {
    const t = await own()
    const fails = { ...t.set(1, 'x'), fails: true }
    const reply = t.call('r', 'set', { ...fails, slow: true }, 1)
    await Promise.resolve()
    t.type(0, 'typed')
    await t.release()
    expect(await reply).toBe('no such font')
    expect(await t.call('r', 'set', t.set(1, 'x'), 2)).toMatch(/^stale: [^]*1: typed/)
  })

  it('what comes after the last part of a write is not the caller’s own', async () => {
    const t = await own()
    const reply = t.call('r', 'set', { ...t.set(1, 'x'), lingers: true }, 1)
    await vi.waitFor(() => expect(t.st.lines[0]).toBe('x'))
    t.type(0, 'typed')
    await t.release()
    expect(await reply).toBe('done')
    expect(await t.call('r', 'set', t.set(1, 'y'), 2)).toMatch(/^stale: [^]*1: typed/)
    expect(await t.call('r', 'set', t.set(2, 'y'), 3)).toBe('done')
  })

  it('a tool takes back what it made only while nobody else changed the document', async () => {
    const parts = [
      { line: 1, text: 'x' },
      { line: 2, text: 'y', fails: true },
    ]
    for (const typed of [false, true]) {
      const t = await own()
      const reply = t.call('r', 'set', { parts }, 1)
      await vi.waitFor(() => expect(t.st.lines[0]).toBe('x'))
      if (typed) t.type(3, 'typed')
      await t.release()
      expect(await reply).toBe('no such font')
      expect(t.st.lines).toEqual(typed ? ['x', 'two', 'three', 'typed'] : ['one', 'two', 'three'])
      const next = await t.call('r', 'set', t.set(2, 'y'), 2)
      expect(next).toMatch(typed ? /^stale: [^]*4: typed/ : /^done$/)
    }
  })

  it('a refusal between two parts says that the first stands, and is no look', async () => {
    const t = await own()
    const parts = [t.set(1, 'x'), t.set(2, 'y')]
    const reply = t.call('r', 'set', { parts }, 1)
    await vi.waitFor(() => expect(t.st.lines[0]).toBe('x'))
    t.type(0, 'typed')
    await t.release()
    const words = await reply
    expect(words).toMatch(/^stale: [^]*1: typed/)
    expect(words).toContain('What this call had done before that stands. Read the document again')
    expect(words).not.toContain('Nothing was changed')
    expect(t.st.lines).toEqual(['typed', 'x', 'two', 'three'])
    // a part that went twice would be worse than one more read
    expect(await t.call('r', 'set', t.set(3, 'y'), 2)).toMatch(/^stale/)
    expect(await t.call('r', 'read', {}, 3)).toContain('1: typed')
    expect(await t.call('r', 'set', t.set(3, 'y'), 4)).toBe('done')
  })

  it('a tool refused twice in one call tells of all that changed until its end', async () => {
    const t = await own({ swallows: true })
    const parts = [t.set(1, 'x'), t.set(2, 'y'), t.set(3, 'z')]
    const reply = t.call('r', 'set', { parts, slow: true, stubborn: true, lingers: true }, 1)
    for (const word of ['first', 'second', 'third', 'last']) {
      await vi.waitFor(() => expect(t.waits()).toBe(1))
      t.type(0, word)
      await t.release()
    }
    const words = await reply
    for (const word of ['first', 'second', 'third', 'last']) expect(words).toContain(word)
    expect(words).toContain('Nothing was changed')
    expect(t.st.lines.slice(4)).toEqual(['one', 'two', 'three'])
    // all told: the next edit goes through
    expect(await t.call('r', 'set', t.set(5, 'x'), 2)).toBe('done')
  })

  it('a refusal reaches the model whatever the tool makes of it', async () => {
    const t = await own({ swallows: true })
    const reply = t.call('r', 'set', { ...t.set(1, 'x'), slow: true }, 1)
    await Promise.resolve()
    t.type(0, 'typed')
    await t.release()
    expect(await reply).toMatch(/^stale: [^]*1: typed/)
  })

  it('an edit that waited after its run ended writes nothing', async () => {
    const t = await own()
    const reply = t.call('r', 'set', { ...t.set(1, 'x'), slow: true })
    await Promise.resolve()
    const ended = t.surface.endRun({ runId: 'r' })
    await t.release()
    expect(await reply).toBe('stale: The run was stopped.')
    await ended
    expect(t.st.lines[0]).toBe('one')
  })

  it('two outside AIs, and the app’s own, know only what they read themselves', async () => {
    const t = text()
    await t.surface.beginRun({ runId: 'a', attachmentIds: [], ...outside('A') })
    t.type(0, 'typed')
    await t.call('a', 'read')
    expect(await t.call('a', 'set', t.set(2, 'by A'))).toBe('done')
    await t.surface.endRun({ runId: 'a' })
    await t.surface.beginRun({ runId: 'b', attachmentIds: [], ...outside('B') })
    expect(await t.call('b', 'set', t.set(2, 'by B'))).toMatch(/^stale: You have not looked/)
    await t.surface.inspect(outside('B'))
    expect(await t.call('b', 'set', t.set(3, 'by B'))).toBe('done')
    await t.surface.endRun({ runId: 'b' })
    await t.surface.beginRun({ runId: 'a2', attachmentIds: [], ...outside('A') })
    expect(await t.call('a2', 'set', t.set(3, 'by A'))).toMatch(/^stale: [^]*3: by B/)
    await t.surface.endRun({ runId: 'a2' })
    await t.surface.beginRun({ runId: 'own', attachmentIds: [] })
    expect(await t.call('own', 'set', t.set(3, 'x'))).toMatch(/^stale: You have not looked/)
  })

  it('calls an outside client sends one after another for one turn wait for a read', async () => {
    const t = text()
    await t.surface.inspect(outside('A'))
    await t.surface.beginRun({ runId: 'r', attachmentIds: [], ...outside('A') })
    t.type(0, 'typed')
    expect(await t.call('r', 'set', t.set(2, 'x'))).toMatch(/^stale: [^]*1: typed/)
    expect(await t.call('r', 'set', t.set(3, 'y'))).toMatch(/^stale: [^]*1: typed/)
    // sent together: the edit was written without the read's answer
    const [read, blind] = await Promise.all([
      t.call('r', 'read'),
      t.call('r', 'set', t.set(3, 'y')),
    ])
    expect(read).toContain('1: typed')
    expect(blind).toMatch(/^stale/)
    expect(await t.call('r', 'set', t.set(3, 'y'))).toBe('done')
  })

  it('calls sent together on an untouched document all go through', async () => {
    const t = await own()
    const replies = await Promise.all([
      t.call('r', 'read'),
      t.call('r', 'set', t.set(1, 'a')),
      t.call('r', 'read'),
      t.call('r', 'set', t.set(2, 'b')),
      t.call('r', 'set', t.set(3, 'c')),
    ])
    expect(replies.filter((reply) => reply === 'done')).toHaveLength(3)
  })

  it('a person who keeps typing ends the run at the third refusal, and only then', async () => {
    const t = await own()
    const refusals: string[] = []
    for (let turn = 1; turn <= 5; turn++) {
      // the person pauses after the third
      if (turn <= 3) t.type(0, `typed ${turn}`)
      refusals.push(await t.call('r', 'set', t.set(2, 'x'), turn * 2))
      await t.call('r', 'read', {}, turn * 2 + 1)
    }
    expect(refusals.map((words) => /still editing.*Stop here/.test(words))).toEqual([
      false,
      false,
      true,
      false,
      false,
    ])
    expect(refusals.slice(3)).toEqual(['done', 'done'])
  })

  it('refusals of an unchanged document do not count, and an edit starts the count again', async () => {
    const t = await own()
    for (let round = 0; round < 3; round++) {
      t.type(0, 'typed')
      // without a turn a refusal is no look
      for (let call = 1; call < 5; call++)
        expect(await t.call('r', 'set', t.set(1, 'x'))).toMatch(/^stale: The document changed/)
      await t.call('r', 'read')
      expect(await t.call('r', 'set', t.set(1, 'x'))).toBe('done')
    }
  })

  it('a model that does not look at the whole document is stopped, not refused for ever', async () => {
    const t = await own({ names: false })
    t.type(0, 'typed')
    const refusals: string[] = []
    for (let turn = 1; turn <= 3; turn++)
      refusals.push(await t.call('r', 'set', t.set(1, 'x'), turn))
    expect(refusals.map((words) => words.includes('Stop here'))).toEqual([false, false, true])
  })

  it("Undo run is the caller's own change, and shows none of the person's", async () => {
    const t = await own()
    const again = async (from: string, to: string) => {
      await t.surface.endRun({ runId: from })
      await t.surface.undoRun({ runId: from })
      await t.surface.beginRun({ runId: to, attachmentIds: [] })
    }
    await t.call('r', 'set', t.set(1, 'x'))
    await again('r', 'r2')
    expect(t.st.lines[0]).toBe('one')
    expect(await t.call('r2', 'set', t.set(1, 'x'))).toBe('done')
    t.type(3, 'typed')
    await again('r2', 'r3')
    expect(await t.call('r3', 'set', t.set(1, 'x'))).toMatch(/^stale/)
  })

  it('what only the interface is shown is no look of the model', async () => {
    const t = await own()
    t.type(0, 'typed')
    const context = await t.surface.inspect({ unseen: true })
    expect(context.ok && context.value.document).toMatch(/^1: typed/)
    expect(await t.call('r', 'set', t.set(1, 'x'))).toMatch(/^stale: [^]*1: typed/)
  })

  it("the app's own call in a run shows the model nothing, and its answer is as the tool gave it", async () => {
    const t = await own()
    t.type(0, 'typed')
    expect(await t.call('r', 'read', {}, 'app')).toBe('1: typed\n2: one\n3: two\n4: three')
    expect(await t.call('r', 'set', t.set(1, 'x'), 'app')).toMatch(/^stale/)
    expect(await t.call('r', 'set', t.set(1, 'x'), 1)).toMatch(/^stale: [^]*1: typed/)
    expect(t.st.lines[0]).toBe('typed')
  })

  it('a call that will be refused is not asked about', async () => {
    const t = await own()
    const assess = () =>
      t.surface.assess!({ runId: 'r', call: { id: 'a', name: 'set', input: {}, turn: 1 } })
    expect(await assess()).toMatchObject({ value: { kind: 'delete-content' } })
    t.type(0, 'typed')
    expect(await assess()).toEqual({ ok: true, value: null })
  })

  it('a refusal says that the selection of the request may have moved', async () => {
    const t = text()
    t.st.selected = 'two'
    const context = await t.surface.inspect({})
    const selectionId = context.ok ? context.value.selection!.id : ''
    await t.surface.beginRun({ runId: 'r', selectionId, attachmentIds: [] })
    t.type(0, 'typed')
    expect(await t.call('r', 'set', t.set(1, 'x'))).toContain(
      'selection of the request may have moved',
    )
  })
})

/**
 * A person who types, deletes, moves and undoes lines, and two AIs that read whole or cut, edit at
 * once or after a wait and undo their runs, in random order. Each AI has in mind the lines it was
 * shown, by number: an edit that goes through hits the line its AI meant, which it was told of.
 */
it('changedParts names what went and came, and lists moved or repeated parts whole', () => {
  const words = (before: string, now: string) =>
    changedParts([...before], [...now], (part) => part)
      .split('\n')
      .slice(1)
  expect(words('abcd', 'abcd')).toEqual([])
  expect(words('abcd', 'aXcYd')).toEqual(['- line 1: b', '+ line 1: X', '+ line 3: Y'])
  expect(words('abcd', 'acbd')).toEqual([
    '- line 1: b',
    '- line 2: c',
    '+ line 1: c',
    '+ line 2: b',
  ])
  expect(words('abbc', 'abc')).toEqual(['- line 2: b'])
  expect(words('xabab', 'yab')).toEqual([
    '- line 0: x',
    '- line 1: a',
    '- line 2: b',
    '+ line 0: y',
  ])
  // too much to print is named to its end, and not described
  const long = vi.fn(() => 'x'.repeat(5000))
  const many = changedParts(
    [],
    Array.from({ length: 300 }, (_, i) => i),
    long,
    (at) => `block ${at}`,
  )
  expect(many).toMatch(/\+ block 299$/)
  expect(many.length).toBeLessThan(12_000)
  expect(long).toHaveBeenCalledTimes(1)
})

it('changedValues names the path of all that differs, with its value now', () => {
  const box = (id: string, x: number) => ({ id, x, pixels: new Uint8Array([x]) })
  const kept = box('b1', 1)
  const before = { pages: [{ id: 'p1', boxes: [kept, box('b2', 2)] }], notes: new Map([['n', 1]]) }
  const now = { pages: [{ id: 'p1', boxes: [kept] }], notes: new Map([['n', 2]]), title: 'Mine' }
  expect(changedValues(before, now).split('\n')).toEqual([
    '/pages/0 (p1)/boxes/1 (b2): removed',
    '/notes/n: 2',
    '/title: "Mine"',
    '',
  ])
  expect(changedValues(now, now)).toBe('')
  expect(changedValues(null, { title: 'x'.repeat(900), data: new Uint8Array(9) }, 'Info')).toMatch(
    /^Info: \{"title":"x{190}\n$/,
  )
  // a list with too many changes is named as a whole
  const rows = (n: number) => ({ rows: Array.from({ length: 2000 }, (_, i) => i + n), other: n })
  expect(changedValues(rows(0), rows(1))).toBe('/rows: in many places\n/other: 1\n')
})

it('documentEdits counts for the shell what it counts for the AI, and names each place', () => {
  const told: number[] = []
  const edits = documentEdits({ onEdit: (rev) => told.push(rev), onDirty() {} }, 1)
  edits.tell()
  edits.changed('A1')
  edits.nobody('sheet zoom')
  edits.changed('B2')
  expect(told).toEqual([1, 2, 3, 4])
  expect([edits.rev, edits.count]).toEqual([4, 2])
  expect(edits.since(2)).toEqual([])
  expect(edits.since(1)).toEqual(['B2'])
  expect(edits.since(0)).toEqual(['A1', 'B2'])
  edits.changed(null)
  expect(edits.since(1)).toBeNull()
  expect(edits.since(3)).toEqual([])
  // another document: nothing to save, and nothing known of it
  edits.replaced()
  expect([edits.rev, edits.since(3)]).toEqual([5, null])
  const from = edits.count
  for (let i = 0; i < 1000; i++) edits.changed(`${i}`)
  expect(edits.since(from)).toHaveLength(1000)
  edits.changed('one more')
  expect(edits.since(from)).toBeNull()
  // a host from before `onEdit`
  const dirty = vi.fn()
  documentEdits({ onDirty: dirty }).changed('A1')
  expect(dirty.mock.calls).toEqual([[true]])
})

it('nothing the person did is lost without having been told, in random order', async () => {
  let seed = 7
  const rnd = (n: number) => {
    seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff
    return Math.floor((seed / 0x80000000) * n)
  }
  let written = 0
  let refused = 0
  for (let round = 0; round < 2000; round++) {
    const names = rnd(3) > 0
    const t = text({ names })
    let word = 0
    const past: (readonly string[])[] = []
    t.st.person = () => {
      const { lines } = t.st
      const at = rnd(lines.length)
      const what = rnd(5)
      if (what < 2) t.type(at, `p${++word}`)
      else if (what === 2 && lines.length > 1) t.st.lines = spliced(lines, at, 1)
      else if (what === 3)
        t.st.lines = spliced(spliced(lines, at, 1), rnd(lines.length), 0, lines[at]!)
      else if (past.length) t.st.lines = past.splice(rnd(past.length), 1)[0]!
      past.push(lines)
    }
    type Mind = readonly (string | undefined)[]
    const minds: Record<string, Mind> = { A: [], B: [] }
    for (let step = 0; step < 6; step++) {
      const reader = rnd(2) ? 'A' : 'B'
      const runId = `${reader}${step}`
      const look = async () => {
        await t.surface.inspect({ reader })
        minds[reader] = t.st.lines
      }
      // the app's own run begins with a look
      if (reader === 'A' && rnd(2)) await look()
      await t.surface.beginRun({ runId, attachmentIds: [], reader })
      for (let turn = 1; turn < 5; turn++) {
        // every call of a turn is written before the first of its answers; B is an outside AI,
        // whose turns are not marked, and sends one call a turn
        let mind = minds[reader]!
        let next = mind
        for (let calls = reader === 'A' ? 1 + rnd(3) : 1; calls > 0; calls--) {
          if (rnd(3) === 0) t.st.person()
          const mark = reader === 'A' ? turn : undefined
          const line = 1 + rnd(3)
          if (mind[line - 1] === undefined || rnd(3) === 0) {
            const cut = rnd(2) === 0
            const answer = await t.call(runId, 'read', cut ? { lines: [0, 1] } : {}, mark)
            const changed = answer.startsWith('The document changed')
            if (!cut || (changed && names)) next = t.st.lines
            else if (changed || !mind.length) next = t.st.lines.slice(0, 1)
            continue
          }
          const own = `${reader.toLowerCase()}${++word}`
          const input = { line, text: own, meanwhile: rnd(3) === 0 }
          const answer = await t.call(runId, 'set', input, mark)
          if (answer === 'done') {
            written++
            expect(t.wrote.get(runId)!.before[line - 1]).toBe(mind[line - 1])
            const known = (lines: Mind) => spliced(lines, line - 1, 1, own)
            mind = known(mind)
            next = next.length >= line ? known(next) : next
          } else {
            refused++
            expect(t.st.lines).not.toContain(own)
            if (answer.includes('Fit your edit')) next = t.st.lines
          }
        }
        minds[reader] = next
        if (reader === 'B' && rnd(4) === 0) await look()
      }
      await t.surface.endRun({ runId })
      if (rnd(4) === 0) {
        await t.surface.undoRun({ runId })
        minds[reader] = []
      }
    }
  }
  expect(written).toBeGreaterThan(2000)
  expect(refused).toBeGreaterThan(500)
}, 60_000)
