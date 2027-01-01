// SPDX-License-Identifier: Apache-2.0
// A website as one commit in the user's own GitHub repository, from which Cloudflare publishes it
// (docs/spec/publish-site.md, 7).
import {
  frameworkOf,
  isBranchName,
  isFolderPath,
  isRepository,
  type GithubSite,
} from '@gladoffice/platform/github-place'
import type { GithubPublished } from '@gladoffice/platform/publish-site'
import { siteWorkerName } from '@gladoffice/platform/site-worker'
import { isArticle, leftAlone, placeIn, projectOf } from './github-articles'
import { LIST, PAGES_CMS, projectFiles, PROJECTS, WRANGLER } from './github-project'
import {
  blobName,
  MAX_FILE_BYTES,
  openRepository,
  textOf,
  type CommitFile,
  type RepositoryFile,
  type RepositoryOptions,
} from './github-repo'
import { PublishError } from './site'

/** what GitHub itself puts into a new repository: no one's project */
const STARTER = /^(?:readme|license|\.gitignore|\.gitattributes)(?:\.\w+)?$/i

/** what the repository keeps of the site, so that only its files are ever replaced or removed */
interface SiteList {
  document: string
  files: string[]
  /** git's name of each article as GladOffice wrote it last; a list without them claims none */
  articles?: Record<string, string>
  /** the wrangler.jsonc as it was written: one the user changed since is the user's */
  config?: string
  /** the .pages.yml as it was written; it is the user's too once they changed or removed it */
  pages?: string
}

export interface GithubOptions extends Omit<RepositoryOptions, 'repository' | 'branch'> {
  /** the Website folder export, or the project `site.astro` or `site.hugo` names */
  files: ReadonlyMap<string, Uint8Array>
  site: GithubSite
  /** the document's id: its own site it may replace */
  document: string
  /** take the place of another document's site; other files are never replaced */
  replace?: boolean | undefined
}

function readList(text: string | undefined): SiteList | undefined {
  try {
    const list = JSON.parse(text ?? '') as SiteList
    const well = typeof list.document === 'string' && Array.isArray(list.files)
    return well && list.files.every((path) => typeof path === 'string') ? list : undefined
  } catch {
    return undefined
  }
}

