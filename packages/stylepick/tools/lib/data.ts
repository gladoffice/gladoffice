import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Lang } from '../../src/core/i18n';

/** One string per language in LANGS (src/core/i18n.ts). */
export type Bilingual = Record<Lang, string>;

export interface SourceRef {
	repo: string;
	name: string;
	path: string;
	license: string;
	used_for?: string;
	kind?: string;
}

export type Requirement = 'chat' | 'shell' | 'tool';
export type Status = 'planned' | 'draft' | 'reviewed' | 'approved';

export interface CardEntry {
	id: string;
	module: string;
	route: string;
	title: Bilingual;
	requirement: Requirement;
	stackPicker: string | null;
	sources: SourceRef[];
	candidateCount: number;
	owner: string;
	reviewer: string;
	status: Status;
	original: boolean;
	kind: string | null;
}

export interface ModuleEntry {
	id: string;
	title: Bilingual;
}

export interface StackEntry {
	id: string;
	kind: 'language' | 'framework';
	groups: string[];
	title: Bilingual;
	requires: string | string[] | null;
	sources: SourceRef[];
	original: boolean;
	status: Status;
}

export interface StacksFile {
	defaults: Record<string, string | null>;
	stacks: StackEntry[];
}

export interface RecipeEntry {
	id: string;
	technique: string;
	signatures: string[];
	perfWeight: 'light' | 'medium' | 'heavy';
	title: Bilingual;
	affinity: Record<string, number> | null;
	conflictsWith: string[];
	sources: SourceRef[];
	original: boolean;
	status: Status;
}

export interface SourceRepo {
	repo: string;
	url: string;
	commit: string;
	licenses: string[];
	licenseEvidence: string;
	hasNoticeFile: boolean;
	copyrightHolder: string | null;
	pathLicenses: Record<string, string>;
	paths: string[];
}

export interface PoolEntry {
	name: string;
	path: string;
	license: string;
	repo: string;
	possibleCopyOf?: string;
}

/** SPEC section 8 and DECISIONS B5. */
export const LICENSE_ALLOWLIST = [
	'MIT',
	'Apache-2.0',
	'BSD-2-Clause',
	'BSD-3-Clause',
	'ISC',
	'CC0-1.0'
] as const;

export const ROOT = join(import.meta.dirname, '../..');

export function readJson<T>(rel: string, root = ROOT): T {
	return JSON.parse(readFileSync(join(root, rel), 'utf8')) as T;
}

/**
 * Serialise in the format the data files already use (Python `json.dumps(indent=1,
 * ensure_ascii=False)`, keeping or omitting the final newline as the file does). Refuses to write if that format would
 * not round-trip the current file byte for byte.
 */
export function writeJsonPreservingFormat(rel: string, value: unknown, root = ROOT): void {
	const path = join(root, rel);
	const raw = readFileSync(path, 'utf8');
	const eol = raw.endsWith('\n') ? '\n' : '';
	const format = (v: unknown) => JSON.stringify(v, null, 1) + eol;
	if (format(JSON.parse(raw)) !== raw) {
		throw new Error(`${rel}: existing formatting does not round-trip; refusing to rewrite it`);
	}
	writeFileSync(path, format(value));
}

export interface Dataset {
	root: string;
	cards: CardEntry[];
	modules: ModuleEntry[];
	stacks: StacksFile;
	recipes: RecipeEntry[];
	sources: SourceRepo[];
	pool: PoolEntry[];
}

export function loadDataset(root = ROOT): Dataset {
	return {
		root,
		cards: readJson<CardEntry[]>('data/cards.json', root),
		modules: readJson<ModuleEntry[]>('data/modules.json', root),
		stacks: readJson<StacksFile>('data/stacks.json', root),
		recipes: readJson<RecipeEntry[]>('data/recipes.json', root),
		sources: readJson<SourceRepo[]>('data/sources.json', root),
		pool: readJson<PoolEntry[]>('data/candidate-pool.json', root)
	};
}

export const contentPath = {
	card: (root: string, module: string, id: string, suffix = '.md') =>
		join(root, 'content/cards', module, id + suffix),
	stack: (root: string, id: string, suffix = '.md') => join(root, 'content/stacks', id + suffix),
	recipe: (root: string, id: string, suffix = '.md') => join(root, 'content/recipes', id + suffix)
};

export { existsSync };
