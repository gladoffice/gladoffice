// SPDX-License-Identifier: Apache-2.0
// What the agent of every editor keeps while the person and a second AI edit the same document
// (docs/spec/agent-rpc.md, Places). Each editor runs it on its own surface and its own document;
// apps/web/tests/agent-gate-registry.test.ts sees to it that none is left out.
import { afterEach, describe, expect, it } from 'vitest'
import type { AgentSurface, Reply, ToolExecution } from '../src/agent'
import type { NobodysChange } from '../src/document-edits'

interface GateCall {
  name: string
  input: Record<string, unknown>
}
interface GateDocument {
  surface: AgentSurface
  /** The revision the editor told the shell last (`EditorContext.onEdit`), 0 before the first. */
  shell(): number
  /** One change by the person, on the editor's own way; the words that name it to the AI. */
  person(n: number): string | Promise<string>
  /** Whether the document still has what `person(1)` wrote. */
  kept(): boolean
  /** Changes of every other kind the person makes, wordless ones too; what names each to the AI. */
  others?: Record<string, () => string | Promise<string>>
  /** The person's own Undo, of whatever step is the latest. */
  takeBack(): unknown
  /** What is saved and nobody did, by its name in the closed list. */
  late?: Partial<Record<NobodysChange, () => unknown>>
  /** What the document holds, to see that a refused edit changed nothing. */
  content(): unknown
  /** An edit by the AI that changes the document in any state of it. */
  edit(n: number): GateCall
  /** An edit where `person` writes that waits (rows, a file, a picture) before it changes anything. */
  slow?: GateCall
  /** The editor takes no edit of the person's while `slow` runs, so it never has to stop one. */
  holds?: true
  /** More edits that wait, between two of their parts too. */
  waits?: Record<string, () => GateCall>
  /** The AI's edits of every other kind, each after the ones it needs: Undo takes back the last. */
  steps?: Record<string, (() => GateCall)[]>
  /** An edit whose second part fails after the first was made, which is taken back. */
  fails?: () => GateCall
  /** The same, where the second part waits first for what never comes (rows, a model). */
  failsWaiting?: () => GateCall
  /** The document held that first part for a moment, and the shell was told. */
  failsLate?: true
  /** The AI's edits that something follows by itself, while they run or late. */
  effects?: Record<
    string,
    {
      call: GateCall
      /** Waits for what comes late. */
      followed?(): unknown
      /** What the person does before it came; the words that name it. */
      meanwhile: Record<string, (edit: Promise<unknown>) => string | Promise<string>>
    }
  >
  read: GateCall
  /** Files the runs have, for `slow`. */
  attachmentIds?: string[]
  /** What happens in an open document and is nobody's edit. */
  idle: Record<string, () => unknown>
  dispose?(): unknown
}

const value = <T>(reply: Reply<T>): T => {
  if (!reply.ok) throw new Error(`${reply.code}: ${reply.message}`)
  return reply.value
}
/** the same numbers in every run of the test */
const numbers = (seed: number) => () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
  return seed / 2 ** 32
}

