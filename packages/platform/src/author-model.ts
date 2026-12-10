// SPDX-License-Identifier: Apache-2.0
// An author's model without its effort (docs/spec/author-names.md): the template gallery's
// Made with filter and the music library's Author filter list each model once.

const EFFORT = / (none|minimal|low|medium|high|xhigh|max|unknown)$/

/** The model of an author: the author without its effort, each part of a two-model one. */
export const modelOf = (author: string): string =>
  author
    .split(' + ')
    .map((part) => part.replace(EFFORT, ''))
    .join(' + ')
