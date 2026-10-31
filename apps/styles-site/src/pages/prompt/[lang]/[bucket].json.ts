// SPDX-License-Identifier: Apache-2.0
// A bucket of the styles' prompt data in one prompt language, which a style page's prompt
// composes from for another language or kind (docs/spec/styles-site.md, Style page, Prompt).
import type { APIRoute } from 'astro'
import { promptBuckets } from '../../../lib/data'

export const getStaticPaths = () =>
  Object.keys(promptBuckets()).map((key) => {
    const [lang, bucket] = key.split('/')
    return { params: { lang, bucket } }
  })

export const GET: APIRoute = ({ params }) =>
  new Response(JSON.stringify(promptBuckets()[`${params.lang}/${params.bucket}`]))