export function agentGateContract(
  editor: string,
  open: () => GateDocument | Promise<GateDocument>,
  { rounds = 200 }: { rounds?: number } = {},
) {
  describe(`the gate of the AI's edits: ${editor}`, () => {
    let doc: GateDocument | undefined
    afterEach(async () => {
      await doc?.dispose?.()
      doc = undefined
    })
    let runs = 0
    let calls = 0
    const start = async () => {
      await doc?.dispose?.()
      doc = await open()
      const { surface } = doc
      let run = ''
      return {
        ...doc,
        look: async (reader?: string, turn?: number) =>
          value(
            await surface.inspect({
              ...(reader ? { reader } : {}),
              ...(turn === undefined ? {} : { turn }),
            }),
          ),
        async begin(reader?: string) {
          run = `run-${++runs}`
          value(
            await surface.beginRun({
              runId: run,
              attachmentIds: doc!.attachmentIds ?? [],
              ...(reader ? { reader, outside: true } : {}),
            }),
          )
        },
        end: async () => value(await surface.endRun({ runId: run })),
        undo: async () => value(await surface.undoRun({ runId: run })),
        call: (call: GateCall, turn?: number): Promise<Reply<ToolExecution>> =>
          surface.execute({
            runId: run,
            call: { id: `call-${++calls}`, ...call, ...(turn === undefined ? {} : { turn }) },
          }),
      }
    }
    /** A change of the person's, which the shell saves and recovers by. */
    const saved = async <T>(what: string, change: () => T | Promise<T>): Promise<T> => {
      const before = doc!.shell()
      const words = await change()
      expect(doc!.shell(), `${what}: the shell is told`).toBeGreaterThan(before)
      return words
    }
    const done = (reply: Reply<ToolExecution>) => {
      const result = value(reply)
      expect(result.isError, result.output).toBeFalsy()
      return result
    }

    it('an edit after the person changed something is refused once, then goes through', async () => {
      const t = await start()
      expect(await t.begin().then(() => t.call(t.edit(0), 1))).toMatchObject({ code: 'stale' })
      done(await t.call(t.read, 2))
      expect(done(await t.call(t.edit(1), 3)).mutated).toBe(true)
      const words = await t.person(1)
      const before = await t.content()
      const refused = await t.call(t.edit(2), 4)
      expect(refused).toMatchObject({ ok: false, code: 'stale' })
      expect(await t.content()).toEqual(before)
      expect(refused.ok ? '' : refused.message).toContain(words)
      expect(done(await t.call(t.edit(2), 5)).mutated).toBe(true)
    })

    it('a change of any kind, out of sight of what the AI reads, is named by its place', async () => {
      const t = await start()
      await t.look()
      await t.begin()
      let turn = 0
      let typed = 0
      const others = { typing: () => t.person(++typed), ...t.others }
      for (const [what, change] of Object.entries(others)) {
        const words = await saved(what, change)
        const before = await t.content()
        const refused = await t.call(t.edit(++turn), turn)
        expect(refused, what).toMatchObject({ ok: false, code: 'stale' })
        expect(refused.ok ? '' : refused.message, what).toContain(words)
        expect(await t.content(), what).toEqual(before)
        done(await t.call(t.edit(++turn), turn))
        // a read of any part names it too
        expect(done(await t.call(t.read, ++turn)).output, what).not.toContain('changed since')
        await change()
        expect(done(await t.call(t.read, ++turn)).output, what).toContain('changed since')
        done(await t.call(t.edit(++turn), turn))
      }
    })

    it("the person's Undo, of their own step and of the AI's, closes the gate once", async () => {
      const t = await start()
      await t.look()
      await t.begin()
      let turn = 0
      const refusedOnce = async (what: string) => {
        const before = await t.content()
        const refused = await t.call(t.edit(++turn), turn)
        expect(refused, what).toMatchObject({ ok: false, code: 'stale' })
        expect(refused.ok ? '' : refused.message, what).not.toContain('cannot be named')
        expect(await t.content(), what).toEqual(before)
        done(await t.call(t.edit(++turn), turn))
      }
      await t.person(1)
      done(await t.call(t.read, ++turn))
      await saved('Undo of their own step', t.takeBack)
      await refusedOnce('Undo of their own step')
      await saved("Undo of the AI's step", t.takeBack)
      await refusedOnce("Undo of the AI's step")
      await t.person(2)
      await saved('a step taken back', t.takeBack)
      done(await t.call(t.read, ++turn))
      expect(await t.call(t.edit(++turn), turn), 'a step taken back').toMatchObject({ ok: true })
    })

    it("Undo of every kind of step is told; Undo run is the AI's own", async () => {
      const t = await start()
      await t.look()
      let turn = 0
      const run = async (...calls: (() => GateCall)[]) => {
        await t.begin()
        for (const call of calls) done(await t.call(call(), ++turn))
        await t.end()
      }
      const kinds = {
        'an edit': [() => t.edit(++turn)],
        ...(t.slow ? { 'a slow edit': [() => t.slow!] } : {}),
        ...Object.fromEntries(Object.entries(t.waits ?? {}).map(([what, call]) => [what, [call]])),
        ...t.steps,
      }
      for (const [what, calls] of Object.entries(kinds)) {
        await run(...calls.slice(0, -1))
        await run(calls.at(-1)!)
        await saved(`Undo of ${what}`, t.takeBack)
        const before = await t.content()
        await t.begin()
        const refused = await t.call(t.edit(++turn), turn)
        expect(refused, `Undo of ${what}`).toMatchObject({ ok: false, code: 'stale' })
        expect(refused.ok ? '' : refused.message, what).not.toContain('cannot be named')
        expect(await t.content(), what).toEqual(before)
        await t.end()
        await run(() => t.edit(++turn))
        await run(calls.at(-1)!)
        expect(await saved(`Undo run of ${what}`, t.undo), what).toBe('undone')
        await run(() => t.edit(++turn))
      }
    })

    it('a batch that takes itself back refuses nothing', async () => {
      for (const way of ['fails', 'failsWaiting'] as const) {
        const t = await start()
        const fails = t[way]
        if (!fails) continue
        await t.look()
        await t.begin()
        const before = await t.content()
        const told = t.shell()
        expect(value(await t.call(fails(), 1)).isError, way).toBe(true)
        expect(await t.content(), way).toEqual(before)
        if (t.failsLate) expect(t.shell(), way).toBeGreaterThan(told)
        done(await t.call(t.edit(1), 2))
        await t.call(fails(), 3)
        const words = await t.person(1)
        const refused = await t.call(t.edit(2), 4)
        expect(refused.ok ? '' : refused.message, way).toContain(words)
      }
    })

    it("what follows an AI's edit refuses nothing, and hides nothing the person does meanwhile", async () => {
      for (const what of Object.keys((await start()).effects ?? {})) {
        const t = await start()
        const { call, followed, meanwhile } = t.effects![what]!
        await t.look()
        await t.begin()
        done(await t.call(call, 1))
        // saved, so the shell is told after a Save too
        if (followed) await saved(what, followed)
        expect(await t.call(t.edit(1), 2), what).toMatchObject({ ok: true })
        for (const did of Object.keys(meanwhile)) {
          const t = await start()
          const { call, followed, meanwhile } = t.effects![what]!
          await t.look()
          await t.begin()
          const going = t.call(call, 1)
          const words = await meanwhile[did]!(going)
          const reply = await going
          await followed?.()
          if (!reply.ok && reply.message.includes(words)) continue
          const next = await t.call(t.edit(1), 2)
          expect(next, `${did}, ${what}`).toMatchObject({ ok: false, code: 'stale' })
          expect(next.ok ? '' : next.message, `${did}, ${what}`).toContain(words)
        }
      }
    })

    it('what is saved and nobody did refuses nothing, and hides no change made with it', async () => {
      const t = await start()
      await t.look()
      await t.begin()
      let turn = 0
      for (const [what, happen] of Object.entries(t.late ?? {})) {
        done(await t.call(t.edit(++turn), turn))
        await saved(what, happen)
        expect(await t.call(t.edit(++turn), turn), what).toMatchObject({ ok: true })
        for (const first of [true, false]) {
          // in one tick
          const [a, b] = [() => t.person(++turn), happen]
          await Promise.all(first ? [a(), b()] : [b(), a()])
          const refused = await t.call(t.edit(++turn), turn)
          expect(refused, `${what}, with an edit`).toMatchObject({ ok: false, code: 'stale' })
          done(await t.call(t.edit(++turn), turn))
        }
      }
    })

    const wait = async (ticks: number) => {
      for (let tick = 0; tick < Math.min(ticks, 12); tick++) await Promise.resolve()
      if (ticks > 12) await new Promise((resolve) => setTimeout(resolve, ticks - 13))
    }
    /** Every edit that waits: the slow one, those of more parts, one that fails after its first. */
    const waiting = (t: GateDocument): Record<string, () => GateCall> => ({
      'a slow edit': () => t.slow ?? t.edit(1),
      ...t.waits,
      ...(t.failsWaiting ? { 'an edit that fails': t.failsWaiting } : {}),
    })
    it('what the person does while an edit waits stays, is told, and outlives Undo of the run', async () => {
      for (const kind of Object.keys(waiting(await start()))) {
        let refused = 0
        for (const ticks of [0, 1, 2, 4, 7, 12, 13, 14, 23, 43]) {
          const t = await start()
          const at = `typed after ${ticks}, ${kind}`
          await t.look()
          await t.begin()
          const going = t.call(waiting(t)[kind]!(), 1)
          await wait(ticks)
          const words = await t.person(1)
          const reply = await going
          expect(t.kept(), at).toBe(true)
          const said = reply.ok ? reply.value.output : reply.message
          if (!reply.ok || reply.value.isError) refused++
          // told at once, or by the refusal of the next edit
          if (!said.includes(words)) {
            const next = await t.call(t.edit(2), 2)
            expect(next, `${at}: ${said}`).toMatchObject({ ok: false, code: 'stale' })
            expect(next.ok ? '' : next.message, at).toContain(words)
            expect(t.kept(), at).toBe(true)
          }
          await t.end()
          await t.undo()
          expect(t.kept(), `${at}, then Undo`).toBe(true)
        }
        if (doc!.slow && !doc!.holds) expect(refused, kind).toBeGreaterThan(0)
      }
    }, 120_000)

    it('a change of any other kind while an edit waits is told, their own Undo too', async () => {
      if ((await start()).holds) return
      for (const kind of Object.keys(waiting(await start()))) {
        const t = await start()
        let turn = 0
        const undo = async () => {
          await t.takeBack()
          return ''
        }
        const others = { ...t.others, 'their own Undo': undo }
        for (const ticks of [0, 2, 14, 23])
          for (const [what, change] of Object.entries(others)) {
            const at = `${what} after ${ticks}, ${kind}`
            await t.person(++turn)
            await t.look()
            await t.begin()
            const going = t.call(waiting(t)[kind]!(), ++turn)
            await wait(ticks)
            const words = await saved(at, change)
            const reply = await going
            const said = reply.ok ? reply.value.output : reply.message
            if (!said.includes('changed since') || !said.includes(words)) {
              const next = await t.call(t.edit(2), ++turn)
              expect(next, `${at}: ${said}`).toMatchObject({ ok: false, code: 'stale' })
              expect(next.ok ? '' : next.message, at).toContain(words)
            }
            await t.end()
          }
      }
    }, 120_000)

    it('a new connection of an AI goes on where it was; another AI, and the dock, look for themselves', async () => {
      const t = await start()
      const edit = async (reader: string | undefined, n: number) => {
        await t.begin(reader)
        const reply = await t.call(t.edit(n))
        await t.end()
        return reply.ok ? 'done' : reply.message
      }
      await t.look('cli')
      expect(await edit('cli', 1)).toBe('done')
      expect(await edit('cli', 2)).toBe('done')
      expect(await edit('other', 3)).toContain('You have not looked')
      const words = await t.person(1)
      await t.look()
      await t.look('other')
      expect(await edit('cli', 4)).toContain(words)
      expect(await edit(undefined, 5)).toBe('done')
      expect(await edit('other', 6)).toContain('changed since')
    })

    it('a look the person alone is shown is none of the AI', async () => {
      const t = await start()
      await t.look()
      const words = await t.person(1)
      value(await t.surface.inspect({ unseen: true }))
      await t.begin()
      const refused = await t.call(t.edit(1), 1)
      expect(refused.ok ? '' : refused.message).toContain(words)
      await t.person(2)
      value(await t.surface.inspect({ unseen: true }))
      expect(value(await t.surface.inspect({})).document).toContain('changed since')
    })

    it('a read and an edit written in one turn overwrite nothing', async () => {
      const t = await start()
      await t.look()
      await t.begin()
      await t.person(1)
      const before = await t.content()
      done(await t.call(t.read, 1))
      expect(await t.call(t.edit(1), 1)).toMatchObject({ ok: false, code: 'stale' })
      expect(await t.content()).toEqual(before)
      done(await t.call(t.edit(1), 2))
      // nor does a look at the whole document from another tab
      await t.end()
      await t.look('dock', 1)
      await t.begin('dock')
      expect(await t.call(t.edit(2), 1)).toMatchObject({ ok: false, code: 'stale' })
      done(await t.call(t.edit(2), 2))
    })

    it("what is nobody's edit refuses nothing", async () => {
      const t = await start()
      await t.look()
      await t.begin()
      let turn = 0
      for (const [what, happen] of Object.entries(t.idle)) {
        await happen()
        expect(await t.call(t.edit(++turn), turn), what).toMatchObject({ ok: true })
      }
      await t.end()
      expect(await t.undo()).toBe('undone')
      await t.begin()
      expect(await t.call(t.edit(++turn), turn), 'Undo of the run').toMatchObject({ ok: true })
    })

    it(`an untouched document refuses none of ${rounds} calls`, async () => {
      const t = await start()
      const random = numbers(7)
      const idle = Object.values(t.idle)
      await t.look()
      await t.begin()
      for (let round = 1; round <= rounds; round++) {
        const pick = random()
        if (pick < 0.55) done(await t.call(t.edit(round), round))
        else if (pick < 0.75) done(await t.call(t.read, round))
        else if (pick < 0.9 && idle.length) await idle[Math.floor(random() * idle.length)]!()
        else {
          await t.end()
          if (random() < 0.5) await t.undo()
          if (random() < 0.3) await t.look()
          await t.begin()
        }
      }
    }, 120_000)

    it('the person, two AIs and Undo: an edit goes through only when its AI was told of every change', async () => {
      const t = await start()
      const random = numbers(11)
      let version = 0
      // what each AI was told, and what the answers of its present turn add to that
      const told = { a: -1, b: -1 }
      const next: { a?: [number, number]; b?: [number, number] } = {}
      let ai: 'a' | 'b' = 'a'
      let turn = 0
      let outcomes = 0
      await t.begin(ai)
      for (let round = 1; round <= rounds; round++) {
        const pick = random()
        if (random() < 0.8 || next[ai]?.[1] !== turn) turn++
        const answered = next[ai]
        if (answered && answered[1] !== turn) told[ai] = answered[0]
        if (pick < 0.15) {
          await t.person(round)
          version++
        } else if (pick < 0.2) {
          const before = t.shell()
          await t.takeBack()
          if (t.shell() !== before) version++
        } else if (pick < 0.4) {
          expect(done(await t.call(t.read, turn)).output).not.toContain('cannot be named')
          next[ai] = [version, turn]
        } else if (pick < 0.5) {
          await t.end()
          if (random() < 0.5) {
            const known = next[ai]?.[0] ?? told[ai]
            if ((await t.undo()) === 'undone') {
              version++
              if (known === version - 1) {
                told[ai] = version
                delete next[ai]
              }
            }
          }
          ai = random() < 0.5 ? 'a' : 'b'
          await t.begin(ai)
        } else {
          const before = await t.content()
          const reply = await t.call(t.edit(round), turn)
          outcomes |= reply.ok ? 1 : 2
          expect(reply.ok, `round ${round}: ${reply.ok ? '' : reply.message}`).toBe(
            told[ai] === version,
          )
          if (reply.ok) {
            version++
            told[ai] = version
            if (next[ai]?.[0] === version - 1) next[ai] = [version, next[ai]![1]]
          } else {
            expect(reply.code).toBe('stale')
            expect(await t.content()).toEqual(before)
            // what the caller has not been told is said here, or it reads
            if (next[ai]?.[0] !== version)
              expect(reply.message).toMatch(/document changed since|not looked|still editing/)
            if (reply.message.includes('Fit your edit')) next[ai] = [version, turn]
          }
        }
      }
      expect(outcomes).toBe(3)
    }, 120_000)
  })
}
