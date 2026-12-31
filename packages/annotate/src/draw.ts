// SPDX-License-Identifier: Apache-2.0
/**
 * The annotated picture (docs/spec/ai.md, Annotate for AI): the page as its editor
 * draws it, once clean and once with the marks and numbered pins drawn over it.
 */
import type { AgentImage } from '@gladoffice/platform'
import { MARK_COLORS, PIN_TEXT, type AnnotationSet } from './payload'

/** The part of a 2D context the marks need (a canvas's, or a test's). */
export type MarkContext = Pick<
  CanvasRenderingContext2D,
  | 'save'
  | 'restore'
  | 'beginPath'
  | 'moveTo'
  | 'lineTo'
  | 'rect'
  | 'ellipse'
  | 'arc'
  | 'stroke'
  | 'fill'
  | 'fillText'
  | 'strokeStyle'
  | 'fillStyle'
  | 'lineWidth'
  | 'lineCap'
  | 'lineJoin'
  | 'globalAlpha'
  | 'font'
  | 'textAlign'
  | 'textBaseline'
>

/** Draw `set` on a context whose units are the page’s times `scale`. */
export function drawMarks(
  ctx: MarkContext,
  set: Pick<AnnotationSet, 'marks' | 'pins'>,
  scale: number,
  longSide: number,
): void {
  const line = Math.max(3, longSide / 360)
  const radius = Math.max(11, longSide / 80)
  ctx.save()
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  for (const mark of set.marks) {
    const color = MARK_COLORS[mark.color]
    ctx.strokeStyle = color
    ctx.fillStyle = color
    ctx.lineWidth = line
    ctx.beginPath()
    if (mark.kind === 'pen' && mark.points?.length) {
      const [first, ...rest] = mark.points
      ctx.moveTo(first!.x * scale, first!.y * scale)
      for (const p of rest) ctx.lineTo(p.x * scale, p.y * scale)
      if (!rest.length) ctx.lineTo(first!.x * scale + 0.1, first!.y * scale)
    } else {
      const { x, y, width, height } = mark.box
      if (mark.kind === 'ellipse')
        ctx.ellipse(
          (x + width / 2) * scale,
          (y + height / 2) * scale,
          (width / 2) * scale,
          (height / 2) * scale,
          0,
          0,
          Math.PI * 2,
        )
      else ctx.rect(x * scale, y * scale, width * scale, height * scale)
      ctx.globalAlpha = 0.14
      ctx.fill()
      ctx.globalAlpha = 1
    }
    ctx.stroke()
  }
  ctx.font = `700 ${Math.round(radius * 1.1)}px sans-serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  set.pins.forEach((pin, i) => {
    const x = pin.x * scale
    const y = pin.y * scale
    ctx.beginPath()
    ctx.arc(x, y, radius, 0, Math.PI * 2)
    ctx.fillStyle = MARK_COLORS[pin.color]
    ctx.fill()
    ctx.lineWidth = Math.max(2, radius / 6)
    ctx.strokeStyle = PIN_TEXT
    ctx.stroke()
    ctx.fillStyle = PIN_TEXT
    ctx.fillText(String(i + 1), x, y + 0.5)
  })
  ctx.restore()
}

/** The drawn page of `set` clean and with its marks, as model pictures; `width` is the page's. */
export async function markedPictures(
  canvas: HTMLCanvasElement,
  set: Pick<AnnotationSet, 'marks' | 'pins'>,
  width: number,
): Promise<{ annotated: AgentImage; clean: AgentImage }> {
  const { canvasImage } = await import('@gladoffice/platform/agent-render')
  const clean = await canvasImage(canvas)
  const marked = document.createElement('canvas')
  marked.width = canvas.width
  marked.height = canvas.height
  const ctx = marked.getContext('2d')
  if (!ctx) throw new Error('No canvas here.')
  ctx.drawImage(canvas, 0, 0)
  drawMarks(ctx, set, canvas.width / width, Math.max(canvas.width, canvas.height))
  return { annotated: await canvasImage(marked), clean }
}
