// SPDX-License-Identifier: Apache-2.0
// `publish --github` (docs/spec/publish-site.md, 5 and 7): the website as a commit in the user's
// repository, by the core the web and desktop apps use.
import { publishToGithub } from '@gladoffice/cloud-storage/github-site'
import { PublishError, siteFiles } from '@gladoffice/cloud-storage/site'
import {
  isBranchName,
  isFolderPath,
  isRepository,
  repositoryIn,
  type GithubSite,
} from '@gladoffice/platform/github-place'
import type { GithubPublished } from '@gladoffice/platform/publish-site'
import type { PublishedSites } from '@gladoffice/platform/site-place'
import { flagBool, flagString } from '../args'
import { designAstro, designHtml } from '../exports/design'
import type { CommandDef } from '../registry'
import type { CliError } from '../result'
import { exists, failed, sharedRefusal, usage } from './publish-refusal'

const TOKEN = 'GITHUB_TOKEN'

interface GithubCall {
  path: string
  doc: Parameters<typeof designHtml>[1]
  repository: string
  args: Parameters<CommandDef['run']>[0]
  ctx: Parameters<CommandDef['run']>[1]
  keep: (sites: PublishedSites) => Promise<void>
  /** the articles' addresses into the file; rejects when it could not keep where its site is */
  writable: () => Promise<void>
}

/** what is left to do once, so that each commit reaches the web */
function next({ site, worker }: GithubPublished): string {
  if (site.actions)
    return `${worker ? `the workflow writes over the Cloudflare Worker ${worker}, if there is one\n` : ''}once: add the secrets CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID at https://github.com/${site.repository}/settings/secrets/actions and run the workflow again`
  const settings = [
    worker && `project name ${worker}`,
    `branch ${site.branch}`,
    site.astro && 'build command npm run build',
    site.folder && `root directory ${site.folder}`,
  ]
  return `once: connect the repository in Cloudflare (${settings.filter(Boolean).join(', ')}): https://developers.cloudflare.com/workers/ci-cd/builds/#connect-a-new-worker`
}

export async function publishOnGithub(call: GithubCall): ReturnType<CommandDef['run']> {
  const { path, doc, args, ctx } = call
  const repository = repositoryIn(call.repository)
  const branch = flagString(args, 'branch')
  const folder = flagString(args, 'folder')?.replace(/^\/+|\/+$/g, '')
  if (!isRepository(repository))
    throw usage(`--github ${call.repository} is not a repository`, {
      suggestion: 'write it as owner/name',
    })
  if (branch !== undefined && !isBranchName(branch))
    throw usage(`--branch ${branch} is not a branch name`)
  if (folder && !isFolderPath(folder))
    throw usage(`--folder ${folder} is not a folder in the repository`, {
      suggestion: 'use letters, digits, dots, hyphens and slashes',
    })
  const token = ctx.env[TOKEN]?.trim()
  if (!token)
    throw usage(`the environment variable ${TOKEN} is not set`, {
      reason: 'missing_argument',
      suggestion:
        'create a fine-grained token for this repository with Contents, Read and write, at https://github.com/settings/personal-access-tokens/new and set the variable; it is never an argument',
    })
  await call.writable()

  const site: GithubSite = {
    repository,
    ...(branch ? { branch } : {}),
    ...(folder ? { folder } : {}),
    ...(flagBool(args, 'astro') ? { astro: true } : {}),
    ...(flagBool(args, 'actions') ? { actions: true } : {}),
  }
  const { bytes, fonts } = site.astro
    ? await designAstro(path, ctx)
    : await designHtml(path, doc, { format: 'folder', exact: false }, ctx)
  try {
    const done = await publishToGithub({
      files: siteFiles(bytes),
      site,
      document: doc.id,
      token,
      replace: flagBool(args, 'replace'),
      fetch,
      onProgress: (sent, total) => ctx.progress?.('file', sent, total),
    })
    await call.keep({ github: done.site })
    const { site: place, ...rest } = done
    const said = done.commit
      ? `${done.uploaded} files changed in commit ${done.commit.slice(0, 7)}`
      : 'nothing had changed'
    const kept = done.kept
      ? `articles changed in the repository, left as they are: ${done.kept}\n`
      : ''
    return {
      summary: `${done.address}\n${said}\n${kept}${next(done)}`,
      detail: { ...place, ...rest, fonts },
      summaryOnly: true,
    }
  } catch (error) {
    throw error instanceof PublishError
      ? refusal(error, site, doc.site?.publish?.github?.actions)
      : error
  }
}

/** `workflow`: the repository has ours, and taking it away needs Workflows too */
function refusal(error: PublishError, site: GithubSite, workflow?: true): CliError {
  const { repository } = site
  switch (error.reason) {
    case 'permission':
      return usage(`the token in ${TOKEN} lacks a permission`, {
        suggestion: `give it Contents, Read and write${site.actions || workflow ? ', and Workflows, Read and write,' : ''} for ${repository}`,
      })
    case 'repository':
      return usage(`GitHub does not show ${repository} to the token in ${TOKEN}`, {
        suggestion: 'check the name, and that the token is for this repository',
      })
    case 'branch':
      return usage(`${repository} has no branch ${site.branch}`, {
        suggestion: 'leave --branch out for the default branch',
      })
    case 'protected':
      return failed('the branch is protected', 'choose another --branch')
    case 'content':
      return exists(
        `${repository} has files that are not from this website (${error.detail}); nothing was changed`,
        'choose another repository, or a new folder in it with --folder',
      )
    case 'taken':
      return exists(
        'the website of another document is there',
        'choose another --folder, or write over it with --replace',
      )
    default:
      return sharedRefusal(error, {
        name: 'GitHub',
        token: TOKEN,
        largest: '100 MB',
        tooMany: `${repository} has too many files`,
      })
  }
}
