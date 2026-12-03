// SPDX-License-Identifier: Apache-2.0
import { FIELDS } from './stage-core.mjs'

const fields = FIELDS.length
const utf8 = new TextEncoder()
const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })

/** Two 32-bit FNV-1a passes over the ordered ids, in opposite directions. */
export function idsFingerprint(ids) {
  const bytes = utf8.encode(ids.join('\n'))
  let forward = 0x811c9dc5
  let reverse = forward
  for (let i = 0; i < bytes.length; i++) {
    forward = Math.imul(forward ^ bytes[i], 0x01000193)
    reverse = Math.imul(reverse ^ bytes[bytes.length - 1 - i], 0x01000193)
  }
  const hex = (n) => (n >>> 0).toString(16).padStart(8, '0')
  return hex(forward) + hex(reverse)
}

/**
 * A category build's fingerprint: its ids in order and each one's indexed text. Its `.idx`
 * and `.cjk` both carry it, so a `.cjk` from another build (a site update between the two
 * fetches, even one that only changes a title) is refused.
 */
export function buildFingerprint(ids, texts) {
  return idsFingerprint(ids.map((id, i) => id + '\t' + JSON.stringify(texts[i])))
}

function append(out, n) {
  while (n >= 128) {
    out.push((n % 128) + 128)
    n = Math.floor(n / 128)
  }
  out.push(n)
}

function varints(values) {
  const out = []
  for (const value of values) append(out, value)
  return Uint8Array.from(out)
}

/** The uncompressed file. Each section has its own byte length in the header. */
export function encodeStaged(part, metadata) {
  const words = typeof part.keys === 'string'
  const counts = [],
    documents = [],
    occurrences = []
  const { offsets, postings } = part
  for (let k = 0; k + 1 < offsets.length; k++) {
    append(counts, (offsets[k + 1] - offsets[k]) / 3)
    let doc = 0
    for (let i = offsets[k]; i < offsets[k + 1]; i += 3) {
      append(documents, postings[i] - doc)
      doc = postings[i]
      append(occurrences, postings[i + 1] + fields * (postings[i + 2] - 1))
    }
  }
  const sections = [
    words ? utf8.encode(part.keys) : varints(part.keys),
    ...(words ? [varints(part.lengths)] : []),
    counts,
    documents,
    occurrences,
  ]
  const sizes = sections.map((s) => s.length)
  const header = utf8.encode(
    JSON.stringify({ v: 1, ...metadata, fields, keys: offsets.length - 1, sizes }) + '\n',
  )
  const out = new Uint8Array(header.length + sizes.reduce((a, b) => a + b, 0))
  out.set(header)
  let at = header.length
  for (const section of sections) {
    out.set(section, at)
    at += section.length
  }
  return out
}

function invalid() {
  throw new Error('Invalid template search index')
}

const natural = (n) => Number.isSafeInteger(n) && n >= 0

/** Finish a multibyte varint. CJK bigrams and packed counts can exceed 32 bits. */
function readLong(bytes, at, first, cursor) {
  let value = first & 127
  for (let scale = 128; at < bytes.length && scale <= 2 ** 49; scale *= 128) {
    const byte = bytes[at++]
    value += (byte & 127) * scale
    if (byte < 128) {
      if (!Number.isSafeInteger(value)) invalid()
      cursor.next = at
      return value
    }
  }
  invalid()
}

/** Field lengths or numeric CJK keys, directly into the result array. */
function readValues(bytes, values, max) {
  const cursor = { next: 0 }
  let at = 0
  for (let i = 0; i < values.length; i++) {
    let value = bytes[at++]
    if (value >= 128) {
      value = readLong(bytes, at, value, cursor)
      at = cursor.next
      if (value > max) invalid()
    }
    values[i] = value
  }
  if (at !== bytes.length) invalid()
}

