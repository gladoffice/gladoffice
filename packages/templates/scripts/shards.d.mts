// SPDX-License-Identifier: MIT
// Types for shards.mjs (plain JavaScript, run by Node and bundled by the shell).

export function idHash(id: string): number
export const TEMPLATE_SHARDS: number
export const TEMPLATE_FOLDER: string
export function templateShardOf(id: string): string
export function templateShards(): string[]
export function templateShardFile(id: string): string
