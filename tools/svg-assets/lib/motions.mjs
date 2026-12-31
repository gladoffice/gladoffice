// SPDX-License-Identifier: Apache-2.0
// The ready motions of a `parts` asset (docs/spec/svg-asset-library.md, 10, Own motions).

const CHANNEL = /\.(x|y|scaleX|scaleY|opacity)$/
const EASES = ['smooth', 'linear', 'inOut', 'hold']
const isRecord = (v) => !!v && typeof v === 'object' && !Array.isArray(v)

export function checkMotions({ m, error }) {
  if (m.motions === undefined) return
  const bad = (text) => error('motions', text)
  if (m.rig !== 'parts') return bad("only a parts asset has motions; a standard rig's are shared")
  if (!isRecord(m.motions) || !Object.keys(m.motions).length)
    return bad('motions is an object with at least one motion')
  const bones = isRecord(m.bones) ? m.bones : {}
  for (const [id, motion] of Object.entries(m.motions)) {
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id)) bad(`"${id}" is not lower-case words with hyphens`)
    if (!isRecord(motion)) {
      bad(`${id} is not an object`)
      continue
    }
    for (const key of Object.keys(motion))
      if (!['duration', 'loop', 'keys', 'spin'].includes(key)) bad(`${id}: unknown field ${key}`)
    const { duration, loop, keys, spin } = motion
    if (!(duration >= 200 && duration <= 20000)) bad(`${id}: duration is 200-20000 ms`)
    if (typeof loop !== 'boolean') bad(`${id}: loop is true or false`)
    if (!Array.isArray(keys) || !keys.length) {
      bad(`${id}: keys is a list of at least one key`)
      continue
    }
    keys.forEach((key, i) => {
      const last = loop ? key?.time < duration : key?.time <= duration
      if (!(i ? key?.time > keys[i - 1]?.time : key?.time === 0) || !last)
        bad(`${id}: key times start at 0 and rise within the duration (key ${i})`)
      if (key?.ease !== undefined && !EASES.includes(key.ease))
        bad(`${id}: ease is one of ${EASES.join(', ')}`)
      for (const [name, v] of Object.entries(key?.values ?? {})) {
        if (!Object.hasOwn(bones, name.replace(CHANNEL, ''))) bad(`${id}: no bone for "${name}"`)
        if (!Number.isFinite(v)) bad(`${id}: ${name} is not a number`)
      }
    })
    if (spin === undefined) continue
    if (!loop || !isRecord(spin)) bad(`${id}: spin is whole turns by bone, in a loop`)
    else
      for (const [bone, turns] of Object.entries(spin))
        if (!Object.hasOwn(bones, bone) || !Number.isInteger(turns) || !turns)
          bad(`${id}: spin ${bone} is not whole turns of a bone`)
  }
}
