// SPDX-License-Identifier: Apache-2.0
// Start blank in this style (docs/spec/styles-site.md, Style page): the formats GladOffice
// makes a blank document in (the app's `?format=`, apps/web/src/blank-formats.ts), in one fixed
// order for every style (owner decision, 2026-11-02).
import type { BlankFormatId } from '@gladoffice/web/src/blank-formats'

/** the formats a style page offers, in their order */
export const FORMATS = [
  'presentation',
  'website',
  'mobile-app',
  'flyer',
  'resume',
  'invitation',
  'infographic',
  'poster',
  'business-card',
  'certificate',
  'social-post',
  'social-story',
] as const satisfies readonly BlankFormatId[]
export type SiteFormatId = (typeof FORMATS)[number]

/** the app's address of a blank in a style, in the page's language (shell.md, Deep links) */
export const startBlankLink = (format: SiteFormatId, style: string, lang: string) =>
  `/new?format=${format}&style=${encodeURIComponent(style)}&lang=${lang}`
