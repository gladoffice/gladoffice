// SPDX-License-Identifier: Apache-2.0
/**
 * Mutations of ordinary files for the campaign (README.md): an ordinary file with one to
 * three small damages, put where a reader looks. A flipped byte in a zip only fails its
 * checksum, so a package's parts are changed inside and packed again.
 */
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'

const NUMBERS = [
  '0',
  '-1',
  '1',
  '65536',
  '2147483648',
  '1e9',
  '-0.5',
  'NaN',
  '',
  '99999999999999999999',
]

const picker = (random) => (n) => Math.floor(random() * n)

/** One damage to an XML text: an element, an attribute or a value gone, twice or changed. */
export function mutateXml(xml, random) {
  const pick = picker(random)
  const elements = [...xml.matchAll(/<([\w:.-]+)(\s[^<>]*?)?(\/?)>/g)]
  if (elements.length < 2) return xml.slice(0, pick(xml.length))
  // the root stays: without it nothing is read
  const tag = elements[1 + pick(elements.length - 1)]
  const end = tag[3] ? tag.index + tag[0].length : closing(xml, tag)
  const cut = (from, to, text = '') => xml.slice(0, from) + text + xml.slice(to)
  const attributes = [...(tag[2] ?? '').matchAll(/([\w:.-]+)="([^"]*)"/g)]
  const action = pick(attributes.length ? 8 : 4)
  if (action === 0) return cut(tag.index, end)
  if (action === 1) return cut(end, end, xml.slice(tag.index, end))
  // moved: to just after another element's opening tag
  if (action === 2) {
    const element = xml.slice(tag.index, end)
    const rest = cut(tag.index, end)
    const places = [...rest.matchAll(/<[\w:.-]+(?:\s[^<>]*?)?>/g)].filter(
      (m) => !m[0].endsWith('/>'),
    )
    const place = places[pick(places.length)]
    const at = place.index + place[0].length
    return rest.slice(0, at) + element + rest.slice(at)
  }
  if (action === 3) {
    // the content alone goes
    if (tag[3]) return cut(tag.index, end)
    // from before `end`, where the parent's closing tag may follow at once
    return cut(tag.index + tag[0].length, xml.lastIndexOf('</', end - 1))
  }
  const attribute = attributes[pick(attributes.length)]
  const [whole, name, value] = attribute
  const at = tag.index + 1 + tag[1].length + attribute.index
  if (action === 4) return cut(at, at + whole.length)
  // another element's value of the same attribute: an id twice, a reference to the wrong one
  const others = [...xml.matchAll(new RegExp(`\\s${name}="([^"]*)"`, 'g'))]
  const next =
    action === 5 || !/^-?[\d.]+$/.test(value)
      ? others[pick(others.length)][1]
      : NUMBERS[pick(NUMBERS.length)]
  return cut(at, at + whole.length, `${name}="${next}"`)
}

/** Where the element opened by `tag` ends. */
function closing(xml, tag) {
  const same = new RegExp(`<(/?)${tag[1].replace(/[.]/g, '\\.')}(?=[\\s/>])[^<>]*?(/?)>`, 'g')
  same.lastIndex = tag.index
  let depth = 0
  for (let m = same.exec(xml); m; m = same.exec(xml)) {
    if (m[1]) depth--
    else if (!m[2]) depth++
    if (depth === 0) return m.index + m[0].length
  }
  return tag.index + tag[0].length
}

/** One damage to a JSON text. */
export function mutateJson(json, random) {
  const pick = picker(random)
  const doc = JSON.parse(json)
  const places = []
  const walk = (value) => {
    for (const key of Object.keys(value)) {
      places.push([value, key])
      if (value[key] && typeof value[key] === 'object') walk(value[key])
    }
  }
  walk(doc)
  const [parent, key] = places[pick(places.length)]
  const other = places[pick(places.length)]
  const values = [null, 0, -1, 1e9, '', [], {}, 'x', other[0][other[1]]]
  const action = pick(4)
  if (action === 0) {
    if (Array.isArray(parent)) parent.splice(Number(key), 1)
    else delete parent[key]
  } else if (action === 1 && Array.isArray(parent)) parent.splice(Number(key), 0, parent[key])
  else parent[key] = values[pick(values.length)]
  return JSON.stringify(doc)
}

