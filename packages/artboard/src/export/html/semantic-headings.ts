// SPDX-License-Identifier: Apache-2.0
import type { CanvasElement, GroupElement, Page, TextElement } from '../../types'
import type { SectionKind } from '../../roles'

type HeadingLevel = 1 | 2 | 3 | 4 | 5 | 6
type Band = { frame: GroupElement; kind?: SectionKind }

export function* elementsIn(elements: CanvasElement[]): Generator<CanvasElement> {
  for (const element of elements) {
    yield element
    if (element.type === 'group') yield* elementsIn(element.children)
  }
}

const headingsIn = (elements: CanvasElement[]) =>
  [...elementsIn(elements)].filter(
    (element): element is TextElement =>
      element.type === 'text' &&
      !element.deco &&
      (element.role === 'title' || element.role === 'heading'),
  )

/** Resolve bands for export without changing the user's document or its layer order. */
export function pageBands(page: Page, viewport = page.height ?? 900): Band[] {
  const authored = [...elementsIn(page.elements)].flatMap((element) =>
    element.type === 'group' && element.section ? [{ frame: element, kind: element.section }] : [],
  )
  if (authored.length) return authored

  const frame = (element: CanvasElement): element is GroupElement =>
    element.type === 'group' && !element.deco
  let frames = page.elements.filter(frame)
  const outer = frames[0]
  if (frames.length === 1 && outer && outer.height > 1.5 * viewport && !page.flyThrough) {
    const nested = outer.children.filter(frame)
    if (nested.filter((child) => headingsIn(child.children).length).length >= 2) frames = nested
  }

  const byY = [...frames].sort((a, b) => a.y - b.y)
  return frames.map((frame) => {
    const children = [...elementsIn(frame.children)]
    const top = [...elementsIn(frame.children.filter((child) => child.y <= 220))]
    const hasTitle = children.some((child) => child.role === 'title')
    if (
      frame === byY[0] &&
      ((top.some((child) => child.role === 'brand') &&
        top.filter((child) => child.role === 'nav').length >= 2) ||
        (!hasTitle &&
          frame.y <= 32 &&
          frame.height <= 220 &&
          top.filter((child) => child.link && child.type === 'text').length >= 2))
    )
      return { frame, kind: 'nav' }
    if (
      frame === byY.at(-1) &&
      !hasTitle &&
      children.some(
        (child) =>
          child.role === 'footer' ||
          child.role === 'legal' ||
          child.role === 'contact' ||
          child.role === 'nav' ||
          (child.type === 'text' && /©|\bcopyright\b/iu.test(child.text)),
      )
    )
      return { frame, kind: 'footer' }
    return { frame }
  })
}

const largest = (headings: TextElement[]) =>
  headings.reduce<TextElement | undefined>(
    (best, element) => (!best || element.fontSize > best.fontSize ? element : best),
    undefined,
  )

/** Heading levels are shared by the exporter and the website validator. */
export function headingLevels(page: Page, bands = pageBands(page)): Map<string, HeadingLevel> {
  const levels = new Map<string, HeadingLevel>()
  const bandKinds = new Map(bands.map(({ frame, kind }) => [frame.id, kind]))
  function* content(elements: CanvasElement[], includeNav = false): Generator<TextElement> {
    for (const element of elements) {
      if (element.hidden || element.deco) continue
      const kind = bandKinds.get(element.id)
      if (kind === 'footer' || (kind === 'nav' && !includeNav)) continue
      if (element.type === 'text') yield element
      if (element.type === 'group') yield* content(element.children, includeNav)
    }
  }
  const first = [...bands]
    .sort((a, b) => a.frame.y - b.frame.y)
    .find(({ kind }) => kind !== 'nav' && kind !== 'footer')?.frame
  const firstContent = [...content(first?.children ?? page.elements)]
  const fallback = ![...elementsIn(page.elements)].some((element) => element.section)
  const h1 =
    [...content(page.elements, true)].find((element) => element.role === 'title') ??
    largest(firstContent.filter((element) => element.role === 'heading')) ??
    (fallback ? largest(firstContent.filter((element) => !element.role)) : undefined)

  function visit(
    elements: CanvasElement[],
    context: { first?: TextElement; level: HeadingLevel; parent?: HeadingLevel },
    inNav = false,
  ): void {
    for (const element of elements) {
      if (element.hidden || element.deco || bandKinds.get(element.id) === 'footer') continue
      if (element.type === 'group') {
        if (bandKinds.has(element.id))
          visit(element.children, { level: 1 }, bandKinds.get(element.id) === 'nav')
        else if (element.role === 'item')
          visit(element.children, { level: context.level, parent: context.level }, inNav)
        else visit(element.children, context, inNav)
      } else if (
        element.type === 'text' &&
        (element.id === h1?.id ||
          element.role === 'title' ||
          (!inNav && element.role === 'heading'))
      ) {
        const level =
          element.id === h1?.id
            ? 1
            : element.role === 'title'
              ? 2
              : context.parent !== undefined
                ? (Math.min(6, context.parent + 1) as HeadingLevel)
                : context.first && element.fontSize < context.first.fontSize
                  ? 3
                  : 2
        levels.set(element.id, level)
        if (level > 1) context.first ??= element
        context.level = level
      }
    }
  }
  visit(page.elements, { level: 1 })
  return levels
}
