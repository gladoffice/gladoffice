// SPDX-License-Identifier: Apache-2.0
/**
 * Split `---` front matter from the body. The body keeps everything after the
 * closing `---`, including its leading newline, exactly like the reference
 * implementation (`text.split("---", 2)`).
 */
export function splitFrontMatter(text: string): { frontMatter: string; body: string } {
	if (!text.startsWith('---')) throw new Error('missing front matter');
	const end = text.indexOf('---', 3);
	if (end === -1) throw new Error('unterminated front matter');
	return { frontMatter: text.slice(3, end), body: text.slice(end + 3) };
}
