// SPDX-License-Identifier: Apache-2.0
// The formats a blank document can start in from a link (docs/spec/shell.md, Deep links:
// Start blank in a style): `?format=<id>`, each a Design or Slides document of the size most
// of the catalogue's templates of that kind have (packages/templates/src/categories.ts). The
// style site lists all but `doc` in its own fixed order (apps/styles-site/src/lib/formats.ts).
import type { DesignBlank } from '@gladoffice/platform'
import type { ShellKey } from './i18n/en'

interface BlankFormat {
  /** the editor that opens it */
  kind: 'slides' | 'design'
  blank: DesignBlank
  /** the "Untitled …" name it starts with */
  untitled: ShellKey
}

const design = (width: number, height: number): BlankFormat => ({
  kind: 'design',
  blank: { width, height, kind: 'design' },
  untitled: 'untitled_design',
})

export const BLANK_FORMATS = {
  presentation: {
    kind: 'slides',
    blank: { width: 1920, height: 1080, kind: 'deck' },
    untitled: 'untitled_slides',
  },
  website: {
    kind: 'design',
    blank: { width: 1440, height: 1024, kind: 'site' },
    untitled: 'untitled_web',
  },
  poster: design(1296, 1728),
  'social-post': design(1080, 1080),
  doc: design(816, 1056),
  flyer: design(794, 1123),
  'social-story': design(1080, 1920),
  invitation: design(1000, 1400),
  resume: design(816, 1056),
  infographic: design(800, 2000),
  'business-card': design(525, 300),
  certificate: design(1123, 794),
  'mobile-app': {
    kind: 'design',
    blank: { width: 390, height: 844, kind: 'app' },
    untitled: 'untitled_web',
  },
} satisfies Record<string, BlankFormat>

export type BlankFormatId = keyof typeof BLANK_FORMATS

export const isBlankFormat = (id: string): id is BlankFormatId => Object.hasOwn(BLANK_FORMATS, id)
