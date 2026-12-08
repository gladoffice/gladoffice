// SPDX-License-Identifier: Apache-2.0
/** The Compress quality levels, shared by its dialog, the agent and the command line. */
export const COMPRESS_PRESETS = {
  high: { maxDpi: 300, jpegQuality: 90 },
  medium: { maxDpi: 150, jpegQuality: 75 },
  low: { maxDpi: 96, jpegQuality: 55 },
} as const;
