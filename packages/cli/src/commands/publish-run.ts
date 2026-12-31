// SPDX-License-Identifier: Apache-2.0
// `publish` (docs/spec/publish-site.md, 5): the website folder of `convert --to html`, sent by
// the core the desktop app uses.
import { basename } from 'node:path'
import { resolveKind } from '@gladoffice/artboard/export/html/kind'
import { publishToCloudflare } from '@gladoffice/cloud-storage/cloudflare-site'
import { PublishError, siteFiles } from '@gladoffice/cloud-storage/site'
import {
  type CloudflareSite,
  isAccountId,
  isSiteName,
  type PublishedSites,
} from '@gladoffice/platform/site-place'
import { flagBool, flagString } from '../args'
import { designHtml } from '../exports/design'
import { assertNotOverNewer, newNotes, readDesignFile, saveDesign } from '../formats/design'
import { extension, isGladFolder, preflightWrite, resolveInput } from '../fs'
import type { CommandDef } from '../registry'
import { CliError, EXIT } from '../result'
import { publishOnGithub, usage } from './publish-github'

const TOKEN = 'CLOUDFLARE_API_TOKEN'

const GITHUB_ONLY = ['branch', 'folder', 'astro', 'actions']
const CLOUDFLARE_ONLY = ['name', 'account']

export const run: CommandDef['run'] = async (args, ctx) => {
  const file = args.positionals[0]
  if (!file) throw usage('missing <file.glad> argument', { reason: 'missing_argument' })
  const github = flagString(args, 'github')
  if (flagBool(args, 'cloudflare') === (github !== undefined))
    throw usage('say where to publish', {
      reason: 'missing_argument',
      suggestion: 'pass either --cloudflare or --github <owner/repository>',
    })
  const others = github === undefined ? GITHUB_ONLY : CLOUDFLARE_ONLY
  const stray = others.find((name) => flagBool(args, name))
  if (stray)
    throw usage(`--${stray} is not for --${github === undefined ? 'cloudflare' : 'github'}`, {})
  const path = resolveInput(file, ctx)
  if (extension(path) !== 'glad')
    throw usage(`${basename(path)} is not a .glad design`, { reason: 'unsupported' })
  const notes = newNotes()
  const doc = await readDesignFile(path, path, notes)
  if (resolveKind(doc) !== 'site')
    throw usage(`${basename(path)} is not a website`, {
      reason: 'unsupported',
      suggestion: 'publish a design of kind site; `convert --to html` exports the others',
    })
  const keep = async (sites: PublishedSites) => {
    const publish = { ...doc.site?.publish, ...sites }
    if (JSON.stringify(publish) === JSON.stringify(doc.site?.publish)) return
    doc.site = { ...doc.site, publish }
    await saveDesign(path, doc, isGladFolder(path))
  }
  // the file keeps where its site is: one that cannot be written is not published
  const writable = async () => {
    assertNotOverNewer(notes, path, path)
    await preflightWrite(path)
  }
  if (github !== undefined)
    return publishOnGithub({ path, doc, repository: github, args, ctx, keep, writable })
  const published = doc.site?.publish?.cloudflare
  const name = flagString(args, 'name') ?? published?.name
  if (!name) throw usage('missing --name', { reason: 'missing_argument' })
  if (!isSiteName(name))
    throw usage(`--name ${name} is not one part of a web address`, {
      suggestion: 'use a-z, 0-9 and hyphens, at most 63 characters, with no hyphen at the ends',
    })
  const account = flagString(args, 'account')
  if (account !== undefined && !isAccountId(account))
    throw usage(`--account ${account} is not an account id`, {
      suggestion: 'copy the 32 characters from the account’s page in the Cloudflare dashboard',
    })
  const token = ctx.env[TOKEN]?.trim()
  if (!token)
    throw usage(`the environment variable ${TOKEN} is not set`, {
      reason: 'missing_argument',
      suggestion:
        'create a token with Workers Scripts, Edit, and Account Settings, Read, at https://dash.cloudflare.com/profile/api-tokens and set the variable; it is never an argument',
    })
  await writable()
  const remember = (cloudflare: CloudflareSite) => keep({ cloudflare })
  const { bytes, fonts } = await designHtml(path, doc, { format: 'folder', exact: false }, ctx)
  try {
    const site = await publishToCloudflare({
      files: siteFiles(bytes),
      name,
      token,
      account,
      published,
      replace: flagBool(args, 'replace'),
      fetch,
      onProgress: (done, total) => ctx.progress?.('file', done, total),
    })
    await remember({ account: site.account, name, address: site.address })
    return {
      summary: `${site.address}\n${site.uploaded} of ${site.files} files sent; anyone can open the site (a new address can take a minute to answer)`,
      detail: { ...site, fonts },
      summaryOnly: true,
    }
  } catch (error) {
    if (!(error instanceof PublishError)) throw error
    const { placed } = error
    if (placed && (placed.account !== published?.account || placed.name !== published.name))
      await remember(placed)
    throw refusal(error, name)
  }
}

function refusal({ reason, detail }: PublishError, name: string): CliError {
  const failed = (message: string, suggestion?: string) =>
    new CliError(EXIT.conversion, message, undefined, {
      reason: 'conversion_failed',
      ...(suggestion ? { suggestion } : {}),
    })
  switch (reason) {
    case 'token':
      return usage(`Cloudflare did not accept the token in ${TOKEN}`, {})
    case 'permission':
      return usage(`the token in ${TOKEN} lacks a permission`, {
        suggestion:
          'give it Workers Scripts, Edit, and Account Settings, Read, for the account you publish to',
      })
    case 'accounts':
      return usage('the token reaches several accounts', {
        suggestion: 'name one with --account <id>',
      })
    case 'no-address':
      return usage('the account has no workers.dev address', {
        suggestion:
          'open Workers & Pages in the Cloudflare dashboard once, or check the --account id',
      })
    case 'taken':
      return new CliError(
        EXIT.file,
        `the account has a Worker named ${name} which this file did not publish`,
        undefined,
        {
          reason: 'output_exists',
          suggestion: 'choose another --name, or write over it with --replace',
        },
      )
    case 'too-large':
    case 'too-many':
      return new CliError(
        EXIT.file,
        reason === 'too-large'
          ? `${detail} is over the 25 MB Cloudflare takes`
          : 'the website has more than 20,000 files',
        undefined,
        { reason: 'resource_limit' },
      )
    case 'busy':
      return failed('Cloudflare is busy or out of order', 'try again later')
    case 'offline':
      return failed('Cloudflare could not be reached', 'check the connection and try again')
    default:
      return failed(`publishing failed: ${detail ?? reason}`)
  }
}
