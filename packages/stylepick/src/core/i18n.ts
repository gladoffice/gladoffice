/**
 * Languages of the UI and of the prompts (DECISIONS B24). This is the only place the
 * language list is defined: adding a language means adding it here, adding its
 * strings below and writing `<id>.<lang>.md` files. No other code changes.
 */

/** Every language the site and the prompts ship in. */
export const LANGS = ['en', 'zh'] as const;
export type Lang = (typeof LANGS)[number];

/** The language prompts are authored in; its files carry the front matter (`<id>.md`). */
export const SOURCE_LANG: Lang = 'en';

/** Reserved for later; routes and data shapes already leave room for them. */
export const RESERVED_LANGS = ['fr'] as const;

export function isLang(v: unknown): v is Lang {
	return typeof v === 'string' && (LANGS as readonly string[]).includes(v);
}

/** URL prefix of each UI language (SPEC section 2). */
export const ROUTE_PREFIX: Record<Lang, string> = { en: '', zh: '/zh' };

/** File suffix of a content file in a language: `<id>.md` for the source language, else `<id>.<lang>.md`. */
export function contentSuffix(lang: Lang): string {
	return lang === SOURCE_LANG ? '.md' : `.${lang}.md`;
}

export interface SourceCredit {
	repo: string;
	license: string;
}

/** Fixed text the assembler inserts into prompts (SPEC sections 5.2 and 6). */
export interface PromptStrings {
	effectsHeading: string;
	stackHeading: string;
	styleHeading: string;
	part: (n: number, title: string) => string;
	sourceLine: (route: string, sources: readonly SourceCredit[]) => string;
	originalLine: (route: string) => string;
}

export const PROMPT_STRINGS: Record<Lang, PromptStrings> = {
	en: {
		effectsHeading: '## Effects to include',
		stackHeading: '## Stack',
		styleHeading: '## Visual style (chosen by the user)',
		part: (n, title) => `# Part ${n}: ${title}`,
		sourceLine: (route, sources) =>
			`Distilled at byeskills.com${route} from ${sources.map((s) => `${s.repo} (${s.license})`).join(', ')}.`,
		originalLine: (route) => `Written by byeskills.com${route} (original).`
	},
	zh: {
		effectsHeading: '## 要加入的效果',
		stackHeading: '## 技术栈',
		styleHeading: '## 视觉风格(由用户选定)',
		part: (n, title) => `# 第 ${n} 部分:${title}`,
		sourceLine: (route, sources) =>
			`由 byeskills.com${route} 综合自 ${sources.map((s) => `${s.repo}(${s.license})`).join('、')}。`,
		originalLine: (route) => `由 byeskills.com${route} 原创。`
	}
};

/**
 * Prompt language for a page: the user's explicit choice if it is a known language,
 * otherwise the UI language (B24).
 */
export function promptLanguage(uiLang: Lang, chosen: unknown): Lang {
	return isLang(chosen) ? chosen : uiLang;
}
