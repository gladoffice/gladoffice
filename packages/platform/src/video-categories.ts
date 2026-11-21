// SPDX-License-Identifier: Apache-2.0
// The template categories that open as a video document (docs/spec/video.md, 1), in the
// platform package so the shell's own code (Home's counts and cards) and the artboard
// share one list without the editor entering the initial shell.

/** the template categories that open as a video document */
export const VIDEO_CATEGORIES: readonly string[] = ['video', 'mobile-video', 'social-story']

/** whether templates of `category` open as a video document */
export const isVideoCategory = (category: string): boolean => VIDEO_CATEGORIES.includes(category)
