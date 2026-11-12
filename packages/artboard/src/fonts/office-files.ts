// SPDX-License-Identifier: Apache-2.0
// The metric-compatible faces' files (office.ts), loaded only when a document uses one:
// the screen draws the WOFF2 files, a PDF export embeds the TrueType ones (docs/spec/fonts.md,
// Bundled metric-compatible faces). Both have the same glyphs and advances.
import carlito from '@gladoffice/ui/fonts/Carlito-Regular.ttf?url'
import carlitoBold from '@gladoffice/ui/fonts/Carlito-Bold.ttf?url'
import carlitoItalic from '@gladoffice/ui/fonts/Carlito-Italic.ttf?url'
import carlitoBoldItalic from '@gladoffice/ui/fonts/Carlito-BoldItalic.ttf?url'
// the same files the Docs and Sheets PDF output use (one copy in the build)
import caladea from '@gladoffice/ui/fonts/Caladea-Regular.ttf?url'
import caladeaBold from '@gladoffice/ui/fonts/Caladea-Bold.ttf?url'
import caladeaItalic from '@gladoffice/ui/fonts/Caladea-Italic.ttf?url'
import caladeaBoldItalic from '@gladoffice/ui/fonts/Caladea-BoldItalic.ttf?url'
import sans from '@gladoffice/ui/fonts/LiberationSans-Regular.ttf?url'
import sansBold from '@gladoffice/ui/fonts/LiberationSans-Bold.ttf?url'
import sansItalic from '@gladoffice/ui/fonts/LiberationSans-Italic.ttf?url'
import sansBoldItalic from '@gladoffice/ui/fonts/LiberationSans-BoldItalic.ttf?url'
import serif from '@gladoffice/ui/fonts/LiberationSerif-Regular.ttf?url'
import serifBold from '@gladoffice/ui/fonts/LiberationSerif-Bold.ttf?url'
import serifItalic from '@gladoffice/ui/fonts/LiberationSerif-Italic.ttf?url'
import serifBoldItalic from '@gladoffice/ui/fonts/LiberationSerif-BoldItalic.ttf?url'
import mono from '@gladoffice/ui/fonts/LiberationMono-Regular.ttf?url'
import monoBold from '@gladoffice/ui/fonts/LiberationMono-Bold.ttf?url'
import monoItalic from '@gladoffice/ui/fonts/LiberationMono-Italic.ttf?url'
import monoBoldItalic from '@gladoffice/ui/fonts/LiberationMono-BoldItalic.ttf?url'
import carlitoWeb from '@gladoffice/ui/fonts/Carlito-Regular.woff2?url'
import carlitoBoldWeb from '@gladoffice/ui/fonts/Carlito-Bold.woff2?url'
import carlitoItalicWeb from '@gladoffice/ui/fonts/Carlito-Italic.woff2?url'
import carlitoBoldItalicWeb from '@gladoffice/ui/fonts/Carlito-BoldItalic.woff2?url'
import caladeaWeb from '@gladoffice/ui/fonts/Caladea-Regular.woff2?url'
import caladeaBoldWeb from '@gladoffice/ui/fonts/Caladea-Bold.woff2?url'
import caladeaItalicWeb from '@gladoffice/ui/fonts/Caladea-Italic.woff2?url'
import caladeaBoldItalicWeb from '@gladoffice/ui/fonts/Caladea-BoldItalic.woff2?url'
import sansWeb from '@gladoffice/ui/fonts/LiberationSans-Regular.woff2?url'
import sansBoldWeb from '@gladoffice/ui/fonts/LiberationSans-Bold.woff2?url'
import sansItalicWeb from '@gladoffice/ui/fonts/LiberationSans-Italic.woff2?url'
import sansBoldItalicWeb from '@gladoffice/ui/fonts/LiberationSans-BoldItalic.woff2?url'
import serifWeb from '@gladoffice/ui/fonts/LiberationSerif-Regular.woff2?url'
import serifBoldWeb from '@gladoffice/ui/fonts/LiberationSerif-Bold.woff2?url'
import serifItalicWeb from '@gladoffice/ui/fonts/LiberationSerif-Italic.woff2?url'
import serifBoldItalicWeb from '@gladoffice/ui/fonts/LiberationSerif-BoldItalic.woff2?url'
import monoWeb from '@gladoffice/ui/fonts/LiberationMono-Regular.woff2?url'
import monoBoldWeb from '@gladoffice/ui/fonts/LiberationMono-Bold.woff2?url'
import monoItalicWeb from '@gladoffice/ui/fonts/LiberationMono-Italic.woff2?url'
import monoBoldItalicWeb from '@gladoffice/ui/fonts/LiberationMono-BoldItalic.woff2?url'

/** a face: its weight, style, TrueType file (PDF) and WOFF2 file (screen) */
type Face = [weight: number, style: 'normal' | 'italic', url: string, web: string]
type Files = [regular: string, bold: string, italic: string, boldItalic: string]
const four = (ttf: Files, woff2: Files): Face[] =>
  (
    [
      [400, 'normal'],
      [700, 'normal'],
      [400, 'italic'],
      [700, 'italic'],
    ] as const
  ).map(([weight, style], i) => [weight, style, ttf[i]!, woff2[i]!])

export const OFFICE_FACES = {
  carlito: four(
    [carlito, carlitoBold, carlitoItalic, carlitoBoldItalic],
    [carlitoWeb, carlitoBoldWeb, carlitoItalicWeb, carlitoBoldItalicWeb],
  ),
  caladea: four(
    [caladea, caladeaBold, caladeaItalic, caladeaBoldItalic],
    [caladeaWeb, caladeaBoldWeb, caladeaItalicWeb, caladeaBoldItalicWeb],
  ),
  sans: four(
    [sans, sansBold, sansItalic, sansBoldItalic],
    [sansWeb, sansBoldWeb, sansItalicWeb, sansBoldItalicWeb],
  ),
  serif: four(
    [serif, serifBold, serifItalic, serifBoldItalic],
    [serifWeb, serifBoldWeb, serifItalicWeb, serifBoldItalicWeb],
  ),
  mono: four(
    [mono, monoBold, monoItalic, monoBoldItalic],
    [monoWeb, monoBoldWeb, monoItalicWeb, monoBoldItalicWeb],
  ),
}