/** One damage to a text of lines and fields: a line gone, twice or cut, a number changed. */
export function mutateLines(text, random) {
  const pick = picker(random)
  const lines = text.split('\n')
  const at = pick(lines.length)
  const action = pick(4)
  if (action === 0) lines.splice(at, 1)
  else if (action === 1) lines.splice(at, 0, lines[pick(lines.length)])
  else if (action === 2) lines[at] = lines[at].slice(0, pick(lines[at].length + 1))
  else lines[at] = lines[at].replace(/\d+/, () => NUMBERS[pick(NUMBERS.length)])
  return lines.join('\n')
}

function mutateBytes(bytes, random) {
  const pick = picker(random)
  const action = pick(5)
  if (action === 0) return bytes.slice(0, pick(bytes.length))
  const copy = bytes.slice()
  const at = pick(copy.length)
  if (action === 1) copy.fill(0, at, at + 1 + pick(64))
  // a PDF's objects and a MIDI file's events are shifted by bytes that are gone or twice
  else if (action === 2) copy.copyWithin(at, at + 1 + pick(16))
  else for (let i = 0; i < 1 + pick(8); i++) copy[pick(copy.length)] ^= 1 << pick(8)
  return copy
}

/** The numbers and names of a PDF's uncompressed objects, with their length kept. */
function mutatePdf(bytes, random) {
  const pick = picker(random)
  const text = Buffer.from(bytes).toString('latin1')
  const tokens = [...text.matchAll(/(?<=[\s[(])(\d{1,10}|\/[A-Za-z]{2,20})(?=[\s\]/>])/g)]
  if (!tokens.length || pick(4) === 0) return mutateBytes(bytes, random)
  const token = tokens[pick(tokens.length)]
  const same = tokens.filter((t) => t[0].length === token[0].length)
  const next = same[pick(same.length)][0]
  const copy = bytes.slice()
  copy.set(Buffer.from(next, 'latin1'), token.index)
  return copy
}

const isText = (name) => /\.(xml|rels|opf|ncx|xhtml|html|svg|vml|json|css|txt)$/i.test(name)

function mutateText(name, text, random) {
  if (/^\s*</.test(text)) return mutateXml(text, random)
  if (/^\s*[{[]/.test(text)) return mutateJson(text, random)
  return mutateLines(text, random)
}

function mutatePackage(bytes, random) {
  const pick = picker(random)
  const files = unzipSync(bytes)
  const names = Object.keys(files).filter((name) => files[name].length)
  // half the damage goes to the parts that hold content, the rest anywhere
  const main = names.filter((n) =>
    /(^|\/)(document|slide\d+|sheet\d+|workbook|styles|numbering|sharedStrings|presentation|content|design)\.(xml|opf|json)$/.test(
      n,
    ),
  )
  const from = main.length && pick(2) ? main : names
  const name = from[pick(from.length)]
  if (pick(12) === 0) delete files[name]
  else if (isText(name)) files[name] = strToU8(mutateText(name, strFromU8(files[name]), random))
  else files[name] = mutateBytes(files[name], random)
  // the glad package's first entry is stored, and its reader looks for it there
  return zipSync(
    Object.fromEntries(
      Object.entries(files).map(([n, d]) => [n, [d, { level: n === 'mimetype' ? 0 : 6 }]]),
    ),
    // the present time would make the same case another file
    { mtime: new Date(2026, 0, 1) },
  )
}

function mutateOnce(name, bytes, random) {
  const pick = picker(random)
  // now and then a package or a text is damaged as bytes, not in a part or a value
  if (pick(20) === 0) return mutateBytes(bytes, random)
  if (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 3) return mutatePackage(bytes, random)
  if (/\.pdf$/i.test(name)) return mutatePdf(bytes, random)
  if (/\.(svg|musicxml|csv|gladmusic)$/i.test(name))
    return strToU8(mutateText(name, strFromU8(bytes), random))
  return mutateBytes(bytes, random)
}

/** `bytes` with one to three damages, always the same ones for the same random numbers. */
export function mutate(name, bytes, random) {
  let out = bytes
  try {
    for (let i = 1 + picker(random)(3); i > 0 && out.length; i--)
      out = mutateOnce(name, out, random)
  } catch {
    // the damage before this one left no package or no JSON to damage inside
  }
  return out
}
