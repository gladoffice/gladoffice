// SPDX-License-Identifier: Apache-2.0
// GitHub's repository and Git data API (docs/spec/publish-site.md, 7) as a `fetch`: a repository
// with commits, trees and blobs under their real names. The desktop app's and the CLI's tests use
// it too.
import { createHash } from 'node:crypto'

export const GITHUB_TOKEN = 'github_pat_test-1'

type Fault = { status: number; message?: string; headers?: Record<string, string> } | 'cut'
type Tree = Record<string, string>

const nameOf = (kind: string, bytes: Uint8Array | string) => {
  const body = Buffer.from(bytes)
  return createHash('sha1').update(`${kind} ${body.length}\0`).update(body).digest('hex')
}

export function fakeGithub(repository = 'ada/bakery', start?: Record<string, string>) {
  const blobs = new Map<string, Buffer>()
  const trees = new Map<string, Tree>()
  const commits = new Map<string, { tree: string; parents: string[] }>()
  const refs = new Map<string, string>()
  /** `METHOD path` of each request below the repository, and its token */
  const log: string[] = []
  const bearers: string[] = []
  const faults: { match: RegExp; fault: Fault; times: number }[] = []
  const state = {
    full_name: repository,
    id: 7,
    workflows: true,
    private: true,
    homepage: '',
    /** the builds of every commit; `checks`: the token may read check runs too */
    builds: [] as { status: string; conclusion: string | null; html_url: string }[],
    checks: false,
  }

  const blob = (bytes: Buffer) => {
    const sha = nameOf('blob', bytes)
    blobs.set(sha, bytes)
    return sha
  }
  const tree = (files: Tree) => {
    const sha = nameOf('tree', JSON.stringify(Object.entries(files).sort()))
    trees.set(sha, files)
    return sha
  }
  const commit = (files: Tree, parents: string[]) => {
    const made = { tree: tree(files), parents }
    const sha = nameOf('commit', JSON.stringify([made, commits.size]))
    commits.set(sha, made)
    return sha
  }
  const filesAt = (branch: string) => trees.get(commits.get(refs.get(branch)!)!.tree)!
  /** a commit of someone else */
  function push(changes: Record<string, string | null>, branch = 'main') {
    const files = refs.has(branch) ? { ...filesAt(branch) } : {}
    for (const [path, text] of Object.entries(changes))
      if (text === null) delete files[path]
      else files[path] = blob(Buffer.from(text))
    refs.set(branch, commit(files, refs.has(branch) ? [refs.get(branch)!] : []))
  }
  if (start) push(start)

  const ok = (body: unknown, status = 200) => Response.json(body, { status })
  const no = (status: number, message: string, headers?: Record<string, string>) =>
    Response.json({ message, status: String(status) }, { status, ...(headers ? { headers } : {}) })

  async function answer(method: string, path: string, request: Request): Promise<Response> {
    if (request.headers.get('Authorization') !== `Bearer ${GITHUB_TOKEN}`)
      return no(401, 'Bad credentials')
    if (path.startsWith('/user/repos?'))
      return ok([
        { full_name: state.full_name, permissions: { push: true } },
        { full_name: 'ada/of-others', permissions: { push: false } },
      ])
    const asked = /^\/repos\/([^/]+\/[^/]+)(\/.*)?$/.exec(path)
    if (![repository, state.full_name].includes(asked?.[1] ?? '')) return no(404, 'Not Found')
    const rest = asked![2] ?? ''
    const body = method === 'GET' ? {} : ((await request.json()) as Record<string, any>)
    if (!rest)
      return ok({
        id: state.id,
        full_name: state.full_name,
        default_branch: 'main',
        html_url: 'https://github.com',
        private: state.private,
        homepage: state.homepage,
      })
    if (/^\/commits\/\w+\/check-runs$/.test(rest))
      return state.checks ? ok({ check_runs: state.builds }) : no(403, 'Resource not accessible')
    if (rest.startsWith('/actions/runs?head_sha=')) return ok({ workflow_runs: state.builds })
    if (rest.startsWith('/contents/') && method === 'PUT') {
      push({ [rest.slice('/contents/'.length)]: Buffer.from(body.content, 'base64').toString() })
      return ok({}, 201)
    }
    if (!refs.size) return no(409, 'Git Repository is empty.')
    const [, kind, id = ''] = /^\/git\/([a-z]+)(?:\/(.+))?$/.exec(rest) ?? []
    if (kind === 'ref') {
      const sha = refs.get(id.replace('heads/', ''))
      return sha ? ok({ object: { sha } }) : no(404, 'Not Found')
    }
    if (kind === 'commits' && method === 'GET') return ok({ tree: { sha: commits.get(id)!.tree } })
    if (kind === 'trees' && method === 'GET') {
      const files = Object.entries(trees.get(id.replace('?recursive=1', ''))!)
      const entries = files.map(([name, sha]) => ({ path: name, sha, type: 'blob' }))
      return ok({
        tree: [{ path: 'a-folder', sha: 'x', type: 'tree' }, ...entries],
        truncated: false,
      })
    }
    if (kind === 'blobs' && method === 'GET') {
      const content = blobs.get(id)!.toString('base64')
      return ok({ content: content.replace(/(.{60})/g, '$1\n'), encoding: 'base64' })
    }
    if (kind === 'blobs') return ok({ sha: blob(Buffer.from(body.content, body.encoding)) }, 201)
    if (kind === 'trees') {
      const files = { ...trees.get(body.base_tree)! }
      for (const entry of body.tree as { path: string; sha?: string | null; content?: string }[]) {
        if (entry.path.startsWith('.github/workflows/') && !state.workflows)
          return no(404, 'Not Found')
        if (entry.sha === null) {
          if (!files[entry.path]) return no(422, 'GitRPC::BadObjectState')
          delete files[entry.path]
        } else if (entry.content !== undefined) files[entry.path] = blob(Buffer.from(entry.content))
        else if (blobs.has(entry.sha!)) files[entry.path] = entry.sha!
        else return no(422, 'tree.sha is not a valid blob')
      }
      return ok({ sha: tree(files) }, 201)
    }
    if (kind === 'commits') return ok({ sha: commit(trees.get(body.tree)!, body.parents) }, 201)
    if (kind === 'refs' && method === 'PATCH') {
      const branch = id.replace('heads/', '')
      if (body.force || commits.get(body.sha)!.parents[0] !== refs.get(branch))
        return no(422, 'Update is not a fast forward')
      refs.set(branch, body.sha)
      return ok({ object: { sha: body.sha } })
    }
    return no(405, 'Method not allowed')
  }

  return {
    log,
    bearers,
    state,
    push,
    commits,
    /** the branch's files as text */
    files: (branch = 'main') =>
      Object.fromEntries(
        Object.entries(filesAt(branch)).map(([path, sha]) => [path, blobs.get(sha)!.toString()]),
      ),
    /** the next `times` requests that match end so */
    fail(match: RegExp, fault: Fault, times = 1) {
      faults.push({ match, fault, times })
    },
    fetch: (async (input: string, init?: RequestInit) => {
      init?.signal?.throwIfAborted()
      const request = new Request(input, init)
      const url = new URL(request.url)
      if (url.origin !== 'https://api.github.com') throw new TypeError(`not GitHub: ${url.origin}`)
      const path = url.pathname + url.search
      log.push(`${request.method} ${path.replace(/^\/repos\/[^/]+\/[^/]+/, '')}`)
      bearers.push(request.headers.get('Authorization') ?? '')
      const at = faults.findIndex(({ match }) => match.test(log.at(-1)!))
      if (at >= 0) {
        const { fault } = faults[at]!
        if (!--faults[at]!.times) faults.splice(at, 1)
        if (fault === 'cut') throw new TypeError('fetch failed')
        return no(fault.status, fault.message ?? `failed with ${fault.status}`, fault.headers)
      }
      return answer(request.method, path, request)
    }) as typeof fetch,
  }
}
