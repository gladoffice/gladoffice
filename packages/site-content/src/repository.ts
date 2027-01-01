// SPDX-License-Identifier: Apache-2.0
// The content of an opened repository, with the texts that were read (docs/spec/site-content.md, 7).
import { textOf, type RepositoryOptions } from '@gladoffice/cloud-storage/github-repo'
import { CONFIG_FILE, readConfig, type SiteConfig } from './config'
import { AT_ONCE, ContentConflict, githubStore, type Change, type ContentStore } from './store'
import { DataError } from './yaml-edit'

export { ContentConflict, type Change }

/** a list reads this many texts; further entries go by their files' names */
export const MAX_TEXTS = 5000

export const openContent = async (options: RepositoryOptions) =>
  contentOf(await githubStore(options))

export async function contentOf(store: ContentStore) {
  let files = await store.files()
  const texts = new Map<string, string>()

  return {
    repository: store.repository,
    branch: store.branch,
    number: store.number,
    open: store.open,
    homepage: store.homepage,
    build: store.build,

    paths: (): string[] => [...files.keys()],
    /** git's name of a file's content: the `base` of a change */
    shaOf: (path: string): string | undefined => files.get(path),
    /** a text that is here already, for `rowsOf` */
    textAt: (path: string): string | undefined => texts.get(files.get(path) ?? ''),

    /** a file's text and git's name of it, the `base` of a change; none when it is not there */
    async read(path: string): Promise<{ text: string; sha: string } | undefined> {
      const sha = files.get(path)
      if (!sha) return undefined
      const text = texts.get(sha) ?? textOf(await store.blob(sha))
      if (text === undefined) throw new DataError(`${path} is no UTF-8 text.`)
      texts.set(sha, text)
      return { text, sha }
    },

    /** a picture; none when it is not there */
    async bytes(path: string): Promise<Uint8Array | undefined> {
      const sha = files.get(path)
      return sha ? store.blob(sha) : undefined
    },

    /** the repository as it is now */
    async refresh(): Promise<void> {
      const before = files
      const now = await store.files()
      // a save that ended meanwhile knows better
      if (files === before) files = now
    },

    /** none when the repository has no `.pages.yml` */
    async config(): Promise<SiteConfig | undefined> {
      const found = await this.read(CONFIG_FILE)
      return found && readConfig(found.text)
    },

    /** fetches what `textAt` answers; `onRead` after each part */
    async load(paths: string[], onRead?: () => void): Promise<void> {
      const missing = [...new Set(paths.map((path) => files.get(path)))]
        .filter((sha) => sha !== undefined && !texts.has(sha))
        .slice(0, MAX_TEXTS) as string[]
      for (let i = 0; i < missing.length; i += AT_ONCE) {
        for (const [sha, text] of await store.texts(missing.slice(i, i + AT_ONCE)))
          texts.set(sha, text)
        onRead?.()
      }
    },

    /** one commit, whose name is answered, or none (`ContentConflict`): `ContentStore.save` */
    async save(changes: Change[], message: string): Promise<string | undefined> {
      let commit: string | undefined
      try {
        ;({ files, commit } = await store.save(changes, message))
      } catch (error) {
        // what is there now is known: the entry opens with it from here on
        if (error instanceof ContentConflict) {
          const { path, theirs, sha } = error
          files = new Map(files)
          if (sha) files.set(path, sha)
          else files.delete(path)
          if (sha && theirs !== undefined) texts.set(sha, theirs)
        }
        throw error
      }
      for (const { path, content } of changes)
        if (typeof content === 'string') texts.set(files.get(path)!, content)
      return commit
    },
  }
}
export type OpenContent = Awaited<ReturnType<typeof contentOf>>
