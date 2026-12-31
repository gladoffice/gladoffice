// SPDX-License-Identifier: Apache-2.0
// The shared fake GitHub with the GraphQL reads of blobs, which it has not itself. The CLI's and the
// desktop app's tests use it too.
import { blobName } from '@gladoffice/cloud-storage/github-repo'
import { fakeGithub, GITHUB_TOKEN } from '../../cloud-storage/tests/fake-github'

export { GITHUB_TOKEN }

export function fakeContent(files: Record<string, string>) {
  const github = fakeGithub('ada/bakery', files)
  /** how many texts each GraphQL request asked for */
  const asked: number[] = []
  /** GitHub cuts long texts, and says that its limit is spent with status 200 */
  const answers = { cut: false, spent: false }
  let gate: { asked: () => void; open: Promise<void> } | undefined
  /** `run`, whose answer with the files waits for `end` */
  function slowly(run: () => Promise<void>) {
    let open = () => {}
    let asked = () => {}
    const seen = new Promise<void>((resolve) => (asked = resolve))
    gate = { asked, open: new Promise((resolve) => (open = resolve)) }
    const done = run()
    return { asked: seen, end: () => (open(), done) }
  }
  const fetch = (async (input: string, init?: RequestInit) => {
    if (!String(input).endsWith('/graphql')) {
      const answer = await github.fetch(input, init)
      const held = String(input).includes('/git/trees/') ? gate : undefined
      if (held) {
        gate = undefined
        held.asked()
        await held.open
      }
      return answer
    }
    if (answers.spent) return Response.json({ errors: [{ type: 'RATE_LIMITED' }] })
    if (new Headers(init!.headers).get('Authorization') !== `Bearer ${GITHUB_TOKEN}`)
      return Response.json({ message: 'Bad credentials' }, { status: 401 })
    const { query } = JSON.parse(String(init!.body)) as { query: string }
    const texts = new Map<string, string>()
    for (const text of Object.values(github.files()))
      texts.set(await blobName(new TextEncoder().encode(text)), text)
    const found = [...query.matchAll(/(f\d+): object\(oid: "(\w+)"\)/g)]
    asked.push(found.length)
    const repository = Object.fromEntries(
      found.map(([, name, sha]) => [
        name,
        { text: answers.cut ? texts.get(sha!)!.slice(0, 5) : texts.get(sha!) },
      ]),
    )
    return Response.json({ data: { repository } })
  }) as typeof globalThis.fetch
  return { github, asked, answers, slowly, fetch }
}
