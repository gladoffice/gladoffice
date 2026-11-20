// SPDX-License-Identifier: Apache-2.0
// Writing `.px` text back (README.md in this folder, "The editor"): the editor changes the
// art pixels, frames and legend of a `.px` by rewriting only the lines it touches, so
// comments, the header and the layout of the rest stay byte for byte; `writePx` writes a
// whole file in the canonical layout. Pure functions with no Node imports, so the editor
// page can inline this file.

import { parsePx } from './px-core.mjs'

const split = (text) => text.replace(/\r\n?/g, '\n').split('\n')

/** The text's frames as `{ name, rows: [string], line, rowLines: [line index] }` (0-based lines). */
function framesOf(text) {
  return parsePx(text).frames.map((f) => ({
    name: f.name,
    line: f.line - 1,
    rows: f.rows.map((r) => r.text),
    rowLines: f.rows.map((r) => r.line - 1),
  }))
}

/** The index of the last line that belongs to a frame (its last row, or its `frame` line). */
const lastLineOf = (f) => (f.rowLines.length ? f.rowLines[f.rowLines.length - 1] : f.line)

/**
 * Replaces the rows of frame `index` with `rows` (strings of legend letters). The new rows
 * take the place of the old ones; every other line stays as it was.
 */
export function setFrameRows(text, index, rows) {
  const lines = split(text)
  const f = framesOf(text)[index]
  if (!f) throw new Error(`no frame ${index}`)
  const drop = new Set(f.rowLines)
  const at = f.rowLines.length ? f.rowLines[0] : f.line + 1
  const out = []
  lines.forEach((line, i) => {
    if (i === at) out.push(...rows)
    if (!drop.has(i)) out.push(line)
  })
  if (at >= lines.length) out.push(...rows)
  return out.join('\n')
}

/**
 * Adds a frame named `name` with `rows` after frame `after`. A still (`pixels`) becomes an
 * animated asset: its block is renamed `frame <first>` (default `frame-1`).
 */
export function insertFrame(text, after, name, rows, first = 'frame-1') {
  const lines = split(text)
  const frames = framesOf(text)
  const f = frames[after]
  if (!f) throw new Error(`no frame ${after}`)
  if (f.name === null) lines[f.line] = `frame ${first}`
  lines.splice(lastLineOf(f) + 1, 0, '', `frame ${name}`, ...rows)
  return lines.join('\n')
}

/** Removes frame `index` (its `frame` line, its rows and one blank line before it). */
export function deleteFrame(text, index) {
  const lines = split(text)
  const frames = framesOf(text)
  if (frames.length < 2) throw new Error('an asset keeps at least one frame')
  const f = frames[index]
  if (!f) throw new Error(`no frame ${index}`)
  let start = f.line
  if (start > 0 && !lines[start - 1].trim()) start--
  lines.splice(start, lastLineOf(f) + 1 - start)
  return lines.join('\n')
}

/** Renames frame `index`, in its `frame` line and in every `clip:` line. */
export function renameFrame(text, index, name) {
  const lines = split(text)
  const f = framesOf(text)[index]
  if (!f || f.name === null) throw new Error(`no named frame ${index}`)
  lines[f.line] = `frame ${name}`
  const old = f.name
  return lines
    .map((line) => {
      const m = /^(clip:\s*[a-z0-9-]+\s*=\s*)(.*)$/.exec(line)
      if (!m) return line
      return m[1] + m[2].replace(/\S+/g, (w) => (w === old ? name : w))
    })
    .join('\n')
}

/**
 * Adds `  <letter> = <ref>` at the end of the legend (a `legend:` line is added before the
 * first frame when there is none).
 */
export function addLegend(text, letter, ref) {
  const lines = split(text)
  const entry = `  ${letter} = ${ref}`
  const start = lines.findIndex((l) => l.trimEnd() === 'legend:')
  if (start === -1) {
    const first = lines.findIndex((l) => /^(frame\s+\S+|pixels)\s*$/.test(l.trimEnd()))
    lines.splice(first === -1 ? lines.length : first, 0, 'legend:', entry)
    return lines.join('\n')
  }
  let last = start
  for (let i = start + 1; i < lines.length; i++) {
    const l = lines[i]
    if (/^\s+\S\s*=/.test(l)) last = i
    else if (l.trim() && !l.trimStart().startsWith('#')) break
  }
  lines.splice(last + 1, 0, entry)
  return lines.join('\n')
}

const LETTERS = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ', ...'abcdefghijklmnopqrstuvwxyz', ...'0123456789']

/**
 * A letter not yet in the legend (a Map or object of letters) for the colour `ref`: the
 * swatch's initial (upper case for the base, lower case for a tone) when free, else the
 * first free letter or digit; null when all 62 are taken.
 */
export function freeLetter(legend, ref) {
  const taken = new Set(legend instanceof Map ? legend.keys() : Object.keys(legend))
  const [swatch, tone] = ref.split('.')
  const initial = swatch[0] ?? ''
  const wish = tone ? [initial.toLowerCase(), initial.toUpperCase()] : [initial.toUpperCase()]
  return [...wish, ...LETTERS].find((c) => LETTERS.includes(c) && !taken.has(c)) ?? null
}

/**
 * A whole `.px` text in the canonical layout: comment lines, the header (`[key, value]`
 * pairs in order, `clip` pairs included), the legend (`[letter, ref]`, `.` first), then
 * each frame (`name` null for a still) after a blank line.
 */
export function writePx({ comments = [], header, legend, frames }) {
  const out = comments.map((c) => `# ${c}`)
  for (const [key, value] of header) out.push(`${key}: ${value}`)
  out.push('legend:', '  . = none')
  for (const [letter, ref] of legend) if (letter !== '.') out.push(`  ${letter} = ${ref}`)
  for (const f of frames) out.push('', f.name === null ? 'pixels' : `frame ${f.name}`, ...f.rows)
  return `${out.join('\n')}\n`
}

/** The model `writePx` takes, read from a `.px` text (comments after the first header line are dropped). */
export function pxModel(text) {
  const p = parsePx(text)
  const comments = []
  for (const line of split(text)) {
    if (!line.trim()) continue
    if (!line.trimStart().startsWith('#')) break
    comments.push(line.replace(/^\s*#\s?/, ''))
  }
  const header = []
  const keyed = Object.entries(p.header).map(([k, v]) => [v.line, [k, v.value]])
  const clips = p.clips.map((c) => [c.line, ['clip', `${c.name} = ${c.frames.join(' ')}`]])
  for (const [, pair] of [...keyed, ...clips].sort((a, b) => a[0] - b[0])) header.push(pair)
  const legend = [...p.legend].map(([letter, ref]) => [letter, ref ?? 'none'])
  const frames = p.frames.map((f) => ({ name: f.name, rows: f.rows.map((r) => r.text) }))
  return { comments, header, legend, frames }
}
