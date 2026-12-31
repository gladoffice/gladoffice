// SPDX-License-Identifier: Apache-2.0
// Cloudflare's API for a site of static assets (docs/spec/publish-site.md, 2) as a `fetch`: it
// keeps files by key across publishes, as the real one does. The desktop app's and the CLI's
// tests use it too.

export const ACCOUNT = 'a'.repeat(32)
export const TOKEN = 'cf-token-1'

interface Upload {
  key: string
  base64: string
  type: string
}
type Fault = { status: number; code?: number } | 'cut'

export function fakeCloudflare() {
  const accounts = [ACCOUNT]
  const stored = new Map<string, Upload>()
  /** each Worker's files: the path and its key */
  const scripts = new Map<
    string,
    { files: Record<string, string>; config: object; on: boolean; tags: string[] | null }
  >()
  const sessions = new Map<string, Record<string, string>>()
  /** `METHOD path` of each request, and its token */
  const log: string[] = []
  const bearers: string[] = []
  const faults: { match: RegExp; fault: Fault; times: number }[] = []
  const state = { subdomain: 'bakery' as string | undefined, bucket: 2 }
  let made = 0

  const ok = (result: unknown, status = 200) =>
    Response.json({ success: true, errors: [], result }, { status })
  const no = (status: number, code: number, message: string) =>
    Response.json({ success: false, errors: [{ code, message }], result: null }, { status })

  async function answer(method: string, path: string, request: Request): Promise<Response> {
    const bearer = request.headers.get('Authorization')?.slice('Bearer '.length) ?? ''
    const [, account, rest] = /^\/accounts(?:\/([^/]+)\/workers\/(.+))?$/.exec(path) ?? []
    if (rest === 'assets/upload?base64=true') {
      const files = sessions.get(bearer)
      if (!files) return no(401, 10_000, 'Authentication error')
      for (const [key, value] of await request.formData()) {
        const part = value as File
        stored.set(key, { key, base64: await part.text(), type: part.type })
      }
      const complete = Object.values(files).every((key) => stored.has(key))
      return complete ? ok({ jwt: `end-${bearer}` }, 201) : ok(null, 202)
    }
    if (bearer !== TOKEN) return no(403, 9109, 'Invalid access token')
    if (path === '/accounts?per_page=50' || path === '/accounts')
      return ok(accounts.map((id) => ({ id, name: 'Home' })))
    if (!account || !accounts.includes(account)) return no(403, 10_000, 'Authentication error')
    if (rest === 'subdomain')
      return state.subdomain
        ? ok({ subdomain: state.subdomain })
        : no(404, 10_007, 'You do not have a workers.dev subdomain')
    if (rest === 'scripts') return ok([...scripts].map(([id, { tags }]) => ({ id, tags })))
    const [, name, step] = /^scripts\/([a-z0-9-]+)(?:\/([a-z-]+))?$/.exec(rest ?? '') ?? []
    if (!name) return no(404, 7000, 'No route')
    if (step === 'assets-upload-session') {
      const { manifest } = (await request.json()) as {
        manifest: Record<string, { hash: string; size: number }>
      }
      const files = Object.fromEntries(Object.entries(manifest).map(([p, { hash }]) => [p, hash]))
      const missing = [...new Set(Object.values(files))].filter((key) => !stored.has(key))
      const jwt = `session-${++made}`
      sessions.set(missing.length ? jwt : `end-${jwt}`, files)
      if (missing.length) sessions.set(`end-${jwt}`, files)
      const buckets: string[][] = []
      for (let at = 0; at < missing.length; at += state.bucket)
        buckets.push(missing.slice(at, at + state.bucket))
      return ok({ jwt: missing.length ? jwt : `end-${jwt}`, buckets })
    }
    if (step === 'subdomain') {
      const script = scripts.get(name)
      if (!script) return no(404, 10_007, 'This Worker does not exist')
      script.on = ((await request.json()) as { enabled: boolean }).enabled
      return ok({ enabled: script.on })
    }
    if (!step && method === 'PUT') {
      const sent = (await request.formData()).get('metadata') as File
      const { assets, tags = null } = JSON.parse(await sent.text()) as {
        assets: { jwt: string; config: object }
        tags?: string[]
      }
      const files = assets.jwt.startsWith('end-') && sessions.get(assets.jwt)
      if (!files) return no(400, 10_304, 'Invalid assets token')
      const on = scripts.get(name)?.on ?? false
      scripts.set(name, { files, config: assets.config, on, tags })
      return ok({ id: name })
    }
    return no(405, 7001, 'Method not allowed')
  }

  return {
    accounts,
    scripts,
    log,
    bearers,
    state,
    /** the next `times` requests that match end so */
    fail(match: RegExp, fault: Fault, times = 1) {
      faults.push({ match, fault, times })
    },
    /** the text and type a visitor of `name` gets at `path` */
    visit(name: string, path: string) {
      const script = scripts.get(name)
      const file = script?.on ? stored.get(script.files[path] ?? '') : undefined
      return file && { text: atob(file.base64), type: file.type }
    },
    fetch: (async (input: string, init?: RequestInit) => {
      init?.signal?.throwIfAborted()
      const request = new Request(input, init)
      const url = new URL(request.url)
      const path = url.pathname.replace(/^\/client\/v4/, '') + url.search
      log.push(`${request.method} ${path}`)
      bearers.push(request.headers.get('Authorization') ?? '')
      const at = faults.findIndex(({ match }) => match.test(log.at(-1)!))
      if (at >= 0) {
        const { fault } = faults[at]!
        if (!--faults[at]!.times) faults.splice(at, 1)
        if (fault === 'cut') throw new TypeError('fetch failed')
        return no(fault.status, fault.code ?? 0, `failed with ${fault.status}`)
      }
      return answer(request.method, path, request)
    }) as typeof fetch,
  }
}
