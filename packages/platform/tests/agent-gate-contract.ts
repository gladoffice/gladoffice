// SPDX-License-Identifier: Apache-2.0
// What the agent of every editor keeps while the person and a second AI edit the same document
// (docs/spec/agent-rpc.md, Places). Each editor runs it on its own surface and its own document;
// apps/web/tests/agent-gate-registry.test.ts sees to it that none is left out.
import { afterEach, describe, expect, it } from 'vitest'
import type { AgentSurface, Reply, ToolExecution } from '../src/agent'

interface GateCall {
  name: string
  input: Record<string, unknown>
}
export interface GateDocument {
  surface: AgentSurface
  /** One change by the person, on the editor's own way; the words it wrote. */
  person(n: number): string | Promise<string>
  /** What the document holds, to see that a refused edit changed nothing. */
  content(): unknown
  /** An edit by the AI that changes the document in any state of it. */
  edit(n: number): GateCall
  read: GateCall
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
  { names, rounds = 200 }: { names: boolean; rounds?: number },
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
      doc = await open()
      const { surface } = doc
      let run = ''
      return {
        ...doc,
        look: async (reader?: string) => value(await surface.inspect(reader ? { reader } : {})),
        async begin(reader?: string) {
          run = `run-${++runs}`
          value(
            await surface.beginRun({
              runId: run,
              attachmentIds: [],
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
      if (names) expect(refused.ok ? '' : refused.message).toContain(words)
      // what the refusal could not name is read first
      else expect(done(await t.call(t.read, 5)).output).toContain('The document changed since')
      expect(done(await t.call(t.edit(2), 6)).mutated).toBe(true)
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
        if (pick < 0.2) {
          await t.person(round)
          version++
        } else if (pick < 0.4) {
          done(await t.call(t.read, turn))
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
