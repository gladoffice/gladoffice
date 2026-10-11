// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice. The Recommended Charts mini previews (RecommendedChartsDialog.tsx) as
// SVG markup for the Svelte dialog.
import type {
  ChartRecommendations,
  RecommendedKind,
} from '@gladoffice/xlsx-gateway/domain/chart-recommend'

// Series colours are the chart's own palette (document content), not chrome.
const PALETTE = ['#4472c4', '#ed7d31', '#a5a5a5', '#ffc000', '#5b9bd5', '#70ad47']
const W = 180
const H = 104
const PAD = 8
const PLOT_W = W - PAD * 2
const PLOT_H = H - PAD * 2

type Parsed = ChartRecommendations['parsed']
interface PreviewSeries {
  color: string
  points: number[]
}

const color = (index: number): string => PALETTE[index % PALETTE.length]!

/** Values normalised to 0..1 on a shared scale, capped for legibility. */
function previewSeries(parsed: Parsed, maxPoints: number): PreviewSeries[] {
  const sliced = parsed.series.slice(0, 3).map((entry) => entry.values.slice(0, maxPoints))
  const flat = sliced.flat()
  const top = Math.max(...flat, 0)
  const bottom = Math.min(...flat, 0)
  const span = top - bottom || 1
  return sliced.map((values, index) => ({
    color: color(index),
    points: values.map((value) => (value - bottom) / span),
  }))
}

function linePath(points: number[]): string {
  const step = points.length > 1 ? PLOT_W / (points.length - 1) : 0
  return points
    .map(
      (value, index) =>
        `${index === 0 ? 'M' : 'L'}${(PAD + index * step).toFixed(1)},${(H - PAD - value * PLOT_H).toFixed(1)}`,
    )
    .join(' ')
}

function pieSlices(values: number[]): string {
  const total = values.reduce((sum, value) => sum + Math.max(value, 0), 0) || 1
  const cx = W / 2
  const cy = H / 2
  const r = H / 2 - PAD
  let angle = -Math.PI / 2
  return values
    .slice(0, 8)
    .map((value, index) => {
      const sweep = (Math.max(value, 0) / total) * Math.PI * 2
      const from = angle
      angle += sweep
      const x1 = (cx + r * Math.cos(from)).toFixed(1)
      const y1 = (cy + r * Math.sin(from)).toFixed(1)
      const x2 = (cx + r * Math.cos(angle)).toFixed(1)
      const y2 = (cy + r * Math.sin(angle)).toFixed(1)
      const d = `M${cx},${cy} L${x1},${y1} A${r},${r} 0 ${sweep > Math.PI ? 1 : 0} 1 ${x2},${y2} Z`
      return `<path d="${d}" fill="${color(index)}"/>`
    })
    .join('')
}

const rect = (x: number, y: number, width: number, height: number, fill: string): string =>
  `<rect x="${x}" y="${y}" width="${width}" height="${height}" fill="${fill}"/>`

function content(kind: RecommendedKind, parsed: Parsed): string {
  switch (kind) {
    case 'pie':
    case 'doughnut':
      return (
        pieSlices(parsed.series[0]?.values ?? []) +
        (kind === 'doughnut'
          ? `<circle cx="${W / 2}" cy="${H / 2}" r="${(H / 2 - PAD) * 0.55}" fill="var(--surface)"/>`
          : '')
      )
    case 'bar': {
      const series = previewSeries(parsed, 6)
      const band = PLOT_H / Math.max(series[0]?.points.length ?? 0, 1)
      const barHeight = Math.min(10, (band * 0.7) / series.length)
      return series
        .map((entry, s) =>
          entry.points
            .map((value, i) =>
              rect(
                PAD,
                PAD + i * band + s * barHeight + band * 0.15,
                Math.max(2, value * PLOT_W),
                barHeight,
                entry.color,
              ),
            )
            .join(''),
        )
        .join('')
    }
    case 'line':
    case 'area':
      return previewSeries(parsed, 12)
        .map(
          (entry) =>
            `<g>${
              kind === 'area'
                ? `<path d="${linePath(entry.points)} L${W - PAD},${H - PAD} L${PAD},${H - PAD} Z" fill="${entry.color}" opacity="0.35"/>`
                : ''
            }<path d="${linePath(entry.points)}" fill="none" stroke="${entry.color}" stroke-width="2"/></g>`,
        )
        .join('')
    case 'scatter': {
      const [xs, ys] = previewSeries(parsed, 24)
      const points = (ys ?? xs)?.points ?? []
      const xPoints = ys ? (xs?.points ?? []) : []
      return points
        .map((value, index) => {
          const cx = PAD + (xPoints[index] ?? index / Math.max(points.length - 1, 1)) * PLOT_W
          return `<circle cx="${cx}" cy="${H - PAD - value * PLOT_H}" r="2.5" fill="${color(0)}"/>`
        })
        .join('')
    }
    case 'radar': {
      const series = previewSeries(parsed, 8)
      const count = series[0]?.points.length ?? 3
      const radius = H / 2 - PAD
      const vertex = (value: number, index: number): string => {
        const angle = -Math.PI / 2 + (index / count) * Math.PI * 2
        return `${(W / 2 + radius * value * Math.cos(angle)).toFixed(1)},${(H / 2 + radius * value * Math.sin(angle)).toFixed(1)}`
      }
      const frame = Array.from({ length: count }, (_, index) => vertex(1, index)).join(' ')
      return (
        `<polygon points="${frame}" fill="none" stroke="var(--border)"/>` +
        series
          .map(
            (entry) =>
              `<polygon points="${entry.points.map(vertex).join(' ')}" fill="${entry.color}" opacity="0.4" stroke="${entry.color}"/>`,
          )
          .join('')
      )
    }
    case 'combo': {
      const series = previewSeries(parsed, 8)
      const bars = series[0]
      const line = series[1] ?? series[0]
      const band = PLOT_W / Math.max(bars?.points.length ?? 0, 1)
      return (
        (bars?.points ?? [])
          .map((value, i) =>
            rect(
              PAD + i * band + band * 0.2,
              H - PAD - value * PLOT_H,
              band * 0.6,
              Math.max(2, value * PLOT_H),
              color(0),
            ),
          )
          .join('') +
        (line
          ? `<path d="${linePath(line.points)}" fill="none" stroke="${color(1)}" stroke-width="2"/>`
          : '')
      )
    }
    default: {
      const series = previewSeries(parsed, 8)
      const band = PLOT_W / Math.max(series[0]?.points.length ?? 0, 1)
      const barWidth = Math.min(14, (band * 0.7) / series.length)
      return series
        .map((entry, s) =>
          entry.points
            .map((value, i) =>
              rect(
                PAD + i * band + s * barWidth + band * 0.15,
                H - PAD - value * PLOT_H,
                barWidth,
                Math.max(2, value * PLOT_H),
                entry.color,
              ),
            )
            .join(''),
        )
        .join('')
    }
  }
}

/** A mini preview of the chart kind, sketched from the actual selection. */
export function chartPreviewSvg(kind: RecommendedKind, parsed: Parsed): string {
  return (
    `<svg viewBox="0 0 ${W} ${H}" aria-hidden="true">` +
    `<line x1="${PAD}" y1="${H - PAD}" x2="${W - PAD}" y2="${H - PAD}" stroke="var(--border)"/>` +
    content(kind, parsed) +
    '</svg>'
  )
}