function readOffsets(counts, n, max) {
  const offsets = new Int32Array(n + 1)
  const cursor = { next: 0 }
  let countAt = 0
  let total = 0
  for (let k = 0; k < n; k++) {
    let count = counts[countAt++]
    if (count >= 128) {
      count = readLong(counts, countAt, count, cursor)
      countAt = cursor.next
    }
    if (!count) invalid()
    total += count
    offsets[k + 1] = total * 3
  }
  if (countAt !== counts.length || total > max || total * 3 > 0x7fffffff) invalid()
  return offsets
}

function readPostings(documents, occurrences, offsets, docs) {
  const postings = new Int32Array(offsets[offsets.length - 1])
  const cursor = { next: 0 }
  let docAt = 0
  let occurrenceAt = 0
  for (let k = 0; k + 1 < offsets.length; k++) {
    let doc = 0
    const end = offsets[k + 1]
    for (let i = offsets[k]; i < end; i += 3) {
      let delta = documents[docAt++]
      if (delta >= 128) {
        const next = documents[docAt]
        if (next < 128) {
          docAt++
          delta = (delta & 127) + (next << 7)
        } else {
          delta = readLong(documents, docAt, delta, cursor)
          docAt = cursor.next
        }
      }
      doc += delta
      postings[i] = doc
      let packed = occurrences[occurrenceAt++]
      if (packed < 128) {
        const repeats = (packed / fields) | 0
        postings[i + 1] = packed - repeats * fields
        postings[i + 2] = repeats + 1
      } else {
        packed = readLong(occurrences, occurrenceAt, packed, cursor)
        occurrenceAt = cursor.next
        if (packed >= fields * 0x7fffffff) invalid()
        postings[i + 1] = packed % fields
        postings[i + 2] = Math.floor(packed / fields) + 1
      }
    }
    if (doc >= docs || doc > 0x7fffffff) invalid()
  }
  if (docAt !== documents.length || occurrenceAt !== occurrences.length) invalid()
  return postings
}

function decode(bytes, words) {
  const newline = bytes.indexOf(10)
  if (newline < 0) invalid()
  const {
    v,
    docs,
    fields: width,
    keys: n,
    sizes,
    ids,
    styles,
    build,
  } = JSON.parse(text.decode(bytes.subarray(0, newline)))
  if (
    v !== 1 ||
    width !== fields ||
    !natural(docs) ||
    !natural(n) ||
    !Array.isArray(sizes) ||
    sizes.length !== (words ? 5 : 4) ||
    !sizes.every(natural) ||
    (words &&
      (typeof ids !== 'string' ||
        !Array.isArray(styles) ||
        !styles.every((s) => typeof s === 'string'))) ||
    (build !== undefined && typeof build !== 'string')
  )
    invalid()
  let at = newline + 1
  const sections = sizes.map((size) => bytes.subarray(at, (at += size)))
  if (at !== bytes.length) invalid()
  const keyBytes = sections.shift()
  const lengthBytes = words ? sections.shift() : undefined
  const [counts, documents, occurrences] = sections
  if (n > keyBytes.length || n > counts.length) invalid()
  let keys, lengths
  if (words) {
    keys = text.decode(keyBytes)
    let lines = keys ? 1 : 0
    for (let i = keys.indexOf('\n'); i !== -1; i = keys.indexOf('\n', i + 1)) lines++
    if (lines !== n || docs * fields > lengthBytes.length) invalid()
    lengths = new Int32Array(docs * fields)
    readValues(lengthBytes, lengths, 0x7fffffff)
  } else {
    keys = new Float64Array(n)
    readValues(keyBytes, keys, Number.MAX_SAFE_INTEGER)
  }
  const offsets = readOffsets(counts, n, Math.min(documents.length, occurrences.length))
  const postings = readPostings(documents, occurrences, offsets, docs)
  return {
    docs,
    keys,
    offsets,
    postings,
    ...(words ? { lengths, styles, ids } : {}),
    // both files name their build: a CJK file may arrive from a later one than the words
    ...(build === undefined ? {} : { build }),
  }
}

export const decodeWords = (bytes) => decode(bytes, true)
export const decodeCjk = (bytes) => decode(bytes, false)
