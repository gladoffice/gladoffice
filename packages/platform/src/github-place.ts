// SPDX-License-Identifier: Apache-2.0
// Where in the user's GitHub repositories a website is committed (docs/spec/publish-site.md, 7).
// No globals: the document model, the desktop app's main process and the CLI read it alike.

export interface GithubSite {
  /** `<user or organisation>/<name>`; empty in a document whose project is chosen and not published yet */
  repository: string
  /** without it the repository's default branch */
  branch?: string
  /** the folder in the repository; without it its root */
  folder?: string
  /** the Astro or the Hugo project instead of the HTML files, never both */
  astro?: true
  hugo?: true
  /** with a GitHub Actions workflow that publishes to Cloudflare */
  actions?: true
}

/** the project a site is published as; none for its HTML files */
export const frameworkOf = ({ astro, hugo }: Pick<GithubSite, 'astro' | 'hugo'>) =>
  astro ? 'astro' : hugo ? 'hugo' : undefined

export type Framework = NonNullable<ReturnType<typeof frameworkOf>>

/** the folder of a project's articles */
export const ARTICLES: Record<Framework, string> = {
  astro: 'src/content/posts',
  hugo: 'content/blog',
}

const MARKDOWN = String.raw`(?=(?:\.[a-z][\w-]*)?\.(?:md|markdown)$)`
const INDEX = new RegExp(`^index${MARKDOWN}`)
const INDEX_ = new RegExp(`^index_${MARKDOWN}`)
const NUMBER = new RegExp(String.raw`^(?=\d+${MARKDOWN})`)

/**
 * The name of an article's file in a project. Hugo takes `index.md` for the whole folder: it is
 * `index_.md`, as no address has an underscore, and the project's settings keep its address.
 * `2.md` would lie at the address of the list's second page.
 */
export const articleFile = (framework: Framework | undefined, name: string): string =>
  framework === 'hugo' ? name.replace(INDEX, 'index_').replace(NUMBER, 'post-') : name

/** the file of the article `name` (`bread.md`) in a project */
export const articlePath = (framework: Framework, name: string): string =>
  `${ARTICLES[framework]}/${articleFile(framework, name)}`

/** the name `articlePath` made `path` of; none for another file */
export function articleName(framework: Framework, path: string): string | undefined {
  const root = `${ARTICLES[framework]}/`
  if (!path.startsWith(root)) return undefined
  const name = path.slice(root.length)
  return framework === 'hugo' ? name.replace(INDEX_, 'index') : name
}

/** what Cloudflare runs before it publishes; nothing for HTML files */
export const buildCommand = (site: GithubSite): string | undefined =>
  site.astro ? 'npm run build' : site.hugo ? 'hugo' : undefined

export const isRepository = (text: string): boolean =>
  /^[a-z0-9][a-z0-9_-]{0,38}\/(?!\.{1,2}$)[\w.-]{1,100}$/i.test(text)

/** the plain names that need no quoting in an address or a workflow; git allows more */
export const isBranchName = (text: string): boolean =>
  text.length <= 200 && /^\w[\w.-]*(?:\/\w[\w.-]*)*$/.test(text) && !/\.\.|\.lock$|\.$/.test(text)

/** a folder below the root, with no hidden one in its path */
export const isFolderPath = (text: string): boolean =>
  text.length <= 200 && /^\w[\w.-]*(?:\/\w[\w.-]*)*$/.test(text)

/** `owner/name` out of what a person pastes: the repository's web or clone address too */
export const repositoryIn = (text: string): string =>
  text
    .trim()
    .replace(/^(?:https?:\/\/github\.com\/|git@github\.com:)/i, '')
    .replace(/^([^/]+\/[^/?#]+).*$/, '$1')
    .replace(/\.git$/, '')

/** a document's record as it is well-formed, or none */
export function cleanGithub(raw: unknown): GithubSite | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const { repository, branch, folder, astro, hugo, actions } = raw as Record<string, unknown>
  if (repository === '' && (astro === true || hugo === true))
    return { repository, ...(astro === true ? { astro } : { hugo: true }) }
  if (typeof repository !== 'string' || !isRepository(repository)) return undefined
  return {
    repository,
    ...(typeof branch === 'string' && isBranchName(branch) ? { branch } : {}),
    ...(typeof folder === 'string' && isFolderPath(folder) ? { folder } : {}),
    ...(astro === true ? { astro } : hugo === true ? { hugo } : {}),
    ...(actions === true ? { actions } : {}),
  }
}
