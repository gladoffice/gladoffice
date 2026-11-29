// SPDX-License-Identifier: Apache-2.0
// The `.gladmusic` version (docs/spec/music/format-ops.md, File format › Versions). No imports,
// so the site build reads it as it is (apps/web/config/site-meta.ts: the pinned schema's file name).

/** The file's major version (format-ops.md, File format › Versions). */
export const FILE_SCHEMA = 2
/** The minor version this app writes and reads in full; a file's absent `minor` is 0. */
export const FILE_MINOR = 0
