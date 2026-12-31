// SPDX-License-Identifier: Apache-2.0
// Runs in an editor's history (docs/spec/ai.md, Hear an AI edit before it is kept).
import { describe, expect, it } from 'vitest'
import { createRunEdits } from '../src/run-edits'

/** A text whose steps are the texts they left. */
function history() {
  const undo: string[] = []
  let redo: string[] = []
  let now = ''
  let locked = false
  const step = (to: 'undo' | 'redo') => {
    if (locked) return false
    if (to === 'undo') {
      redo.push(now)
      now = undo.pop()!
    } else {
      undo.push(now)
      now = redo.pop()!
    }
    return true
  }
  const edits = createRunEdits<string>({
    latest: (count) => (undo.length ? [...undo.slice(1), now].slice(-count) : []),
    next: () => redo.at(-1),
    join: (count) => void undo.splice(undo.length - count + 1),
    step,
  })
  const type = (text: string) => {
    undo.push(now)
    redo = []
    now += text
  }
  return {
    edits,
    type,
    undo: () => step('undo'),
    redo: () => step('redo'),
    run(id: string, texts: string[], how: { outside?: boolean; continues?: string } = {}) {
      for (const text of texts) {
        type(text)
        edits.add(id)
      }
      edits.end(id, { outside: how.outside === true, continues: how.continues })
    },
    lock: (on: boolean) => void (locked = on),
    get now() {
      return now
    },
    get steps() {
      return undo.length
    },
  }
}

