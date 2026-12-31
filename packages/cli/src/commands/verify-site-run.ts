// SPDX-License-Identifier: Apache-2.0
// `verify-site` (docs/RELEASE.md, The web build's manifest and provenance): the release
// tool's own check, on the files that are code.
import { createHash } from 'node:crypto'
import {
  MANIFEST_NAME,
  SECTIONS,
  SITES,
  checkManifest,
  parseManifest,
  reportLines,
} from '../../../../tools/release-manifest.mjs'
import { flagBool, flagString } from '../args'
import { readInput, resolveInput } from '../fs'
import type { CommandDef } from '../registry'
import { CliError, EXIT } from '../result'

const REPOSITORY = 'gladoffice/gladoffice'
// not releases/latest: that is the newest desktop release, which need not be the deployed build
const RELEASES = `https://api.github.com/repos/${REPOSITORY}/releases?per_page=30`
const TIMEOUT_MS = 60_000
/** what a browser runs or shows as a page, and the content site's list of each page's policy */
const CODE = /\.(?:m?js|css|html|wasm)$|\/page-headers\.[0-9a-z]+\.json$/i
/** the problems `--json` lists; the counts are of all */
const LISTED = 50

const folderOf = (path: string) => path.slice(0, path.indexOf('/'))

export const run: CommandDef['run'] = async (args, ctx) => {
  const { site, folders } = siteOf(args.positionals[0])
  const file = flagString(args, 'manifest')
  const { text, release } =
    file === undefined
      ? await latestManifest()
      : { text: new TextDecoder().decode(readInput(resolveInput(file, ctx))), release: undefined }
  const served = entriesOf(text).filter((entry) => folders.includes(folderOf(entry.path)))
  const all = flagBool(args, 'all')
  const wanted = all
    ? served
    : served.filter(({ path }) => CODE.test(path) && !Object.hasOwn(SECTIONS, folderOf(path)))
  if (!wanted.length)
    throw new CliError(EXIT.usage, `the release has no code files for ${site}`, undefined, {
      reason: 'invalid_argument',
      suggestion: 'pass --all to check its pictures, fonts and data',
    })
  const check = (sample?: number) =>
    checkManifest(wanted, site, {
      folders: [...new Set(wanted.map((entry) => folderOf(entry.path)))],
      sample,
    })

  // a site that cannot be reached is said at once, not after three tries of every file
  const [first] = (await check(1)).problems
  if (first?.kind === 'error')
    throw new CliError(EXIT.conversion, `${site} could not be read: ${first.detail}`)
  ctx.log(`checking ${wanted.length.toLocaleString('en')} files of ${site}`)
  const report = await check()

  const detail = {
    site,
    ...(release ? { release } : {}),
    manifest_sha256: createHash('sha256').update(text).digest('hex'),
    checked: report.checked,
    not_checked: served.length - wanted.length,
    problem_count: report.problems.length,
    problems: report.problems.slice(0, LISTED),
  }
  const lines = [`compared with ${release ?? file}`, ...reportLines(report)]
  if (report.problems.length)
    throw new CliError(EXIT.file, lines.join('\n'), detail, {
      reason: 'invalid_file',
      suggestion:
        'a site being updated can differ for some minutes: try again later, then report it at https://github.com/gladoffice/gladoffice/issues',
    })
  if (detail.not_checked)
    lines.push(
      `${detail.not_checked.toLocaleString('en')} files that are not the app's code were not checked (--all checks them)`,
    )
  return { summary: lines.join('\n'), detail, summaryOnly: true }
}

/** One of our sites by any of its addresses, else a copy of the app hosted at `address`. */
function siteOf(address: string | undefined): { site: string; folders: string[] } {
  if (!address)
    throw new CliError(EXIT.usage, 'missing <url> argument', undefined, {
      reason: 'missing_argument',
      suggestion: 'name the site, such as https://gladoffice.com',
    })
  const url = URL.canParse(address) ? new URL(address) : undefined
  if (!url || !/^https?:$/.test(url.protocol))
    throw new CliError(EXIT.usage, `not an http(s) address: ${address}`, undefined, {
      reason: 'invalid_argument',
      suggestion: 'write the whole address, such as https://gladoffice.com',
    })
  const own = Object.values(SITES).find((site) => new URL(site).host === url.host)
  if (!own) return { site: url.href, folders: ['dist'] }
  return { site: own, folders: Object.keys(SITES).filter((folder) => SITES[folder] === own) }
}

function entriesOf(text: string) {
  try {
    return parseManifest(text)
  } catch (error) {
    const why = (error as Error).message
    throw new CliError(EXIT.file, `not a release's file list: ${why}`, undefined, {
      reason: 'invalid_file',
    })
  }
}

/** The list of the newest release that has one: it gets it once its build is live. */
async function latestManifest(): Promise<{ text: string; release?: string }> {
  const get = async (url: string) => {
    const answer = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) })
    if (!answer.ok) throw new Error(`HTTP ${answer.status}`)
    return answer
  }
  try {
    const releases = (await (await get(RELEASES)).json()) as {
      tag_name: string
      assets: { name: string; browser_download_url: string }[]
    }[]
    for (const { tag_name: release, assets } of releases) {
      const asset = assets.find(({ name }) => name === MANIFEST_NAME)
      if (asset) return { text: await (await get(asset.browser_download_url)).text(), release }
    }
    throw new Error('no release has one')
  } catch (error) {
    const { cause, message } = error as Error & { cause?: { code?: string } }
    throw new CliError(
      EXIT.conversion,
      `the release's file list could not be downloaded from GitHub: ${cause?.code ?? message}`,
      undefined,
      {
        suggestion: `download ${MANIFEST_NAME} from https://github.com/${REPOSITORY}/releases yourself and pass it with --manifest`,
      },
    )
  }
}
