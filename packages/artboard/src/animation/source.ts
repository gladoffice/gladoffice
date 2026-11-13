// SPDX-License-Identifier: Apache-2.0
/**
 * A function's source as an exported page carries it (docs/spec/motion.md, the exported
 * runtime): its own code, each line without its indentation. The same code (none of these
 * functions holds a string or template literal over several lines); a minified build has
 * no indentation to take off.
 */
export const fnSource = (fn: { toString(): string }): string =>
  fn.toString().replace(/\n[ \t]+/g, '\n')
