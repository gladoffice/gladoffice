// SPDX-License-Identifier: Apache-2.0
import type { Lang } from '@gladoffice/i18n'

/**
 * The Docs dictionary shards that load on demand (docs/spec/editors.md, Docs, First
 * open): each folder holds one file per language, exporting one object named after its
 * language (zh-TW as zhTW). `ai/` and `app/` are a chunk per file, shared by the editor and
 * the shell's agent dock; `editor/` and `table/` travel in their language's `ribbon/` chunk
 * (apps/web/config/shared-helpers.ts, docsRibbonLocale).
 */
export type ShardKind = 'ai' | 'app' | 'ribbon' | 'editor' | 'table'
export type Dictionary = Record<string, string>

export async function loadShard(kind: ShardKind, lang: Lang): Promise<Dictionary> {
  const module = (await (kind === 'ai'
    ? import(`./ai/${lang}.ts`)
    : kind === 'app'
      ? import(`./app/${lang}.ts`)
      : kind === 'ribbon'
        ? import(`./ribbon/${lang}.ts`)
        : kind === 'editor'
          ? import(`./editor/${lang}.ts`)
          : import(`./table/${lang}.ts`))) as Record<string, Dictionary>
  return Object.values(module)[0] ?? {}
}
