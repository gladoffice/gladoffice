// SPDX-License-Identifier: Apache-2.0
/**
 * The template and music libraries from our own sites, for an installation without them
 * (docs/spec/ai.md, Outside agents, Libraries from our sites). Only a command that needs a
 * file asks for it: nothing is fetched at start or to say which libraries there are.
 */
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { pictureSite } from '@gladoffice/templates/picture-sites'
import { gladofficeCacheDir } from './config-dir'
import { musicLibraryDir, templatesDir } from './resources'
import { unavailable } from './result'

const FILES = 'https://tmpl0.gladoffice.com/'
const pictures = (site: number) => `https://img${site}.gladoffice.com/`
const TIMEOUT_MS = 60_000

type SiteLibrary = 'templates' | 'music'

/** The site of the library files; null with GLADOFFICE_LIBRARY_SITE=off. */
function librarySite(env: NodeJS.ProcessEnv): string | null {
  const own = env.GLADOFFICE_LIBRARY_SITE
  if (own === 'off') return null
  return own ? own.replace(/\/*$/, '/') : FILES
}

export const templatesAvailable = (env: NodeJS.ProcessEnv): boolean =>
  templatesDir() !== null || librarySite(env) !== null

/** a GLADOFFICE_MUSIC_LIBRARY that is no library is an error to show, not a reason to download */
export const musicFromSite = (env: NodeJS.ProcessEnv): boolean =>
  !env.GLADOFFICE_MUSIC_LIBRARY && librarySite(env) !== null

export const musicAvailable = (env: NodeJS.ProcessEnv): boolean =>
  musicLibraryDir(env) !== null || musicFromSite(env)

const cacheDir = (env: NodeJS.ProcessEnv) => {
  const own = env.GLADOFFICE_LIBRARY_SITE
  // another site's files never answer for ours
  return join(gladofficeCacheDir(env), 'library', own ? encodeURIComponent(own) : 'gladoffice')
}

/** written whole, then renamed: no other process reads half a file */
function keep(path: string, bytes: Uint8Array): void {
  const part = `${path}.${randomUUID()}.part`
  try {
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(part, bytes)
    renameSync(part, path)
  } catch {
    // a cache that cannot be written only costs the next download
  } finally {
    rmSync(part, { force: true })
  }
}

// a redirect would reach another host
const get = (url: string, headers: Record<string, string> = {}) =>
  fetch(url, { redirect: 'error', headers, signal: AbortSignal.timeout(TIMEOUT_MS) })

/**
 * One file of the library files, null when the site has none. The kept copy (its ETag on the
 * first line) is asked for again, as a catalogue changes under its name, and answers when the
 * site cannot be reached.
 */
export async function siteFile(
  env: NodeJS.ProcessEnv,
  library: SiteLibrary,
  path: string,
): Promise<Buffer | null> {
  const site = librarySite(env)
  if (!site) throw new Error('no library site')
  // a language or an id the user typed is part of some paths
  if (!/^([\w-][\w.-]*\/)*[\w-][\w.-]*$/.test(path)) return null
  const file = join(cacheDir(env), ...path.split('/'))
  const kept = existsSync(file) ? readFileSync(file) : undefined
  const line = kept?.indexOf(10) ?? -1
  const body = () => kept!.subarray(line + 1)
  try {
    const etag = kept?.toString('latin1', 0, line)
    const response = await get(site + path, etag ? { 'If-None-Match': etag } : {})
    if (response.status === 304 && kept) return body()
    if (response.status === 404) {
      rmSync(file, { force: true })
      return null
    }
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const bytes = Buffer.from(await response.arrayBuffer())
    keep(file, Buffer.concat([Buffer.from(`${response.headers.get('etag') ?? ''}\n`), bytes]))
    return bytes
  } catch (err) {
    if (kept) return body()
    throw unavailable(
      `could not download ${site}${path} (${(err as Error).message})`,
      `library:${library}`,
      { suggestion: 'connect to the internet and try again' },
    )
  }
}

/**
 * The folder holding the template pictures `names`, each downloaded once: a picture never
 * changes under its name. One that cannot be had is left out, and its frame stays empty.
 */
export async function sitePictures(env: NodeJS.ProcessEnv, names: Iterable<string>) {
  const own = librarySite(env) === FILES ? undefined : librarySite(env)
  const dir = join(cacheDir(env), 'img')
  await Promise.all(
    [...new Set(names)].map(async (name) => {
      if (existsSync(join(dir, name))) return
      const base = own ? `${own}img/` : pictures(pictureSite(name))
      try {
        const response = await get(base + name)
        if (response.ok) keep(join(dir, name), new Uint8Array(await response.arrayBuffer()))
      } catch {}
    }),
  )
  return dir
}
