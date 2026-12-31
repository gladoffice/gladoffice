// SPDX-License-Identifier: Apache-2.0
import type { Locator } from '@playwright/test'

/** The mean brightness (0 to 255) of each of 32 x 32 fields of a canvas: what is seen of it. */
export const fields = (canvas: Locator): Promise<string> =>
  canvas.evaluate((node) => {
    const { width, height } = node as HTMLCanvasElement
    const { data } = (node as HTMLCanvasElement).getContext('2d')!.getImageData(0, 0, width, height)
    const sums = Array.from({ length: 1024 }, () => [0, 0] as [number, number])
    for (let i = 0; i < data.length; i += 4) {
      const [x, y] = [(i / 4) % width, Math.floor(i / 4 / width)]
      const field = sums[Math.floor((y * 32) / height) * 32 + Math.floor((x * 32) / width)]!
      field[0] += (data[i]! + data[i + 1]! + data[i + 2]!) / 3
      field[1]++
    }
    return sums.map(([sum, count]) => Math.round(sum / count)).join(' ')
  })

/** The same words (a count that must be exact is part of one), and no number further than `by` from the other's. */
export const near = (by: number) => (a: string, b: string) => {
  const [first, second] = [a.split(' '), b.split(' ')]
  return (
    first.length === second.length &&
    first.every((word, i) => word === second[i] || Math.abs(Number(word) - Number(second[i])) <= by)
  )
}
