/**
 * Design module data checks (design SPEC section 15 "数据校验"): unique ids, existing
 * references, stimulus plan ↔ catalogue, fragment pairs. Fragment content checks
 * (headings, lengths) grow with the fragments in M2.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { iso31661 } from 'iso-3166';
import { readJson, type RecipeEntry } from './data';
import { checkFragment, loadFragments } from './fragments';
import { checkKeywords } from './keywords';
import { AUTHORED_LANGS as LANGS, AUTHORED_PROMPT_LANGS, SOURCE_LANG } from '../../src/core/i18n';
import { analyze, tagSignature } from '../../src/core/template';
import { readBody } from './content';
import type { Issue, ValidateOptions } from './validate';

interface Style {
	id: string;
	family: string;
	name: { zh: string; en: string };
	tags?: string[];
	temperament: Record<string, number>;
	temperamentStatus: string;
	method: string;
	regions: string[];
	breadth: string;
	stimulus: boolean;
	batch: number | null;
	copyVoice?: boolean;
}
interface PlanItem {
	id: string;
	style: string;
	theme: string;
	batch: number;
	method: string;
	file: string;
}
interface Named {
	id: string;
}

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const HEX = /^#[0-9A-Fa-f]{6}$/;
const TEMPERAMENT_STATUS = ['draft-from-tags', 'draft-scored', 'reviewed'];
const METHODS = ['image', 'image+pixelate', 'code'];
const PALETTE_ROLES = ['ground', 'panel', 'text', 'primary', 'secondary'];

function duplicates(ids: string[]): string[] {
	const seen = new Set<string>();
	return [...new Set(ids.filter((id) => (seen.has(id) ? true : (seen.add(id), false))))];
}

export function validateDesign(root: string, opts: ValidateOptions = {}): Issue[] {
	const issues: Issue[] = [];
	const err = (where: string, message: string) => issues.push({ level: 'error', where, message });
	const d = (f: string) => `data/design/${f}`;
	const j = <T>(f: string) => readJson<T>(d(f), root);

	const axes = j<{ axes: Named[] }>('temperament.json').axes.map((a) => a.id);
	// Tag id (`<axis>-<pole>`, e.g. era-nostalgic) → [axis, sign]: a tag must name a pole the
	// style's temperament leans to.
	const poleOfTag = new Map<string, [string, number]>();
	for (const a of j<{ axes: { id: string; poles: { value: number; en: string }[] }[] }>(
		'temperament.json'
	).axes)
		for (const p of a.poles) poleOfTag.set(`${a.id}-${p.en}`, [a.id, Math.sign(p.value)]);
	const families = j<Named[]>('families.json').map((f) => f.id);
	const styles = j<Style[]>('styles.json');
	const styleById = new Map(styles.map((s) => [s.id, s]));
	const iso = new Set(iso31661.map((c) => c.alpha2));
	const checkAffinity = (where: string, affinity: Record<string, number> | null | undefined) => {
		for (const [k, v] of Object.entries(affinity ?? {})) {
			if (!axes.includes(k)) err(where, `affinity uses unknown axis ${k}`);
			if (typeof v !== 'number' || v < -2 || v > 2)
				err(where, `affinity ${k} must be within -2..2`);
		}
	};

	for (const id of duplicates(families)) err(d('families.json'), `duplicate id ${id}`);
	for (const id of duplicates(styles.map((s) => s.id))) err(d('styles.json'), `duplicate id ${id}`);
	for (const s of styles) {
		const w = `${d('styles.json')} ${s.id}`;
		if (!SLUG.test(s.id)) err(w, 'id must be kebab-case');
		if (!families.includes(s.family)) err(w, `unknown family ${s.family}`);
		if (!s.name?.zh || !s.name?.en) err(w, 'name needs zh and en');
		const keys = Object.keys(s.temperament ?? {});
		if (keys.length !== axes.length || axes.some((a) => !keys.includes(a))) {
			err(w, `temperament must have exactly the axes ${axes.join(', ')}`);
		}
		for (const [k, v] of Object.entries(s.temperament ?? {})) {
			if (typeof v !== 'number' || v < -2 || v > 2) err(w, `temperament ${k} must be within -2..2`);
		}
		for (const tag of s.tags ?? []) {
			const pole = poleOfTag.get(tag);
			if (!pole) err(w, `unknown tag ${tag}`);
			else if ((s.temperament?.[pole[0]] ?? 0) * pole[1] < 1)
				err(w, `tag ${tag} disagrees with temperament ${pole[0]}=${s.temperament?.[pole[0]]}`);
		}
		if (!TEMPERAMENT_STATUS.includes(s.temperamentStatus))
			err(w, `unknown temperamentStatus ${s.temperamentStatus}`);
		if (!METHODS.includes(s.method)) err(w, `unknown method ${s.method}`);
		if (s.breadth !== 'general' && s.breadth !== 'niche') err(w, `unknown breadth ${s.breadth}`);
		for (const r of s.regions)
			if (!iso.has(r)) err(w, `region ${r} is not an ISO 3166-1 alpha-2 code`);
		if (s.stimulus && !(Number.isInteger(s.batch) && s.batch! >= 1))
			err(w, 'stimulus styles need a batch number');
		if (!s.stimulus && s.batch !== null) err(w, 'styles without stimulus images have batch null');
	}

	// Stimulus plan ↔ catalogue (IMAGES.md, design SPEC 3.2).
	const themes = j<{ themes: Named[] }>('themes.json').themes.map((t) => t.id);
	const plan = readJson<PlanItem[]>('stimuli/plan.json', root);
	for (const id of duplicates(plan.map((p) => p.id)))
		err('stimuli/plan.json', `duplicate id ${id}`);
	for (const p of plan) {
		const w = `stimuli/plan.json ${p.id}`;
		const s = styleById.get(p.style);
		if (p.id !== `${p.style}--${p.theme}`) err(w, 'id must be <style>--<theme>');
		if (!themes.includes(p.theme)) err(w, `unknown theme ${p.theme}`);
		if (!s) err(w, `unknown style ${p.style}`);
		else {
			if (!s.stimulus) err(w, `style ${p.style} is not marked stimulus: true`);
			if (s.batch !== p.batch) err(w, `batch ${p.batch} differs from the style's batch ${s.batch}`);
			if (s.method !== p.method)
				err(w, `method ${p.method} differs from the style's method ${s.method}`);
		}
		if (p.file !== `public/design/stimuli/img/${p.id}.webp`)
			err(w, 'file must be public/design/stimuli/img/<id>.webp');
	}
	const planned = new Set(plan.map((p) => p.id));
	for (const s of styles.filter((x) => x.stimulus)) {
		for (const t of themes) {
			if (!planned.has(`${s.id}--${t}`)) err(`stimuli/plan.json`, `missing ${s.id}--${t}`);
		}
	}

	// Palettes.
	const pal = j<{
		categories: Named[];
		palettes: (Named & { category: string; colors: Record<string, string>; regions: string[] })[];
	}>('palettes.json');
	const categories = pal.categories.map((c) => c.id);
	for (const id of duplicates(pal.palettes.map((p) => p.id)))
		err(d('palettes.json'), `duplicate id ${id}`);
	for (const p of pal.palettes) {
		const w = `${d('palettes.json')} ${p.id}`;
		if (!categories.includes(p.category)) err(w, `unknown category ${p.category}`);
		for (const role of PALETTE_ROLES)
			if (!HEX.test(p.colors?.[role] ?? '')) err(w, `colors.${role} must be #RRGGBB`);
		for (const r of p.regions ?? [])
			if (!iso.has(r)) err(w, `region ${r} is not an ISO 3166-1 alpha-2 code`);
	}

	// Voices, compat, bans, schemes, shapes.
	const voices = j<{ voices: Named[] }>('voices.json').voices.map((v) => v.id);
	const compat = j<{
		voices: string[];
		families: Record<string, Record<string, number>>;
		overrides: Record<string, Record<string, number>>;
	}>('compat.json');
	if (JSON.stringify(compat.voices) !== JSON.stringify(voices))
		err(d('compat.json'), 'voices must match voices.json in order');
	for (const [f, row] of Object.entries(compat.families)) {
		if (!families.includes(f)) err(d('compat.json'), `unknown family ${f}`);
		for (const v of Object.keys(row))
			if (!voices.includes(v)) err(d('compat.json'), `${f}: unknown voice ${v}`);
	}
	for (const f of families)
		if (!(f in compat.families)) err(d('compat.json'), `family ${f} has no row`);
	for (const [s, row] of Object.entries(compat.overrides)) {
		if (!styleById.has(s)) err(d('compat.json'), `override for unknown style ${s}`);
		for (const v of Object.keys(row))
			if (!voices.includes(v)) err(d('compat.json'), `${s}: unknown voice ${v}`);
	}

	const bans = j<{
		base: Named[];
		hard: Named[];
		conditional: Named[];
		winsBackExamples: Record<string, string[]>;
	}>('bans.json');
	const winnable = new Set([...bans.base, ...bans.conditional].map((b) => b.id));
	const hard = new Set(bans.hard.map((b) => b.id));
	for (const id of duplicates([...bans.base, ...bans.hard, ...bans.conditional].map((b) => b.id))) {
		err(d('bans.json'), `duplicate id ${id}`);
	}
	for (const [s, ids] of Object.entries(bans.winsBackExamples)) {
		if (!styleById.has(s)) err(d('bans.json'), `winsBackExamples: unknown style ${s}`);
		for (const id of ids) {
			if (hard.has(id))
				err(d('bans.json'), `winsBackExamples.${s}: ${id} is a hard ban and cannot be won back`);
			else if (!winnable.has(id)) err(d('bans.json'), `winsBackExamples.${s}: unknown ban ${id}`);
		}
	}

	const color = j<
		{ schemes: (Named & { affinity?: Record<string, number> })[] } & Record<
			'tones' | 'hues' | 'neutrals' | 'substrates' | 'inks' | 'inkPairs' | 'inkTrios' | 'finishes',
			Named[]
		>
	>('color.json');
	for (const s of color.schemes) checkAffinity(`${d('color.json')} scheme ${s.id}`, s.affinity);
	for (const s of j<(Named & { affinity?: Record<string, number> })[]>('shapes.json')) {
		checkAffinity(`${d('shapes.json')} ${s.id}`, s.affinity);
	}
	for (const r of readJson<RecipeEntry[]>('data/recipes.json', root)) {
		checkAffinity(`data/recipes.json ${r.id}`, r.affinity);
	}
	const cards = new Set(readJson<Named[]>('data/cards.json', root).map((c) => c.id));
	for (const t of j<{ signatureTechniques: (Named & { card: string })[] }>('motion.json')
		.signatureTechniques) {
		if (!cards.has(t.card))
			err(d('motion.json'), `signature technique ${t.id} links unknown card ${t.card}`);
	}

	// Coverage lists point at real styles.
	for (const list of ['art-movements', 'literary-movements', 'professions']) {
		for (const item of j<{ id: string | null; en: string }[]>(`coverage/${list}.json`)) {
			if (item.id !== null && !styleById.has(item.id)) {
				err(d(`coverage/${list}.json`), `${item.en}: unknown style ${item.id}`);
			}
		}
	}

	// Taste-test presets share /design/<slug> with design cards (design SPEC 12).
	for (const preset of ['web', 'app', 'slides', 'poster', 'doc', 'styles', 'palettes', 'stimuli'])
		if (cards.has(preset))
			err('data/cards.json', `card id "${preset}" collides with /design/${preset}`);

	// Concept-brief word lists (SPEC section 7): at least 60 per list, every language, techniques
	// match the signature techniques the showcase card offers.
	const brief = readJson<Record<string, unknown>>('data/brief-words.json', root);
	for (const list of ['worlds', 'eras', 'purposes', 'signatures']) {
		const items = (brief[list] ?? []) as Record<string, string>[];
		if (items.length < 60)
			err('data/brief-words.json', `${list}: ${items.length} entries, need 60`);
		for (const dup of duplicates(items.map((x) => x.en ?? '')))
			err('data/brief-words.json', `${list}: duplicate "${dup}"`);
		items.forEach((x, i) => {
			for (const lang of LANGS)
				if (!x[lang]?.trim()) err('data/brief-words.json', `${list}[${i}]: no ${lang}`);
		});
	}
	const techniques = j<{ signatureTechniques: Named[] }>('motion.json').signatureTechniques.map(
		(t) => t.id
	);
	if (JSON.stringify(brief.techniques) !== JSON.stringify(techniques))
		err('data/brief-words.json', `techniques must be ${techniques.join(', ')}`);

	// Display names (names.json): every item of each list, in every language (B24).
	const names = j<{ names: Record<string, Record<string, Record<string, string>>> }>(
		'names.json'
	).names;
	const lists: Record<string, string[]> = {
		tone: color.tones.map((x) => x.id),
		hue: color.hues.map((x) => x.id),
		neutral: color.neutrals.map((x) => x.id),
		substrate: color.substrates.map((x) => x.id),
		ink: color.inks.map((x) => x.id),
		inkPair: color.inkPairs.map((x) => x.id),
		inkTrio: color.inkTrios.map((x) => x.id),
		finish: color.finishes.map((x) => x.id),
		family: families,
		paletteCategory: j<{ categories: Named[] }>('palettes.json').categories.map((x) => x.id),
		voice: j<{ voices: Named[] }>('voices.json').voices.map((x) => x.id)
	};
	for (const [list, ids] of Object.entries(lists))
		for (const id of ids)
			for (const lang of LANGS)
				if (!names[list]?.[id]?.[lang]?.trim())
					err(d('names.json'), `${list} ${id}: no ${lang} name`);

	// Quiz copy (content.json): every text field in every language.
	type Copy = Record<string, unknown>;
	for (const set of j<{ sets: Copy[] }>('content.json').sets)
		for (const key of [
			'name',
			'brand',
			'title',
			'subtitle',
			'buttons',
			'nav',
			'card',
			'list',
			'listMeta',
			'poster',
			'footer',
			'doc'
		])
			for (const lang of LANGS)
				if (!(set[key] as Copy | undefined)?.[lang])
					err(d('content.json'), `${String(set.id)}.${key}: no ${lang} text`);

	checkFragments(root, issues, styleById, opts);
	// Every catalogue style has a fragment in every language (M7; B24: no silent English fallback).
	for (const s of styles)
		for (const lang of LANGS)
			if (!existsSync(join(root, 'data/design/fragments', lang, 'style', `${s.id}.md`)))
				issues.push({
					level: 'error',
					where: `data/design/fragments/${lang}/style/${s.id}.md`,
					message: 'missing fragment for a catalogue style'
				});
	checkKeywords(
		root,
		styles.map((s) => s.id),
		[...poleOfTag.keys()],
		err
	);
	return issues;
}

/** Fragment files: language parity, id/dimension, required sections, lengths (FRAGMENTS.md). */
function checkFragments(
	root: string,
	issues: Issue[],
	styleById: Map<string, Style>,
	opts: ValidateOptions
): void {
	const base = join(root, 'data/design/fragments');
	if (!existsSync(base)) return;
	const all = new Map(
		[...loadFragments(root)].filter(([, f]) =>
			(AUTHORED_PROMPT_LANGS as readonly string[]).includes(f.lang)
		)
	);
	const keysByLang = new Map<string, Set<string>>();
	for (const key of all.keys()) {
		const [lang, ...rest] = key.split('/');
		const set = keysByLang.get(lang!) ?? new Set<string>();
		set.add(rest.join('/'));
		keysByLang.set(lang!, set);
	}
	const union = new Set([...keysByLang.values()].flatMap((s) => [...s]));
	for (const lang of AUTHORED_PROMPT_LANGS) {
		const have = keysByLang.get(lang) ?? new Set<string>();
		for (const k of union) {
			if (!have.has(k) && (opts.release || (LANGS as readonly string[]).includes(lang)))
				issues.push({
					level: opts.release ? 'error' : 'warn',
					where: `data/design/fragments/${lang}/${k}.md`,
					message: 'missing translation'
				});
		}
	}
	const bans = readJson<{ base: Named[]; hard: Named[]; conditional: Named[] }>(
		'data/design/bans.json',
		root
	);
	const winnable = new Set([...bans.base, ...bans.conditional].map((b) => b.id));
	const hard = new Set(bans.hard.map((b) => b.id));
	for (const [key, f] of all) {
		const [, dim, id] = key.split('/') as [string, string, string];
		const where = `data/design/fragments/${key}.md`;
		if (f.id !== id) issues.push({ level: 'error', where, message: 'id must match the file name' });
		if (f.dimension !== dim)
			issues.push({ level: 'error', where, message: `dimension must be ${dim}` });
		const body = readBody(join(root, where));
		const parsed = analyze(body);
		for (const e of parsed.errors)
			issues.push({ level: 'error', where, message: `template ${e.message}` });
		if (f.lang !== SOURCE_LANG) {
			const sourcePath = join(base, SOURCE_LANG, dim, `${id}.md`);
			if (
				existsSync(sourcePath) &&
				JSON.stringify(tagSignature(parsed.tags)) !==
					JSON.stringify(tagSignature(analyze(readBody(sourcePath)).tags))
			)
				issues.push({
					level: 'error',
					where,
					message: 'template tags differ from the source fragment'
				});
		}
		const style = dim === 'style' ? styleById.get(id) : undefined;
		if (dim === 'style' && !style)
			issues.push({ level: 'error', where, message: 'no such style in styles.json' });
		for (const i of checkFragment(where, f, {
			copyVoice: Boolean(style?.copyVoice),
			profession: style?.family === 'profession',
			winnable,
			hard
		}))
			issues.push(i);
	}
}
