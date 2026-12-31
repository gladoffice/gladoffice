// SPDX-License-Identifier: Apache-2.0
// The shared fake GitHub with the GraphQL reads of blobs, which it has not itself. The CLI's and the
// desktop app's tests use it too.
import { blobName } from '@gladoffice/cloud-storage/github-repo'
import { expect } from 'vitest'
import { fakeGithub, GITHUB_TOKEN } from '../../cloud-storage/tests/fake-github'

export { GITHUB_TOKEN }

export function fakeContent(files: Record<string, string>) {
  const github = fakeGithub('ada/bakery', files)
  /** how many texts each GraphQL request asked for */
  const asked: number[] = []
  /** GitHub cuts long texts */
  const answers = { cut: false }
  const fetch = (async (input: string, init?: RequestInit) => {
    if (!String(input).endsWith('/graphql')) return github.fetch(input, init)
    expect(new Headers(init!.headers).get('Authorization')).toBe(`Bearer ${GITHUB_TOKEN}`)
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
  return { github, asked, answers, fetch }
}
