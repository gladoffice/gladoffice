// SPDX-License-Identifier: Apache-2.0
import type { ParsedDocFull } from '@gladoffice/docx-engine'
import { withLetterWidths } from '@gladoffice/fonts/letter-widths'
import { noteEmbeddedFontsChanged } from '@gladoffice/docs-core/line-metrics'
import { onFontsLoaded } from '@gladoffice/platform/font-loads'
import carlito from '@gladoffice/ui/fonts/Carlito-Regular.ttf?url'

/** The size of Carlito beside Aptos, as the `Aptos GO` rule of fonts.css has it. */
export const APTOS_SCALE = 1.065

/**
 * The line box of every `Aptos GO` face is that of its cut for the space (fonts.css: the
 * browser takes the box from the face of U+0020), also beside bold and italic text.
 */
export const APTOS_BOX = 0.898

/** Aptos' advances in em, fitted from the text of 194 of Word's PDFs (docs-word-fidelity.md, 19) */
export const APTOS_WIDTHS: Readonly<Record<string, number>> = {
  ' ': 0.203,
  '"': 0.352,
  "'": 0.209,
  '(': 0.294,
  ')': 0.298,
  ',': 0.268,
  '-': 0.321,
  '.': 0.284,
  '/': 0.302,
  '0': 0.5355,
  '1': 0.5355,
  '2': 0.5355,
  '3': 0.5355,
  '4': 0.5355,
  '5': 0.5355,
  '6': 0.5355,
  '7': 0.5355,
  '8': 0.5355,
  '9': 0.5355,
  ':': 0.294,
  ';': 0.284,
  '=': 0.54,
  '>': 0.503,
  A: 0.578,
  B: 0.605,
  C: 0.686,
  D: 0.685,
  E: 0.551,
  F: 0.524,
  G: 0.693,
  H: 0.714,
  I: 0.261,
  J: 0.307,
  K: 0.574,
  L: 0.501,
  M: 0.793,
  N: 0.711,
  O: 0.724,
  P: 0.572,
  Q: 0.728,
  R: 0.611,
  S: 0.559,
  T: 0.469,
  U: 0.682,
  V: 0.558,
  W: 0.888,
  X: 0.547,
  Y: 0.533,
  Z: 0.507,
  _: 0.461,
  a: 0.527,
  b: 0.558,
  c: 0.524,
  d: 0.561,
  e: 0.523,
  f: 0.302,
  g: 0.478,
  h: 0.556,
  i: 0.237,
  j: 0.226,
  k: 0.482,
  l: 0.261,
  m: 0.853,
  n: 0.552,
  o: 0.548,
  p: 0.564,
  q: 0.557,
  r: 0.33,
  s: 0.482,
  t: 0.322,
  u: 0.558,
  v: 0.454,
  w: 0.725,
  x: 0.439,
  y: 0.443,
  z: 0.437,
}

/** how long an open waits for the widths; after that the text settles when they come */
const WAIT_MS = 1500

let loading: Promise<void> | undefined

async function load(): Promise<void> {
  const res = await fetch(carlito)
  if (!res.ok) throw new Error(`Carlito: ${res.status}`)
  const bytes = withLetterWidths(
    new Uint8Array(await res.arrayBuffer()),
    APTOS_SCALE,
    APTOS_WIDTHS,
    APTOS_BOX,
  )
  if (!bytes) return
  // a face added by script wins over the fonts.css one of the same family and style
  const face = new FontFace('Aptos GO', bytes.buffer as ArrayBuffer, {
    weight: '400',
    style: 'normal',
  })
  await face.load()
  document.fonts.add(face)
  noteEmbeddedFontsChanged(['Aptos GO'])
  document.fonts.dispatchEvent(new Event('loadingdone'))
}

/** Gives the stand-in of Aptos the widths of Aptos, once a page; without them it stays as it is. */
export function adoptAptosWidths(): Promise<void> {
  loading ??= load().catch(() => {
    loading = undefined
  })
  return Promise.race([loading, new Promise<void>((done) => setTimeout(done, WAIT_MS))])
}

/** Whether a document's text is set in Aptos: its default, or a font Word lists for it. */
export const usesAptos = (doc: Pick<ParsedDocFull, 'docDefaults' | 'fontTable'>): boolean =>
  [doc.docDefaults?.asciiFont, ...(doc.fontTable ?? []).map(({ name }) => name)].includes('Aptos')

let watching = false
/** For text that turns to Aptos later: the first line in it loads its fonts.css stand-in. */
export function watchAptos(): void {
  if (watching) return
  watching = true
  onFontsLoaded(() => {
    for (const { family, status } of document.fonts) {
      if (status === 'loaded' && family.replace(/["']/g, '') === 'Aptos GO') {
        void adoptAptosWidths()
        return
      }
    }
  })
}
