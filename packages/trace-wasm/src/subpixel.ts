// SPDX-License-Identifier: Apache-2.0
// Refines palette labels at antialiased edges before tracing the outlines.
import { NONE, type LabelMap, type Rgba } from './types'

function softEdges({ width, height, labels, palette }: LabelMap, { data }: Rgba) {
  const other = new Uint8Array(labels.length)
  const coverage = new Float32Array(labels.length).fill(1)
  const neighbours = new Uint8Array(4)
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i++) {
      const own = labels[i]!
      const left = x > 0 ? labels[i - 1]! : own
      const right = x + 1 < width ? labels[i + 1]! : own
      const up = y > 0 ? labels[i - width]! : own
      const down = y + 1 < height ? labels[i + width]! : own
      if (left === own && right === own && up === own && down === own) continue

      neighbours[0] = left
      neighbours[1] = right
      neighbours[2] = up
      neighbours[3] = down
      let alternate = 256
      let most = 0
      for (let j = 0; j < 4; j++) {
        const label = neighbours[j]!
        if (label === own) continue
        const count =
          Number(left === label) +
          Number(right === label) +
          Number(up === label) +
          Number(down === label)
        if (count > most || (count === most && label < alternate)) {
          alternate = label
          most = count
        }
      }

      other[i] = alternate
      const offset = i * 4
      if (own === NONE || alternate === NONE) {
        const alpha = data[offset + 3]! / 255
        coverage[i] = own === NONE ? 1 - alpha : alpha
      } else {
        const [r, g, b] = palette[alternate]!
        const [ownR, ownG, ownB] = palette[own]!
        const dr = ownR - r
        const dg = ownG - g
        const db = ownB - b
        const lengthSquared = dr * dr + dg * dg + db * db
        if (lengthSquared === 0) continue
        const dot =
          dr * (data[offset]! - r) + dg * (data[offset + 1]! - g) + db * (data[offset + 2]! - b)
        coverage[i] = Math.min(1, Math.max(0, dot / lengthSquared))
      }
    }
  }
  return { other, coverage }
}

function cellStarts(length: number, factor: number): Int32Array {
  const starts = new Int32Array(length + 2)
  for (let i = 0; i < length; i++) starts[i + 1] = Math.ceil((i + 0.5) * factor - 0.5)
  starts[length + 1] = length * factor
  return starts
}

export function refineLabels(map: LabelMap, rgba: Rgba, factor = 2): LabelMap {
  if (factor === 1) return map
  const { width, height, labels, palette, scale } = map
  const wide = width * factor
  const tall = height * factor
  const refined = new Uint8Array(wide * tall)
  const { other, coverage } = softEdges(map, rgba)

  const columns = cellStarts(width, factor)
  const rows = cellStarts(height, factor)
  const pixels = new Int32Array(4)
  const candidates = new Uint8Array(8)
  const values = new Float64Array(32)
  const startScores = new Float64Array(8)
  const scoreChanges = new Float64Array(8)
  for (let row = 0; row <= height; row++) {
    const top = Math.max(0, row - 1) * width
    const bottom = Math.min(height - 1, row) * width
    const startY = rows[row]!
    const endY = rows[row + 1]!
    const splitY = row * factor
    for (let col = 0; col <= width; col++) {
      const left = Math.max(0, col - 1)
      const right = Math.min(width - 1, col)
      const startX = columns[col]!
      const weakest = Math.min(
        coverage[top + left]!,
        coverage[bottom + left]!,
        coverage[top + right]!,
        coverage[bottom + right]!,
      )
      const label = labels[top + left]!
      if (
        label === labels[bottom + left] &&
        label === labels[top + right] &&
        label === labels[bottom + right] &&
        weakest >= 0.5
      ) {
        // A label that wins at all four corners also wins throughout the cell.
        while (
          col + 1 < width &&
          labels[top + col + 1] === label &&
          labels[bottom + col + 1] === label &&
          coverage[top + col + 1]! >= 0.5 &&
          coverage[bottom + col + 1]! >= 0.5
        )
          col++
        if (col === width - 1) col++
        const endX = columns[col + 1]!
        for (let y = startY; y < endY; y++) refined.fill(label, y * wide + startX, y * wide + endX)
        continue
      }

      const endX = columns[col + 1]!
      // At 2× the nearest corner has at least 9/16 of the weight.
      if (factor === 2 && weakest >= 8 / 9) {
        const splitX = col * factor
        for (let y = startY; y < endY; y++) {
          const source = y < splitY ? top : bottom
          for (let x = startX; x < endX; x++) {
            refined[y * wide + x] = labels[source + (x < splitX ? left : right)]!
          }
        }
        continue
      }

      pixels[0] = top + left
      pixels[1] = top + right
      pixels[2] = bottom + left
      pixels[3] = bottom + right
      let count = 0
      gather: for (let corner = 0; corner < 8; corner++) {
        const pixel = pixels[corner % 4]!
        const share = coverage[pixel]!
        if (corner >= 4 && share === 1) continue
        const candidate = (corner < 4 ? labels : other)[pixel]!
        for (let j = 0; j < count; j++) {
          if (candidates[j] === candidate) continue gather
        }
        candidates[count] = candidate
        for (let j = 0; j < 4; j++) {
          const pixel = pixels[j]!
          const own = coverage[pixel]!
          values[count * 4 + j] =
            labels[pixel] === candidate ? own : other[pixel] === candidate ? 1 - own : 0
        }
        count++
      }

      for (let y = startY; y < endY; y++) {
        const down = (y + 0.5) / factor - row + 0.5
        const ownRow = down < 0.5 ? top : bottom
        for (let j = 0; j < count; j++) {
          const offset = j * 4
          const a = values[offset]! * (1 - down) + values[offset + 2]! * down
          const b = values[offset + 1]! * (1 - down) + values[offset + 3]! * down
          startScores[j] = a
          scoreChanges[j] = b - a
        }
        for (let x = startX; x < endX; x++) {
          const across = (x + 0.5) / factor - col + 0.5
          const own = labels[ownRow + (across < 0.5 ? left : right)]!
          let best = own
          let highest = -1
          for (let j = 0; j < count; j++) {
            const score = startScores[j]! + scoreChanges[j]! * across
            const candidate = candidates[j]!
            if (score > highest || (score === highest && candidate === own)) {
              best = candidate
              highest = score
            }
          }
          refined[y * wide + x] = best
        }
      }
    }
  }

  // An off-centre edge can win every sample of a thin feature's source pixel.
  const centre = Math.floor(factor / 2)
  for (let y = 0, i = 0; y < height; y++) {
    blocks: for (let x = 0; x < width; x++, i++) {
      const own = labels[i]!
      const start = (y * wide + x) * factor
      for (let sy = 0; sy < factor; sy++) {
        for (let sx = 0; sx < factor; sx++) {
          if (refined[start + sy * wide + sx] === own) continue blocks
        }
      }
      refined[start + centre * wide + centre] = own
    }
  }
  return { width: wide, height: tall, labels: refined, palette, scale: scale * factor }
}
