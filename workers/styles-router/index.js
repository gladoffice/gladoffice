// SPDX-License-Identifier: Apache-2.0
export default {
  /**
   * @param {Request} request
   * @param {{ ORIGIN_B: string }} env
   */
  fetch(request, env) {
    if (request.method !== 'GET' && request.method !== 'HEAD')
      return new Response('Use GET or HEAD to read the style site.', {
        status: 405,
        headers: { Allow: 'GET, HEAD' },
      })
    const url = new URL(request.url)
    const origin = new URL(env.ORIGIN_B)
    url.protocol = origin.protocol
    url.host = origin.host
    return fetch(new Request(url, {
      method: request.method,
      headers: request.headers,
      redirect: 'manual',
    }))
  },
}