/** Commits the site to its branch, sending only what the repository does not have. */
export async function publishToGithub(options: GithubOptions): Promise<GithubPublished> {
  const { onProgress } = options
  const asked = options.site
  if (!isRepository(asked.repository)) throw new PublishError('name')
  if (asked.branch !== undefined && !isBranchName(asked.branch)) throw new PublishError('branch')
  if (asked.folder !== undefined && !isFolderPath(asked.folder)) throw new PublishError('folder')
  const framework = frameworkOf(asked)
  if (!options.files.has(framework ? PROJECTS[framework].mark : 'index.html'))
    throw new PublishError('empty')
  for (const [path, bytes] of options.files)
    if (bytes.length > MAX_FILE_BYTES) throw new PublishError('too-large', path)

  const repo = await openRepository({
    ...options,
    repository: asked.repository,
    branch: asked.branch,
  })
  const { repository, branch } = repo
  const site: GithubSite = {
    repository,
    branch,
    ...(asked.folder ? { folder: asked.folder } : {}),
    ...(framework ? { [framework]: true } : {}),
    ...(asked.actions ? { actions: true } : {}),
  }
  const base = site.folder ? `${site.folder}/` : ''
  const empty: SiteList = { document: options.document, files: [] }

  async function commit(): Promise<GithubPublished> {
    const state = await repo.read({
      path: base + LIST,
      bytes: new TextEncoder().encode(JSON.stringify(empty)),
      message: MESSAGE,
    })
    const there = state.files

    const listing = there.get(base + LIST)
    const list = listing ? readList(textOf(await repo.blob(listing))) : undefined
    const inside = [...there.keys()].filter((path) => path.startsWith(base))
    const theirs = inside.find((path) => !STARTER.test(path.slice(base.length)))
    if (!list && theirs) throw new PublishError('content', theirs)
    // the document's own `site.publish` proves nothing: a translated copy has it too
    if (list && list.document !== options.document && !options.replace)
      throw new PublishError('taken')

    const worker = siteWorkerName(site)
    const project = projectFiles(options.files, site, worker)
    // when the form changes, the other project's articles come along: they are looked at as if
    // they lay in their new place already
    const old = list?.files ?? []
    const place = placeIn(projectOf(base, old), framework, base, old, there)
    const present = new Map([...there].map(([path, sha]) => [place(path), sha]))
    const listed = new Set(list?.files.map(place))
    // a file of the user's where the site needs a folder
    const blocked = [...project.files.keys()]
      .flatMap((path) => path.split('/').map((_, at, parts) => parts.slice(0, at).join('/')))
      .find((folder) => there.has(folder) && !listed.has(folder))
    if (blocked) throw new PublishError('content', blocked)
    const files = new Map<string, RepositoryFile>()
    for (const [path, bytes] of project.files)
      files.set(path, { sha: await blobName(bytes), bytes })
    const written = Object.fromEntries(
      Object.entries(list?.articles ?? {}).map(([path, sha]) => [place(path), sha]),
    )
    const left = await leftAlone({ base, present, files, listed, written, read: repo.blob })
    const wanted = new Map<string, CommitFile>()
    for (const [path, file] of files) {
      if (left.has(path)) continue
      // an article that differs is left alone above: this one is the same, word for word
      if (present.has(path) && !listed.has(path) && !isArticle(base, path)) {
        if (STARTER.test(path.slice(base.length))) continue
        throw new PublishError('content', path)
      }
      wanted.set(path, file)
    }
    const own = [...wanted.keys(), ...[...left].filter((path) => listed.has(path))].sort()
    const next: SiteList = { document: options.document, files: own }
    const articles = own.flatMap((path) => {
      const sha = wanted.get(path)?.sha ?? written[path]
      return isArticle(base, path) && sha ? [[path, sha]] : []
    })
    if (articles.length) next.articles = Object.fromEntries(articles)

    const config = base + WRANGLER
    const other = ['wrangler.toml', 'wrangler.json'].some((name) => present.has(base + name))
    const before = present.get(config)
    const ours = !other && (!before || before === list?.config)
    if (ours) {
      const sha = await blobName(project.config)
      wanted.set(config, { sha, bytes: project.config })
      next.config = sha
    }
    const pages = present.get(PAGES_CMS)
    if (project.pages && pages === list?.pages) {
      const sha = await blobName(project.pages)
      wanted.set(PAGES_CMS, { sha, bytes: project.pages })
      next.pages = sha
    } else if (project.pages && list?.pages) next.pages = list.pages
    const bytes = new TextEncoder().encode(`${JSON.stringify(next, null, 2)}\n`)
    wanted.set(base + LIST, { sha: await blobName(bytes), bytes })

    const gone = [...listed].filter(
      (path) => there.has(path) && !wanted.has(path) && !left.has(path),
    )
    for (const [from, sha] of there) {
      const path = place(from)
      if (path === from) continue
      // what the user put there stays, and the site has a copy
      if (list?.files.includes(from)) gone.push(from)
      if (left.has(path) || !listed.has(path) || wanted.get(path)?.sha === sha)
        wanted.set(path, { sha })
    }
    const changed = [...wanted].filter(([path, { sha }]) => there.get(path) !== sha)
    if (pages && pages === list?.pages && !project.pages) gone.push(PAGES_CMS)
    const kept = [...left].filter(
      (path) => isArticle(base, path) && (files.has(path) || present.has(path)),
    ).length
    const result: GithubPublished = {
      site,
      address: `https://github.com/${repository}`,
      ...(ours ? { worker } : {}),
      files: project.files.size,
      uploaded: changed.length,
      ...(kept ? { kept } : {}),
    }
    onProgress?.(0, changed.length)
    if (!changed.length && !gone.length) return result

    const made = await repo.commit(state, { files: new Map(changed), gone }, MESSAGE)
    return { ...result, commit: made }
  }

  return repo.retried(commit)
}

const MESSAGE = 'Update the website from GladOffice'
