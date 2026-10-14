import { headings as generatedStrings } from '../../generated/strings';
/**
 * Prompt fragments (docs/handoff/design/FRAGMENTS.md): data/design/fragments/<lang>/<dimension>/<id>.md,
 * compiled at build time into this shape. The compiler only concatenates fragments; it never
 * rewrites them.
 */
import type { Lang } from '../../core/i18n';

export type FragmentDimension =
	| 'style'
	| 'temperament'
	| 'scheme'
	| 'tone'
	| 'finish'
	| 'voice'
	| 'layout'
	| 'density'
	| 'shape'
	| 'motion'
	| 'base';

export type SectionKey =
	| 'how'
	| 'texture'
	| 'accent'
	| 'avoid'
	| 'prompt'
	| 'code'
	| 'copyVoice'
	| 'beyond'
	| 'howToUse'
	| 'tone'
	| 'composition'
	| 'must'
	| 'defaults';

export interface Fragment {
	id: string;
	dimension: FragmentDimension;
	lang: Lang;
	name: string;
	summary: string;
	swatch?: string[];
	winsBack?: string[];
	finish?: string[];
	tier?: 'full' | 'short';
	/** Sections in file order, keyed by their canonical name. */
	sections: { key: SectionKey; heading: string; body: string }[];
}

/** The fixed second-level headings per language (FRAGMENTS.md section 2). */
export const HEADINGS: Record<Lang, Record<SectionKey, string>> = {
	...generatedStrings,
	en: {
		how: 'How it works',
		texture: 'Texture and composition',
		accent: 'As an accent',
		avoid: 'Avoid',
		prompt: 'Image prompt template',
		code: 'Code notes',
		copyVoice: 'Copy voice',
		beyond: 'Beyond the convention',
		howToUse: 'How to use',
		tone: 'Tone and light',
		composition: 'Composition',
		must: 'Must',
		defaults: 'Defaults'
	},
	zh: {
		how: '做法',
		texture: '质感与构图',
		accent: '作为点缀时',
		avoid: '避免',
		prompt: '生图提示词模板',
		code: '代码实现提示',
		copyVoice: '文案口吻',
		beyond: '不落俗套的做法',
		howToUse: '怎么用',
		tone: '语气与光线',
		composition: '构图',
		must: '必须',
		defaults: '默认倾向'
	},
	fr: {
		how: 'Technique',
		texture: 'Matière et composition',
		accent: 'En appoint',
		avoid: 'À éviter',
		prompt: 'Modèle de prompt d’image',
		code: 'Notes pour le code',
		copyVoice: 'Ton des textes',
		beyond: 'Au-delà des codes',
		howToUse: 'Mode d’emploi',
		tone: 'Ton et lumière',
		composition: 'Composition',
		must: 'Obligatoire',
		defaults: 'Par défaut'
	}
};

/** Required sections per kind of fragment, in order. */
export function requiredSections(
	f: Pick<Fragment, 'dimension' | 'tier'> & { copyVoice?: boolean; profession?: boolean }
): SectionKey[] {
	switch (f.dimension) {
		case 'style': {
			const base: SectionKey[] =
				f.tier === 'full'
					? ['how', 'texture', 'accent', 'avoid', 'prompt', 'code']
					: ['how', 'accent', 'avoid', 'prompt'];
			if (f.copyVoice) base.push('copyVoice');
			if (f.profession) base.push('beyond');
			return base;
		}
		case 'temperament':
			return ['tone', 'composition', 'copyVoice'];
		case 'base':
			return ['must', 'defaults'];
		default:
			return ['howToUse', 'avoid'];
	}
}

/** Pole ids used as temperament fragment names: `<axis>-<pole>`. */
export const POLES: Record<string, [negative: string, positive: string]> = {
	luminance: ['dark', 'light'],
	nature: ['natural', 'artificial'],
	fidelity: ['realistic', 'distorted'],
	intensity: ['restrained', 'exaggerated'],
	maturity: ['mature', 'childlike'],
	boldness: ['gentle', 'bold'],
	sweetness: ['sweet', 'grotesque'],
	era: ['nostalgic', 'futuristic']
};

export type FragmentLookup = (
	lang: Lang,
	dimension: FragmentDimension,
	id: string
) => Fragment | null;

export function section(f: Fragment | null | undefined, key: SectionKey): string | null {
	return f?.sections.find((s) => s.key === key)?.body ?? null;
}
