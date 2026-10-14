/** Design module data (data/design/*.json), typed. Pure data; no DOM. */
import bansJson from '../../generated/design/bans.json';
import colorJson from '../../generated/design/color.json';
import compatJson from '../../generated/design/compat.json';
import contentJson from '../../generated/design/content.json';
import familiesJson from '../../generated/design/families.json';
import layoutsJson from '../../generated/design/layouts.json';
import motionJson from '../../generated/design/motion.json';
import palettesJson from '../../generated/design/palettes.json';
import shapesJson from '../../generated/design/shapes.json';
import stylesJson from '../../generated/design/styles.json';
import temperamentJson from '../../generated/design/temperament.json';
import voicesJson from '../../generated/design/voices.json';

export const AXES = temperamentJson.axes.map((a) => a.id) as Axis[];
export type Axis =
	'luminance' | 'nature' | 'fidelity' | 'intensity' | 'maturity' | 'boldness' | 'sweetness' | 'era';
export type Vector = Record<Axis, number>;

export interface Style {
	id: string;
	family: string;
	name: { zh: string; en: string; fr?: string };
	tags: string[];
	temperament: Vector;
	temperamentStatus: string;
	prompt: string;
	avoid: string;
	note: string | null;
	method: string;
	regions: string[];
	breadth: 'general' | 'niche';
	stimulus: boolean;
	batch: number | null;
	copyVoice?: boolean;
}

export interface Scheme {
	id: string;
	zh: string;
	en: string;
	kind: 'full' | 'limited' | 'source';
	rule: string;
	affinity?: Partial<Vector>;
	always?: boolean;
}

export interface CuratedPalette {
	id: string;
	category: string;
	name: { zh: string; en: string };
	colors: { ground: string; panel: string; text: string; primary: string; secondary: string };
	mode: 'light' | 'dark';
	tone: string;
	scheme: string;
	primaryHue: number;
	regions: string[];
}

export interface Voice {
	id: string;
	name: { zh: string; en: string };
	energy: number;
	latin: { display: string; body: string };
	cjk: { display: string; body: string };
}

export interface Shape {
	id: string;
	zh: string;
	radius: string;
	border: string;
	shadow: string;
	surface: string;
	affinity: Partial<Vector>;
	winsBack?: string[];
	note?: string;
}

export const DATA = {
	styles: stylesJson as unknown as Style[],
	families: familiesJson as { id: string; name: { zh: string; en: string } }[],
	color: colorJson as unknown as {
		schemes: Scheme[];
		tones: {
			id: string;
			zh: string;
			en: string;
			L: [number, number];
			C: [number, number] | string;
			energy: number;
		}[];
		hues: { id: string; h: number; zh: string; en: string }[];
		neutrals: {
			id: string;
			zh: string;
			en: string;
			hue?: [number, number] | string;
			C: [number, number] | number;
		}[];
		substrates: { id: string; zh: string; hex: string; default?: boolean }[];
		inks: { id: string; zh: string; hex: string; lightInk?: boolean }[];
		inkPairs: { id: string; zh: string; inks: string[]; lightInkIndex?: number }[];
		inkTrios: { id: string; zh: string; inks: string[] }[];
		finishes: { id: string; zh: string; en: string; css: string; default?: boolean }[];
	},
	palettes: palettesJson as unknown as {
		categories: { id: string; name: { zh: string; en: string } }[];
		palettes: CuratedPalette[];
	},
	voices: voicesJson as unknown as { voices: Voice[]; mono: { latin: string; cjk: string } },
	compat: compatJson as unknown as {
		voices: string[];
		families: Record<string, Record<string, number>>;
		temperamentAdjust: {
			when: string;
			add?: Record<string, number>;
			subtract?: Record<string, number>;
		}[];
		overrides: Record<string, Record<string, number>>;
	},
	layouts: layoutsJson as unknown as {
		formats: { id: string; zh: string; size: [number, number]; elements: string }[];
		layouts: { id: string; zh: string; variance: number; structure: string }[];
		density: {
			id: string;
			zh: string;
			dial: number;
			spacing: number;
			listItems: number;
			titleBodyRatio: number;
		}[];
	},
	shapes: shapesJson as unknown as Shape[],
	motion: motionJson as unknown as {
		personalities: { id: string; zh: string; energy: number; spec: string }[];
		signatureTechniques: { id: string; zh: string; card: string }[];
		reducedMotion: string;
	},
	bans: bansJson as unknown as {
		base: { id: string; zh: string; whenWonBack?: string }[];
		hard: { id: string; zh: string }[];
		conditional: {
			id: string;
			zh: string;
			voidWhen?: string;
			rewrite?: string;
			default?: string;
			alwaysApply?: string;
		}[];
		svgQualityGate: { why: string; mustRender: string; checks: string[]; onFail: string };
		winsBackExamples: Record<string, string[]>;
		excluded: string[];
	},
	content: contentJson as unknown as { sets: Record<string, unknown>[] }
};

export const styleById = new Map(DATA.styles.map((s) => [s.id, s]));
