// SPDX-License-Identifier: Apache-2.0
/** The second project's generated language list is a Wrangler configuration variable. */

/** @param {string} pathname @param {string[]} languagesB @returns {'A' | 'B'} */
export function projectForPath(pathname, languagesB) {
  const language = /^\/styles\/([^/]+)(?:\/|$)/.exec(pathname)?.[1]
  return language !== 'en' && languagesB.includes(language) ? 'B' : 'A'
}

/**
 * @param {string} address
 * @param {{ ORIGIN_A: string, ORIGIN_B: string, LANGUAGES_B: string[] }} env
 */
export function upstreamUrl(address, env) {
  const url = new URL(address)
  const origin = new URL(projectForPath(url.pathname, env.LANGUAGES_B) === 'B' ? env.ORIGIN_B : env.ORIGIN_A)
  url.protocol = origin.protocol
  url.host = origin.host
  return url.href
}

export default {
  /**
   * @param {Request} request
   * @param {{ ORIGIN_A: string, ORIGIN_B: string, LANGUAGES_B: string[] }} env
   */
  fetch(request, env) {
    if (request.method !== 'GET' && request.method !== 'HEAD')
      return new Response('Use GET or HEAD to read the style site.', {
        status: 405,
        headers: { Allow: 'GET, HEAD' },
      })
    const upstream = new Request(upstreamUrl(request.url, env), request)
    return fetch(new Request(upstream, { redirect: 'manual' }))
  },
}
