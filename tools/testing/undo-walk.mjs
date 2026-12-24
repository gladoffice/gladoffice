// SPDX-License-Identifier: Apache-2.0
// A random walk of an editor's operations against a plain list of its states: every undo gives
// back the state before the operation, every redo the one after it, step by step and for the
// whole walk. `state` names the parts of a state, so a fault says which part differs.

/** a seeded generator, so a failing walk runs again */
export function seeded(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), a | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export const pick = (random, list) => list[Math.floor(random() * list.length)]

export async function undoWalk(core, random, count) {
  const same = async (want, when) => {
    const got = await core.state()
    for (const part of Object.keys(want))
      if (got[part] !== want[part])
        throw new Error(`${when}: ${part} is ${got[part]}, not ${want[part]}`)
  }
  // the state at each depth of the history, with the operation that led to it
  const states = [{ name: 'the start', parts: await core.state() }]
  for (let n = 0; n < count; n++) {
    const depth = core.depth()
    const name = await core.act(random)
    const parts = await core.state()
    const made = core.depth() - depth
    if (made < 0 || made > 1) throw new Error(`${name}: ${made} steps`)
    if (!made) {
      await same(states.at(-1).parts, `${name} made no step`)
      continue
    }
    await core.undo()
    await same(states.at(-1).parts, `undo of ${name}`)
    await core.redo()
    await same(parts, `redo of ${name}`)
    states.push({ name, parts })
  }
  for (let i = states.length - 1; i > 0; i--) {
    await core.undo()
    await same(states[i - 1].parts, `undo of the whole walk, at ${states[i].name}`)
  }
  for (const { name, parts } of states.slice(1)) {
    await core.redo()
    await same(parts, `redo of the whole walk, at ${name}`)
  }
}
