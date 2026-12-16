// SPDX-License-Identifier: Apache-2.0
// A group the website export writes as a figure or a quote (semantic-tags.ts); the
// missing-alt notice reads it too, as a figure's caption is its picture's alt.
import type { CanvasElement, TextElement } from '../../types'

export interface FigureParts {
  kind: 'quote' | 'figure'
  main: CanvasElement
  caption: TextElement
}

const isText = (element: CanvasElement): element is TextElement => element.type === 'text'

export function figureParts(children: CanvasElement[]): FigureParts | undefined {
  const quote = children.find((child) => child.role === 'quote')
  const credited = children.find(
    (child): child is TextElement =>
      isText(child) && (child.role === 'attribution' || child.role === 'name'),
  )
  if (quote && credited) return { kind: 'quote', main: quote, caption: credited }
  const pictures = children.filter((child) => child.role === 'picture' && !child.deco)
  const caption = children.find(
    (child): child is TextElement => isText(child) && child.role === 'caption',
  )
  if (pictures.length === 1 && caption) return { kind: 'figure', main: pictures[0]!, caption }
}
