// SPDX-License-Identifier: Apache-2.0
// One hosted family's faces, from the font site (docs/spec/styles-site.md, Each style page).
import type { APIRoute } from 'astro'
import { FONT_FAMILIES, fontFaceCss, fontSlug } from '../../lib/data'

export const getStaticPaths = () =>
  FONT_FAMILIES.map((family) => ({ params: { slug: fontSlug(family)! }, props: { family } }))

export const GET: APIRoute = ({ props }) =>
  new Response(`${fontFaceCss((props as { family: string }).family)}\n`, {
    headers: { 'Content-Type': 'text/css' },
  })
