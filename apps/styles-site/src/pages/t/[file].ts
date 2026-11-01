// SPDX-License-Identifier: Apache-2.0
// Today's style's files (docs/spec/styles-site.md, Today's style, Delivery): each language's
// today script and the calendar's movable dates, named by their content.
import type { APIRoute } from 'astro'
import { todayFiles } from '../../lib/data'

export const getStaticPaths = () => [...todayFiles().keys()].map((file) => ({ params: { file } }))

export const GET: APIRoute = ({ params }) =>
  new Response(todayFiles().get(params.file!)!, {
    headers: {
      'Content-Type': params.file!.endsWith('.js') ? 'text/javascript' : 'application/json',
    },
  })
