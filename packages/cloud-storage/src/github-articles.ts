// SPDX-License-Identifier: Apache-2.0
// Articles belong to the repository (docs/spec/publish-site.md, 7): which files of a site's
// project a publish leaves as they are there, and where they go when it becomes the other project.
import { frameworkOf, type GithubSite } from '@gladoffice/platform/github-place'
import { PROJECTS } from './github-project'
import { textOf, type RepositoryFile } from './github-repo'

const FORMS = Object.values(PROJECTS)
const PICTURES = 'assets/'
/** GitHub takes at most 100 requests at once */
const AT_ONCE = 20

interface Place {
  /** the site's folder in the repository, with its slash */
  base: string
  /** the repository's files, with git's name of their content */
  present: ReadonlyMap<string, string>
  /** the site as it would be written */
  files: ReadonlyMap<string, RepositoryFile>
  /** the files GladOffice wrote */
  listed: ReadonlySet<string>
  /** git's name of each article as GladOffice wrote it last */
  written: Readonly<Record<string, string>>
  read: (sha: string) => Promise<Uint8Array>
}

export const isArticle = (base: string, path: string) =>
  FORMS.some(({ articles }) => path.startsWith(base + articles))

/** a picture's address on the site, such as `assets/bread.webp` */
const addressOf = (base: string, path: string): string | undefined => {
  const form = FORMS.find(({ served }) => path.startsWith(base + served + PICTURES))
  return form && path.slice((base + form.served).length)
}

/**
 * Where a file of the repository belongs in `site`: an article or a picture of the other project
 * takes its place in this one, unless a file is there; every other file stays.
 */
export function placeIn(site: GithubSite, base: string, there: ReadonlyMap<string, string>) {
  const framework = frameworkOf(site)
  const to = framework && PROJECTS[framework]
  return (path: string): string => {
    for (const from of FORMS) {
      if (!to || from === to) continue
      for (const [old, now] of [
        [from.articles, to.articles],
        [from.served + PICTURES, to.served + PICTURES],
      ] as const) {
        const moved = base + now + path.slice((base + old).length)
        if (path.startsWith(base + old) && !there.has(moved)) return moved
      }
    }
    return path
  }
}

/**
 * The articles changed or removed in the repository since GladOffice wrote them, and the pictures
 * changed or removed there that an article uses, or that only the repository's articles still use.
 */
export async function leftAlone({
  base,
  present,
  files,
  listed,
  written,
  read,
}: Place): Promise<Set<string>> {
  const articles = new Set<string>()
  for (const path of new Set([...files.keys(), ...listed])) {
    if (!isArticle(base, path)) continue
    const now = present.get(path)
    const file = files.get(path)
    if (now ? now !== file?.sha && now !== written[path] : listed.has(path)) articles.add(path)
  }

  const uses = (texts: (string | undefined)[], picture: string) =>
    texts.some((text) => text?.includes(addressOf(base, picture)!))
  const ours = [...files].filter(([path]) => !articles.has(path))
  const pictures = [...listed].filter((path) => addressOf(base, path) !== undefined)
  const left = new Set(articles)

  const changed = pictures.filter(
    (path) => present.has(path) && present.get(path) !== files.get(path)?.sha,
  )
  if (changed.length) {
    const texts = ours
      .filter(([path]) => isArticle(base, path))
      .map(([, { bytes }]) => textOf(bytes))
    const theirs = [...present].filter(
      ([path]) =>
        isArticle(base, path) && (articles.has(path) || !(files.has(path) || listed.has(path))),
    )
    for (let at = 0; at < theirs.length; at += AT_ONCE)
      texts.push(
        ...(await Promise.all(
          theirs.slice(at, at + AT_ONCE).map(async ([, sha]) => textOf(await read(sha))),
        )),
      )
    for (const path of changed) if (uses(texts, path)) left.add(path)
  }

  const removed = pictures.filter((path) => !present.has(path) && files.has(path))
  if (removed.length && articles.size) {
    const before = [...articles].map((path) => textOf(files.get(path)?.bytes ?? new Uint8Array()))
    const texts = ours.map(([, { bytes }]) => textOf(bytes))
    for (const path of removed) if (uses(before, path) && !uses(texts, path)) left.add(path)
  }
  return left
}
