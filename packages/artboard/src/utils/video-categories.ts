// SPDX-License-Identifier: Apache-2.0
// The template categories that open as a video document (docs/spec/video.md, 1), in a
// module of their own so a host's card code (Home, the template library) reads them
// without the page helpers.

/** the template categories that open as a video document */
export const VIDEO_CATEGORIES: readonly string[] = ['video', 'mobile-video', 'social-story']

/** whether templates of `category` open as a video document */
export const isVideoCategory = (category: string): boolean => VIDEO_CATEGORIES.includes(category)
