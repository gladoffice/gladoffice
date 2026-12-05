// SPDX-License-Identifier: Apache-2.0
// A reader for polygon shapefiles (ESRI Shapefile Technical Description, 1998): the .shp
// geometry and the .dbf attributes. The map outlines (natural-earth.mjs) read the Natural Earth
// download with it, so nothing from the download runs; every length is checked against the file.

const POLYGON = 5
const NULL_SHAPE = 0

/** The polygons of a .shp file: one `{ rings }` per record (`null` for a null shape). */
export function readShp(buffer) {
  if (buffer.length < 100 || buffer.readInt32BE(0) !== 9994)
    throw new Error('not a shapefile (file code 9994 missing)')
  const records = []
  let at = 100
  while (at + 8 <= buffer.length) {
    const bytes = buffer.readInt32BE(at + 4) * 2
    const start = at + 8
    const end = start + bytes
    if (bytes < 4 || end > buffer.length)
      throw new Error(`a record at byte ${at} runs past the file`)
    const type = buffer.readInt32LE(start)
    if (type === NULL_SHAPE) records.push(null)
    else if (type !== POLYGON) throw new Error(`shape type ${type} at byte ${at}; only polygons`)
    else records.push({ rings: polygonRings(buffer, start, end) })
    at = end
  }
  return records
}

function polygonRings(buffer, start, end) {
  if (start + 44 > end) throw new Error(`a polygon at byte ${start} is too short`)
  const parts = buffer.readInt32LE(start + 36)
  const points = buffer.readInt32LE(start + 40)
  const first = start + 44 + 4 * parts
  if (parts < 1 || points < 0 || first + 16 * points > end)
    throw new Error(`a polygon at byte ${start} has inconsistent counts`)
  const offsets = []
  for (let p = 0; p < parts; p++) offsets.push(buffer.readInt32LE(start + 44 + 4 * p))
  offsets.push(points)
  const rings = []
  for (let p = 0; p < parts; p++) {
    const [from, to] = [offsets[p], offsets[p + 1]]
    if (from < 0 || to > points || from > to)
      throw new Error(`a polygon at byte ${start} has a bad part index`)
    const ring = []
    for (let i = from; i < to; i++) {
      const x = buffer.readDoubleLE(first + 16 * i)
      const y = buffer.readDoubleLE(first + 16 * i + 8)
      if (!Number.isFinite(x) || !Number.isFinite(y))
        throw new Error(`a polygon at byte ${start} has a point that is not a number`)
      ring.push([x, y])
    }
    rings.push(ring)
  }
  return rings
}

/** The records of a .dbf file as objects of trimmed strings, by field name. */
export function readDbf(buffer) {
  if (buffer.length < 32) throw new Error('not a dBASE file')
  const count = buffer.readUInt32LE(4)
  const headerBytes = buffer.readUInt16LE(8)
  const recordBytes = buffer.readUInt16LE(10)
  if (headerBytes + count * recordBytes > buffer.length)
    throw new Error('the dBASE records run past the file')
  const fields = []
  for (let at = 32; at + 32 <= headerBytes && buffer[at] !== 0x0d; at += 32) {
    const name = buffer.toString('latin1', at, at + 11).replace(/\0.*$/s, '')
    fields.push({ name, bytes: buffer[at + 16] })
  }
  const rows = []
  for (let r = 0; r < count; r++) {
    let at = headerBytes + r * recordBytes + 1 // the deletion flag
    const row = {}
    for (const { name, bytes } of fields) {
      row[name] = buffer.toString('utf8', at, at + bytes).trim()
      at += bytes
    }
    rows.push(row)
  }
  return rows
}
