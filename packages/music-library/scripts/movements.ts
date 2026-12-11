// SPDX-License-Identifier: Apache-2.0
/**
 * Movement cutting (docs/spec/music-library.md, Movements): a whole-work MusicXML is taken
 * as one piece per movement, cut at the bar where a movement starts.
 */

const MEASURE = /<measure[\s>][\s\S]*?<\/measure>/g
// a movement number written at the movement's first bar: "II.", "III Andante", "2. Scherzo"
const MOVEMENT_WORDS = /<words\b[^>]*>\s*(?:[IVX]+|\d{1,2})\.?(?:\s[^<]*)?<\/words>/
// elements of <attributes> a cut must carry into its first bar, in the schema's order
const CARRIED = ['divisions', 'key', 'time', 'staves', 'part-symbol', 'clef', 'transpose']

const measuresOf = (part: string) => [...part.matchAll(MEASURE)].map((m) => m[0])
const numberOf = (measure: string) => /^<measure\b[^>]*\bnumber="([^"]*)"/.exec(measure)?.[1]

/** Bars as written in the first part, each the bar's whole element. */
function firstPart(text: string): string[] {
  const at = text.search(/<part\s+id=/)
  if (at < 0) throw new Error('Not a partwise MusicXML score')
  return measuresOf(text.slice(at, text.indexOf('</part>', at)))
}

/**
 * The 1-based bars where a movement starts, the first always 1. A bar starts a movement when
 * the bar before it ends with a final barline (light-heavy) and the bar restarts the numbering
 * (0 or 1, as MuseScore writes after a section break) or writes a movement number ("II.").
 * A final barline inside a movement (a minuet before its trio, a da capo's Fine) does neither.
 */
export function movementStarts(text: string): number[] {
  const bars = firstPart(text)
  const starts = [1]
  for (let i = 1; i < bars.length; i++) {
    const before = bars[i - 1]!
    const lastBarline = before.slice(before.lastIndexOf('<barline'))
    if (!before.includes('<barline') || !/<bar-style>light-heavy<\/bar-style>/.test(lastBarline))
      continue
    const restart = ['0', '1'].includes(numberOf(bars[i]!) ?? '')
    if (restart || MOVEMENT_WORDS.test(bars[i]!)) starts.push(i + 1)
  }
  return starts
}

/** The movements as 1-based bar ranges, inclusive. */
export function movementRanges(text: string): { from: number; to: number }[] {
  const starts = movementStarts(text)
  const count = firstPart(text).length
  return starts.map((from, i) => ({ from, to: (starts[i + 1] ?? count + 1) - 1 }))
}

const firstElement = (body: string, name: string, all = false) => {
  const re = new RegExp(`<${name}(?=[\\s/>])[^>]*?(?:/>|>[\\s\\S]*?</${name}>)`, 'g')
  const found = body.match(re) ?? []
  return all ? found : found.slice(0, 1)
}

/**
 * The score cut to bars `from`..`to` (1-based, inclusive) in every part. The first bar gets
 * what was in force before it (divisions, key, time, staves, clefs, transposition and the
 * tempo), so the cut plays and reads as it did inside the whole work.
 */
export function cutMeasures(text: string, from: number, to: number): string {
  return text.replace(/(<part\s+id="[^"]*"\s*>)([\s\S]*?)(<\/part>)/g, (_, open, body, close) => {
    const bars = measuresOf(body as string)
    if (from < 1 || to > bars.length || from > to)
      throw new Error(`Bars ${from}-${to} are not in a part of ${bars.length} bars`)
    const state = new Map<string, string>()
    let tempo: string | undefined
    for (const bar of bars.slice(0, from - 1)) {
      for (const attrs of firstElement(bar, 'attributes', true))
        for (const name of CARRIED)
          for (const element of firstElement(attrs, name, true)) {
            // a key or clef per staff is its own state
            const staff = /\bnumber="(\d+)"/.exec(element)?.[1] ?? ''
            state.set(`${name}#${staff}`, element)
          }
      for (const sound of bar.match(/<sound\b[^>]*\btempo="[^"]*"/g) ?? [])
        tempo = /tempo="([^"]*)"/.exec(sound)![1]
    }
    let first = bars[from - 1]!
    const own =
      /^(<measure\b[^>]*>)(\s*<print\b[\s\S]*?(?:\/>|<\/print>))?\s*(<attributes>([\s\S]*?)<\/attributes>)?/.exec(
        first,
      )!
    const ownBody = own[4] ?? ''
    const carried = [...state.entries()]
      .filter(([key]) => {
        const [name, staff] = key.split('#')
        return !firstElement(ownBody, name!, true).some(
          (e) => (/\bnumber="(\d+)"/.exec(e)?.[1] ?? '') === staff,
        )
      })
      .map(([key, element]) => ({ name: key.split('#')[0]!, element }))
    const merged = CARRIED.flatMap((name) => [
      ...carried.filter((c) => c.name === name).map((c) => c.element),
      ...firstElement(ownBody, name, true),
    ]).join('')
    const rest = ownBody
      .replace(
        new RegExp(`<(${CARRIED.join('|')})(?=[\\s/>])[^>]*?(?:/>|>[\\s\\S]*?</\\1>)`, 'g'),
        '',
      )
      .trim()
    const attributes = merged || rest ? `<attributes>${merged}${rest}</attributes>` : ''
    const sound =
      tempo !== undefined && !/<sound\b[^>]*\btempo=/.test(first) ? `<sound tempo="${tempo}"/>` : ''
    first = own[1] + (own[2] ?? '') + attributes + sound + first.slice(own[0].length)
    const head = (body as string).slice(0, (body as string).indexOf(bars[0]!))
    return open + head + [first, ...bars.slice(from, to)].join('') + close
  })
}
