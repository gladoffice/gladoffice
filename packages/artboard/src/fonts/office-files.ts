// SPDX-License-Identifier: Apache-2.0
// The metric-compatible faces' files (office.ts), loaded only when a document uses one.
import carlito from '@gladoffice/ui/fonts/Carlito-Regular.ttf?url'
import carlitoBold from '@gladoffice/ui/fonts/Carlito-Bold.ttf?url'
import carlitoItalic from '@gladoffice/ui/fonts/Carlito-Italic.ttf?url'
import carlitoBoldItalic from '@gladoffice/ui/fonts/Carlito-BoldItalic.ttf?url'
// the same files the Docs and Sheets PDF output use (one copy in the build)
import caladea from '@gladoffice/docs/src/renderer/fonts/Caladea-Regular.ttf?url'
import caladeaBold from '@gladoffice/docs/src/renderer/fonts/Caladea-Bold.ttf?url'
import caladeaItalic from '@gladoffice/docs/src/renderer/fonts/Caladea-Italic.ttf?url'
import caladeaBoldItalic from '@gladoffice/docs/src/renderer/fonts/Caladea-BoldItalic.ttf?url'
import sans from '@gladoffice/docs/src/renderer/fonts/LiberationSans-Regular.ttf?url'
import sansBold from '@gladoffice/docs/src/renderer/fonts/LiberationSans-Bold.ttf?url'
import sansItalic from '@gladoffice/docs/src/renderer/fonts/LiberationSans-Italic.ttf?url'
import sansBoldItalic from '@gladoffice/docs/src/renderer/fonts/LiberationSans-BoldItalic.ttf?url'
import serif from '@gladoffice/docs/src/renderer/fonts/LiberationSerif-Regular.ttf?url'
import serifBold from '@gladoffice/docs/src/renderer/fonts/LiberationSerif-Bold.ttf?url'
import serifItalic from '@gladoffice/docs/src/renderer/fonts/LiberationSerif-Italic.ttf?url'
import serifBoldItalic from '@gladoffice/docs/src/renderer/fonts/LiberationSerif-BoldItalic.ttf?url'
import mono from '@gladoffice/docs/src/renderer/fonts/LiberationMono-Regular.ttf?url'
import monoBold from '@gladoffice/docs/src/renderer/fonts/LiberationMono-Bold.ttf?url'
import monoItalic from '@gladoffice/docs/src/renderer/fonts/LiberationMono-Italic.ttf?url'
import monoBoldItalic from '@gladoffice/docs/src/renderer/fonts/LiberationMono-BoldItalic.ttf?url'

type Face = [weight: number, style: 'normal' | 'italic', url: string]
const four = (regular: string, bold: string, italic: string, boldItalic: string): Face[] => [
  [400, 'normal', regular],
  [700, 'normal', bold],
  [400, 'italic', italic],
  [700, 'italic', boldItalic],
]

export const OFFICE_FACES = {
  carlito: four(carlito, carlitoBold, carlitoItalic, carlitoBoldItalic),
  caladea: four(caladea, caladeaBold, caladeaItalic, caladeaBoldItalic),
  sans: four(sans, sansBold, sansItalic, sansBoldItalic),
  serif: four(serif, serifBold, serifItalic, serifBoldItalic),
  mono: four(mono, monoBold, monoItalic, monoBoldItalic),
}
