// SPDX-License-Identifier: Apache-2.0
import type { Lang } from '@gladoffice/i18n'

/**
 * The Docs dictionary shards that load on demand (docs/spec/editors.md, Docs, First
 * open): `ai/`, `app/` and `ribbon/` hold one file per language, each exporting one
 * object named after its language (zh-TW as zhTW). A file is its own chunk, shared by
 * the editor and the shell's agent dock.
 */
export type ShardKind = 'ai' | 'app' | 'ribbon'
export type Dictionary = Record<string, string>

export async function loadShard(kind: ShardKind, lang: Lang): Promise<Dictionary> {
  const module = (await (kind === 'ai'
    ? import(`./ai/${lang}.ts`)
    : kind === 'app'
      ? import(`./app/${lang}.ts`)
      : import(`./ribbon/${lang}.ts`))) as Record<string, Dictionary>
  return Object.values(module)[0] ?? {}
}
