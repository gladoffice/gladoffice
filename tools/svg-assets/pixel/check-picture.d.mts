// SPDX-License-Identifier: Apache-2.0
// Types for check-picture.mjs, for the end-to-end tests that decode a PNG with it.

export function decodePng(buf: Buffer): { width: number; height: number; rgba: Buffer }
