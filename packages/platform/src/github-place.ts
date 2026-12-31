// SPDX-License-Identifier: Apache-2.0
// Where in the user's GitHub repositories a website is committed (docs/spec/publish-site.md, 7).
// No globals: the document model, the desktop app's main process and the CLI read it alike.

export interface GithubSite {
  /** `<user or organisation>/<name>` */
  repository: string
  /** without it the repository's default branch */
  branch?: string
  /** the folder in the repository; without it its root */
  folder?: string
  /** the Astro project instead of the HTML files */
  astro?: true
  /** with a GitHub Actions workflow that publishes to Cloudflare */
  actions?: true
}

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

/** the Worker's name for a site: its repository's, as Cloudflare suggests it, and its folder's */
export const siteWorkerName = ({ repository, folder = '' }: GithubSite): string =>
  `${repository.slice(repository.indexOf('/') + 1)}-${folder}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 63)
    .replace(/^-+|-+$/g, '') || 'website'

/** a document's record as it is well-formed, or none */
export function cleanGithub(raw: unknown): GithubSite | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const { repository, branch, folder, astro, actions } = raw as Record<string, unknown>
  if (typeof repository !== 'string' || !isRepository(repository)) return undefined
  return {
    repository,
    ...(typeof branch === 'string' && isBranchName(branch) ? { branch } : {}),
    ...(typeof folder === 'string' && isFolderPath(folder) ? { folder } : {}),
    ...(astro === true ? { astro } : {}),
    ...(actions === true ? { actions } : {}),
  }
}
