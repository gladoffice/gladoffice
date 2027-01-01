// SPDX-License-Identifier: Apache-2.0
// Articles belong to the repository (docs/spec/publish-site.md, 7): which files of a site's
// project a publish leaves as they are there, and where they go when it becomes the other project.
import {
  ARTICLES,
  articleName,
  articlePath,
  type Framework,
} from '@gladoffice/platform/github-place'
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
  Object.values(ARTICLES).some((folder) => path.startsWith(`${base}${folder}/`))

/** a picture's address on the site, such as `assets/bread.webp` */
const addressOf = (base: string, path: string): string | undefined => {
  const form = FORMS.find(({ served }) => path.startsWith(base + served + PICTURES))
  return form && path.slice((base + form.served).length)
}

/** the project whose files these are, GladOffice's own; none for HTML files */
export const projectOf = (base: string, listed: readonly string[]) =>
  (Object.keys(PROJECTS) as Framework[]).find((name) => listed.includes(base + PROJECTS[name].mark))

/**
 * Where a file of the repository belongs once the project `from` is the project `to`: an article
 * or a picture takes its place there, unless a file is there; every other file stays. Of two articles
 * with one place (`index.md` and `index_.md`) the second gets a number.
 */
export function placeIn(
  from: Framework | undefined,
  to: Framework | undefined,
  base: string,
  listed: readonly string[],
  there: ReadonlyMap<string, string>,
) {
  const places = new Map<string, string>()
  const taken = new Set(there.keys())
  // the listed ones first: theirs are the names the project gives them
  for (const path of from && to && from !== to ? new Set([...listed, ...there.keys()]) : []) {
    if (!path.startsWith(base)) continue
    const file = path.slice(base.length)
    const article = articleName(from!, file)
    const { served } = PROJECTS[from!]
    const moved =
      article !== undefined
        ? articlePath(to!, article)
        : file.startsWith(served + PICTURES) && PROJECTS[to!].served + file.slice(served.length)
    if (!moved || there.has(base + moved)) continue
    let place = base + moved
    for (let i = 2; taken.has(place); i++) place = base + moved.replace(/(?=\.\w+$)|$/, `-${i}`)
    taken.add(place)
    places.set(path, place)
  }
  return (path: string): string => places.get(path) ?? path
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
