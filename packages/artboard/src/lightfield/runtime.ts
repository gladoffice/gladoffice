// SPDX-License-Identifier: Apache-2.0
/**
 * The light field runtime of an exported page (docs/spec/editors/design-objects.md, Light
 * fields): our own drawing (`draw.ts`), sampler (`sample.ts`) and live loop (`play.ts`),
 * nothing else. `tools/build-lightfield-runtime.mjs` bundles this file into one
 * self-contained script, `runtime.gen.js`, which the HTML export carries only on pages with
 * a light field. It defines `artboardLightFields(still, root)`: every `[data-lightfield][data-field]`
 * node in `root` (else in the document) plays its field while it is in view, from when it came into view; `still`
 * (the export's reduced motion) draws each one's still moment once instead.
 */
import { drawField } from './draw'
import { sanitizeField } from './params'
import { playField, type FieldDrawing } from './play'
import { sampleField } from './sample'

/** the exported page's fonts are its own @font-face rules: ready once the browser loads them */
const pageFont = async (family: string, weight: number, text: string) => {
  await document.fonts?.load(`${weight} 16px ${JSON.stringify(family)}`, text).catch(() => [])
}

const drawing: FieldDrawing = { draw: drawField, sample: (field) => sampleField(field, pageFont) }

/** Starts the light fields in `root`; `still`: each draws its still moment once. */
function startLightFields(root: ParentNode, still: boolean): void {
  const io =
    !still && typeof IntersectionObserver === 'function'
      ? new IntersectionObserver((entries) => {
          for (const e of entries) toggles.get(e.target)?.(e.isIntersecting)
        })
      : null
  const toggles = new Map<Element, (on: boolean) => void>()
  for (const node of Array.from(
    root.querySelectorAll<HTMLElement>('[data-lightfield][data-field]'),
  )) {
    let field
    try {
      // read again as a file's field is: clamped, capped, colours checked
      field = sanitizeField(JSON.parse(node.getAttribute('data-field') ?? ''))
    } catch {
      field = null
    }
    if (!field) continue
    const canvas = document.createElement('canvas')
    canvas.setAttribute('aria-hidden', 'true')
    canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block'
    node.style.position = 'relative'
    node.appendChild(canvas)
    const picture = node.firstElementChild instanceof HTMLElement ? node.firstElementChild : null
    let stop: (() => void) | null = null
    const toggle = (on: boolean) => {
      if (on) stop ??= playField(canvas, field, drawing, { still, picture })
      else {
        stop?.()
        stop = null
      }
    }
    if (io) {
      toggles.set(node, toggle)
      io.observe(node)
    } else toggle(true)
  }
}

;(
  globalThis as { artboardLightFields?: (still: boolean, root?: ParentNode | null) => void }
).artboardLightFields = (still, root) => startLightFields(root ?? document, still)
