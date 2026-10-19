import { readFileSync } from 'node:fs';
import { parse as parseYaml } from 'yaml';

export interface Document<T = Record<string, unknown>> {
	data: T;
	body: string;
}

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

export function readDocument<T = Record<string, unknown>>(path: string): Document<T> {
	const { frontMatter, body } = splitFrontMatter(readFileSync(path, 'utf8'));
	return { data: (parseYaml(frontMatter) ?? {}) as T, body };
}

/** A body-only file (the `.zh.md` translations inherit the English front matter). */
export function readBody(path: string): string {
	const text = readFileSync(path, 'utf8');
	return text.startsWith('---') ? splitFrontMatter(text).body : text;
}
