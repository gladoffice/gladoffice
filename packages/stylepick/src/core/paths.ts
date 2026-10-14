/** Language-prefixed site paths (SPEC section 2): English at the root, others under /<lang>. */
import { LANGS, ROUTE_PREFIX, SOURCE_LANG, type Lang } from '../core/i18n';

/** `path` is the English path, starting with "/". */
export function href(lang: Lang, path: string): string {
	const prefix = ROUTE_PREFIX[lang];
	if (path === '/') return prefix || '/';
	return prefix + path;
}

/** The language a URL param stands for; absent means the source language. */
export function langFromParam(param: string | undefined): Lang {
	return LANGS.find((l) => ROUTE_PREFIX[l] === '/' + param) ?? SOURCE_LANG;
}

/** The same page in every language, for the switcher. */
export function alternates(path: string): { lang: Lang; href: string }[] {
	return LANGS.map((lang) => ({ lang, href: href(lang, path) }));
}

/** Strip the language prefix from a pathname, giving the English path. */
export function basePath(pathname: string): string {
	for (const lang of LANGS) {
		const p = ROUTE_PREFIX[lang];
		if (!p) continue;
		if (pathname === p || pathname === p + '/') return '/';
		if (pathname.startsWith(p + '/')) return pathname.slice(p.length);
	}
	return pathname;
}

/** Route parameter for a language; ids and URL prefixes need not have the same case. */
export function langParam(lang: Lang): string | undefined {
	return ROUTE_PREFIX[lang].slice(1) || undefined;
}
