import { prompt as generatedPrompt } from '../generated/strings.ts';

/**
 * Languages of the UI and of the prompts (DECISIONS B24). This is the only place the
 * language list is defined: adding a language means adding it here, adding its
 * strings below and writing `<id>.<lang>.md` files. No other code changes.
 */

/** Every interface language. */
export const LANGS = ['en', 'zh', 'fr', 'zh-Hant'] as const;

/** Generated languages inherit authored content; only this registry defines the mapping. */
export const GENERATED_LANGUAGES = { 'zh-Hant': 'zh' } as const;
export type GeneratedLang = keyof typeof GENERATED_LANGUAGES;
export type AuthoredLang = Exclude<Lang, GeneratedLang>;
export const AUTHORED_LANGS = LANGS.filter((l): l is AuthoredLang => !(l in GENERATED_LANGUAGES));
export const LANGUAGE_NAMES: Record<GeneratedLang, string> = { 'zh-Hant': '繁體中文' };

export function contentLanguage(lang: PromptLang): AuthoredLang | PromptOnlyLang {
	return lang in GENERATED_LANGUAGES
		? GENERATED_LANGUAGES[lang as GeneratedLang]
		: (lang as AuthoredLang | PromptOnlyLang);
}
export type Lang = (typeof LANGS)[number];

/** The language prompts are authored in; its files carry the front matter (`<id>.md`). */
export const SOURCE_LANG: Lang = 'en';

/** Prompt-only languages (B37): prompts are translated, the UI is not. Loaded on demand. */
export const PROMPT_ONLY_LANGS = ['es', 'ja', 'ko'] as const;
export type PromptOnlyLang = (typeof PROMPT_ONLY_LANGS)[number];
export const PROMPT_LANGS = [...LANGS, ...PROMPT_ONLY_LANGS] as const;
export type PromptLang = (typeof PROMPT_LANGS)[number];
export const AUTHORED_PROMPT_LANGS = [...AUTHORED_LANGS, ...PROMPT_ONLY_LANGS];
export const PROMPT_LANGUAGE_NAMES: Record<PromptOnlyLang, string> = {
	es: 'Español',
	ja: '日本語',
	ko: '한국어'
};
export function isPromptLang(v: unknown): v is PromptLang {
	return typeof v === 'string' && (PROMPT_LANGS as readonly string[]).includes(v);
}
export function promptHtmlLang(lang: PromptLang): string {
	return lang === 'zh' ? 'zh-Hans' : lang;
}

/** Reserved for later; routes and data shapes already leave room for them. */
export const RESERVED_LANGS: readonly string[] = [];

export function isLang(v: unknown): v is Lang {
	return typeof v === 'string' && (LANGS as readonly string[]).includes(v);
}

/** URL prefix of each UI language (SPEC section 2). */
export const ROUTE_PREFIX: Record<Lang, string> = {
	en: '',
	zh: '/zh',
	fr: '/fr',
	'zh-Hant': '/zh-hant'
};

/** File suffix of a content file in a language: `<id>.md` for the source language, else `<id>.<lang>.md`. */
export function contentSuffix(lang: PromptLang): string {
	const source = contentLanguage(lang);
	return source === SOURCE_LANG ? '.md' : `.${source}.md`;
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

export const PROMPT_STRINGS = {
	...generatedPrompt,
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
		styleHeading: '## 视觉风格（由用户选定）',
		part: (n, title) => `# 第${n}部分：${title}`,
		sourceLine: (route, sources) =>
			`由 byeskills.com${route} 综合自 ${sources.map((s) => `${s.repo}（${s.license}）`).join('、')}。`,
		originalLine: (route) => `由 byeskills.com${route} 原创。`
	},
	fr: {
		effectsHeading: '## Effets à inclure',
		stackHeading: '## Stack technique',
		styleHeading: '## Style visuel (choisi par l’utilisateur)',
		part: (n, title) => `# Partie ${n}\u00a0: ${title}`,
		sourceLine: (route, sources) =>
			`Synthétisé sur byeskills.com${route} à partir de ${sources.map((s) => `${s.repo} (${s.license})`).join(', ')}.`,
		originalLine: (route) => `Rédigé par byeskills.com${route} (original).`
	}
} as Record<PromptLang, PromptStrings>;

/** Load fixed prompt-only copy together with the selected language’s content. */
export async function loadPromptStrings(): Promise<void> {
	Object.assign(PROMPT_STRINGS, (await import('./prompt-only-strings')).PROMPT_ONLY_STRINGS);
}

/**
 * Prompt language for a page: the user's explicit choice if it is a known language,
 * otherwise the UI language (B24).
 */
export function promptLanguage(uiLang: Lang, chosen: unknown): PromptLang {
	return isPromptLang(chosen) ? chosen : uiLang;
}