describe('run edits', () => {
  it('a run of several batches is one step', () => {
    const doc = history()
    doc.type('Me ')
    doc.run('r1', ['A', 'B', 'C'])
    expect(doc.steps).toBe(2)
    expect(doc.edits.listen({})).toEqual({ runId: 'r1', shown: 'after' })
    doc.undo()
    expect(doc.now).toBe('Me ')
  })

  it("Before and After are the run's undo and redo", () => {
    const doc = history()
    doc.run('r1', ['A', 'B'])
    expect(doc.edits.listen({ show: 'before' })).toEqual({ runId: 'r1', shown: 'before' })
    expect(doc.now).toBe('')
    // pressed twice, it stays
    expect(doc.edits.listen({ show: 'before' })?.shown).toBe('before')
    expect(doc.edits.listen({ show: 'after' })?.shown).toBe('after')
    expect(doc.now).toBe('AB')
    // the person's own Redo shows After too
    doc.edits.listen({ show: 'before' })
    doc.redo()
    expect(doc.edits.listen({})?.shown).toBe('after')
  })

  it("the person's own Undo of the run closes the choice and is never taken back", () => {
    const doc = history()
    doc.run('r1', ['A'])
    // also after a look at Before
    doc.edits.listen({ show: 'before' })
    doc.edits.listen({ show: 'after' })
    doc.undo()
    expect(doc.edits.listen({ show: 'after' })).toBeNull()
    expect(doc.now).toBe('')
  })

  it('an edit on either side closes the choice', () => {
    const after = history()
    after.run('r1', ['A'])
    after.type('Mine')
    expect(after.edits.listen({ show: 'before' })).toBeNull()
    expect(after.now).toBe('AMine')
    expect(after.edits.undoRun('r1')).toBe('not-latest')
    const before = history()
    before.run('r1', ['A'])
    before.edits.listen({ show: 'before' })
    before.type('Mine')
    expect(before.edits.listen({ show: 'after' })).toBeNull()
    // their edit undone: Redo would bring back theirs, never the run
    before.undo()
    expect(before.edits.listen({ show: 'after' })).toBeNull()
    expect(before.now).toBe('')
  })

  it('Undo past the run closes the choice', () => {
    const doc = history()
    doc.type('Me')
    doc.run('r1', ['A'])
    doc.edits.listen({ show: 'before' })
    doc.undo()
    expect(doc.edits.listen({})).toBeNull()
  })

  it('Keep on Before brings the edit back and closes the choice', () => {
    const doc = history()
    doc.run('r1', ['A', 'B'])
    doc.edits.listen({ show: 'before' })
    expect(doc.edits.listen({ keep: true })).toBeNull()
    expect(doc.now).toBe('AB')
    expect(doc.steps).toBe(1)
    expect(doc.edits.listen({})).toBeNull()
    expect(doc.edits.undoRun('r1')).toBe('undone')
    expect(doc.now).toBe('')
  })

  it('a refused side or Keep says so, and the choice stays', () => {
    const doc = history()
    doc.run('r1', ['A'])
    doc.lock(true)
    expect(() => doc.edits.listen({ show: 'before' })).toThrow('refused Undo')
    // no message between: the refusal itself leaves After
    doc.lock(false)
    doc.undo()
    expect(doc.edits.listen({})).toBeNull()
    doc.run('r2', ['A'])
    doc.edits.listen({ show: 'before' })
    doc.lock(true)
    expect(() => doc.edits.listen({ keep: true })).toThrow('refused Redo')
    expect(doc.edits.listen({})).toEqual({ runId: 'r2', shown: 'before' })
    doc.lock(false)
    expect(doc.edits.listen({ keep: true })).toBeNull()
    expect(doc.now).toBe('A')
  })

  it('a refused Undo run says so, and the edit and the choice stay', () => {
    const doc = history()
    doc.run('r1', ['A'])
    doc.lock(true)
    expect(() => doc.edits.undoRun('r1')).toThrow('refused')
    expect(doc.now).toBe('A')
    expect(doc.edits.listen({})).toEqual({ runId: 'r1', shown: 'after' })
    doc.lock(false)
    expect(doc.edits.undoRun('r1')).toBe('undone')
    expect(doc.now).toBe('')
  })

  it('Undo run on Before only closes the choice', () => {
    const doc = history()
    doc.type('Me')
    doc.run('r1', ['A'])
    doc.edits.listen({ show: 'before' })
    expect(doc.edits.undoRun('r1')).toBe('undone')
    expect(doc.now).toBe('Me')
    expect(doc.edits.listen({})).toBeNull()
    expect(doc.edits.undoRun('r1')).toBe('gone')
    doc.redo()
    expect(doc.now).toBe('MeA')
  })

  it('a Continue joins the run it continues, kept or not', () => {
    for (const keep of [false, true]) {
      const doc = history()
      doc.run('r1', ['A', 'B'])
      if (keep) doc.edits.listen({ keep: true })
      doc.run('r2', ['C', 'D'], { continues: 'r1' })
      expect(doc.steps).toBe(1)
      expect(doc.edits.listen({ show: 'before' })).toEqual({ runId: 'r2', shown: 'before' })
      expect(doc.now).toBe('')
      doc.edits.listen({ show: 'after' })
      // the session takes the parts back newest first
      expect(doc.edits.undoRun('r2')).toBe('undone')
      expect(doc.edits.undoRun('r1')).toBe('gone')
      expect(doc.now).toBe('')
    }
  })

  it('a Continue after an edit of the person is an edit of its own', () => {
    const doc = history()
    doc.run('r1', ['A'])
    doc.type('Mine')
    doc.run('r2', ['C'], { continues: 'r1' })
    doc.edits.listen({ show: 'before' })
    expect(doc.now).toBe('AMine')
  })

  it('an edit inside the run leaves its steps and offers nothing', () => {
    const doc = history()
    doc.type('A')
    doc.edits.add('r1')
    doc.type('Mine')
    doc.type('B')
    doc.edits.add('r1')
    doc.edits.end('r1', { outside: false })
    expect(doc.steps).toBe(3)
    expect(doc.edits.listen({})).toBeNull()
    expect(doc.edits.undoRun('r1')).toBe('not-latest')
  })

  it('an outside run keeps its steps and offers nothing', () => {
    const doc = history()
    doc.run('r1', ['A', 'B'], { outside: true })
    expect(doc.steps).toBe(2)
    expect(doc.edits.listen({})).toBeNull()
    expect(doc.edits.undoRun('r1')).toBe('undone')
    expect(doc.now).toBe('')
  })

  it('a run that changes nothing leaves the choice open', () => {
    const doc = history()
    doc.run('r1', ['A'])
    doc.run('r2', [])
    expect(doc.edits.listen({})).toEqual({ runId: 'r1', shown: 'after' })
  })
})
