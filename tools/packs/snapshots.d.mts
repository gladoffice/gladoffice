// SPDX-License-Identifier: Apache-2.0
type Pin = { pack: string; tag?: string; files: number; commit?: string }
type Lock = { snapshots?: Record<string, Pin> }
type Options = Record<string, unknown>
type Act<Result> = (root: string, lock: Lock, group: string, options: Options) => Result

export declare const SNAPSHOT_GROUPS: readonly string[]
export declare function snapshotOf(rel: string): string | null
export declare function snapshotState(
  root: string,
  lock: Lock,
  group: string,
): 'tracked' | 'edit' | 'ok' | 'stale'
export declare function editedFiles(root: string, group: string, cacheDir: string): string[]
export declare const fetchSnapshot: Act<Promise<number>>
export declare const editSnapshot: Act<Promise<void>>
export declare const saveSnapshot: Act<{ written: number; deleted: number }>
export declare const packSnapshot: Act<Promise<string>>
export declare function assetsClone(): string
export declare function requireEditable(path: string, root?: string): void
type Clone = () => string
export declare function historyPath(path: string, root?: string, clone?: Clone): string
export declare function fileAt(
  ref: string,
  path: string,
  root?: string,
  clone?: Clone,
): Buffer | null
