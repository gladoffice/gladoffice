import { compiler as generatedStrings } from '../../generated/strings';
/** Fixed text the design compiler writes into STYLE.md and DESIGN.md, in every language. */
import type { Lang } from '../../core/i18n';

export interface CompilerStrings {
	title: string;
	sections: {
		direction: string;
		temperament: string;
		imagery: string;
		color: string;
		type: string;
		layout: string;
		components: string;
		motion: string;
		copy: string;
		industry: string;
		baseline: string;
		bans: string;
		refs: string;
		free: string;
		note: string;
		stack: string;
	};
	chosenByUser: string;
	accent: (name: string) => string;
	accentLead: string;
	mediumRule: string;
	svgAllowed: string;
	svgDefault: string;
	imagePrompt: string;
	defaultMode: (mode: 'light' | 'dark') => string;
	lightSet: string;
	darkSet: string;
	roleNames: Record<'ground' | 'panel' | 'ink' | 'ink2' | 'accent' | 'accent2', string>;
	tableHead: [string, string, string, string];
	contrastHead: [string, string, string];
	limitedRoles: string;
	finishes: string;
	semantic: string;
	semanticNames: Record<'success' | 'warning' | 'error' | 'info', string>;
	charts: string;
	categorical: string;
	sequential: string;
	diverging: string;
	cvdOk: string;
	cvdWarn: (kind: string, pairs: string) => string;
	cvdNames: Record<'protan' | 'deutan' | 'tritan', string>;
	families: string;
	display: string;
	body: string;
	mono: string;
	cjk: string;
	scale: (ratio: number) => string;
	secondaryVoice: (name: string) => string;
	spacing: string;
	dials: (v: number, d: number, e: number) => string;
	signature: (name: string, card: string) => string;
	showcaseCard: string;
	recipes: string;
	reducedMotion: string;
	industryLead: string;
	must: string;
	defaults: string;
	defaultsLead: string;
	excluded: string;
	colorBanNote: string;
	refsLead: string;
	freeLead: (dims: string) => string;
	noNote: string;
	dimNames: Record<string, string>;
	stackLead: string;
	nothingChosen: string;
	mix: (a: string, b: string) => string;
	poles: (x: string) => string;
	layoutDensity: (layout: string, density: string) => string;
	/** Ends a bold lead-in name; separates sentences. */
	stop: string;
	space: string;
	avoidLabel: string;
	score: (v: string) => string;
	join: string;
	clauseJoin: string;
	end: string;
}

export const STRINGS: Record<Lang, CompilerStrings> = {
	...generatedStrings,
	en: {
		title: 'Visual style',
		sections: {
			direction: 'Direction',
			temperament: 'Temperament',
			imagery: 'Imagery and illustration',
			color: 'Colour',
			type: 'Typography',
			layout: 'Layout and spacing',
			components: 'Components and materials',
			motion: 'Motion',
			copy: 'Copy voice',
			industry: 'Industry conventions',
			baseline: 'Baseline rules',
			bans: 'Do not use',
			refs: 'Reference images',
			free: 'Left to you',
			note: 'In the user’s words',
			stack: 'Stack'
		},
		chosenByUser:
			'The user chose this style themselves. Do not pick a different visual world, and do not rewrite it toward your own taste.',
		accent: (name) => `Accent style: ${name}`,
		accentLead: 'Borrow only this from the accent style:',
		mediumRule:
			'Images must use the chosen style’s medium and technique. Use photographs only when the style itself is photography; do not drift toward realistic, corporate imagery because the project is commercial.',
		svgAllowed: 'This style may use SVG illustration, but every SVG must pass this check:',
		svgDefault: 'Do not draw illustrations in SVG; use raster images in the chosen style.',
		imagePrompt: 'Image prompt template (replace {subject}):',
		defaultMode: (mode) => `Default mode: ${mode === 'light' ? 'light' : 'dark'}. Ship both sets.`,
		lightSet: 'Light',
		darkSet: 'Dark',
		roleNames: {
			ground: 'Ground',
			panel: 'Panel',
			ink: 'Text',
			ink2: 'Secondary text',
			accent: 'Accent',
			accent2: 'Second accent'
		},
		tableHead: ['Role', 'Hex', 'OKLCH', 'Use'],
		contrastHead: ['Pair', 'Light', 'Dark'],
		limitedRoles:
			'Ink roles: the main ink carries illustration and headings; the second ink only marks dates, notes or one chosen object. Paper always shows; overlaps use multiply.',
		finishes: 'Finish',
		semantic: 'Status colours',
		semanticNames: { success: 'Success', warning: 'Warning', error: 'Error', info: 'Info' },
		charts: 'Chart colours',
		categorical: 'Categorical',
		sequential: 'Sequential',
		diverging: 'Diverging',
		cvdOk:
			'Colour-vision check: neighbouring categorical colours stay distinct for protanopia, deuteranopia and tritanopia.',
		cvdWarn: (kind, pairs) =>
			`Colour-vision check: for ${kind}, categorical colours ${pairs} are too close; add labels or patterns.`,
		cvdNames: { protan: 'protanopia', deutan: 'deuteranopia', tritan: 'tritanopia' },
		families: 'Families',
		display: 'Display',
		body: 'Body',
		mono: 'Code and data only',
		cjk: 'Chinese pairing',
		scale: (r) => `Type scale (base 16 px, ratio ${r}):`,
		secondaryVoice: (name) => `A little of ${name} may appear in one supporting role.`,
		spacing: 'Spacing steps (px):',
		dials: (v, d, e) =>
			`Dials: variance ${v}/10, density ${d}/10, energy ${e}/10. Use these values; do not re-derive them.`,
		signature: (name, card) =>
			`Signature technique: ${name}. Card: https://byeskills.com/design/${card}`,
		showcaseCard: 'Full method for a showcase page: https://byeskills.com/design/showcase-site',
		recipes: 'Suggested effects:',
		reducedMotion:
			'Under prefers-reduced-motion, keep only opacity changes; a signature element becomes a designed still frame.',
		industryLead: 'Know the convention first, then decide what to keep and what to break.',
		must: 'Must',
		defaults: 'Defaults',
		defaultsLead: 'Where any of these conflict with the style chosen above, the chosen style wins.',
		excluded: 'Never, whatever the style:',
		colorBanNote: '(does not apply to the colours chosen above)',
		refsLead:
			'Use the reference images only to understand technique, texture and colour. Do not copy their subject matter (the teapot, the cottage and so on).',
		freeLead: (dims) =>
			`The user had no preference for: ${dims}. Decide these for the project, consistent with everything above.`,
		noNote: 'Nothing added.',
		dimNames: {
			style: 'style',
			scheme: 'colour scheme',
			tone: 'tone',
			hue: 'hue',
			voice: 'type voice',
			layout: 'layout',
			shape: 'shape',
			motion: 'motion',
			signature: 'signature technique'
		},
		stackLead: 'Build with this stack:',
		nothingChosen: 'not chosen',
		mix: (a, b) => `${a}, with a little ${b}`,
		poles: (x) => `overall ${x}`,
		layoutDensity: (l, d) => `${l} layout, ${d.toLowerCase()} density`,
		stop: '.',
		space: ' ',
		avoidLabel: 'Avoid: ',
		score: (v) => ` (${v}): `,
		join: '; ',
		clauseJoin: ', ',
		end: '.'
	},
	zh: {
		title: '视觉风格',
		sections: {
			direction: '方向',
			temperament: '气质',
			imagery: '图像与插画',
			color: '配色',
			type: '字体',
			layout: '版式与间距',
			components: '组件与材质',
			motion: '动效',
			copy: '文案口吻',
			industry: '行业惯例',
			baseline: '通用底线',
			bans: '禁止事项',
			refs: '参考图',
			free: '自由项',
			note: '用户补充',
			stack: '技术栈'
		},
		chosenByUser: '以上风格由用户亲自选定，不要另选视觉世界，也不要用自己的偏好改写。',
		accent: (name) => `点缀风格：${name}`,
		accentLead: '从点缀风格只借用这些：',
		mediumRule:
			'图像必须使用所选风格的媒介和画法。只有风格本身是摄影时才用照片；不要因为是商业项目就转向写实、职业感的图像。',
		svgAllowed: '这个风格可以用 SVG 插图，但每张 SVG 都必须通过下面的检查：',
		svgDefault: '不要用 SVG 画插图，改用所选风格的位图图像。',
		imagePrompt: '生图提示词模板（把 {subject} 换成题材）：',
		defaultMode: (mode) => `默认模式：${mode === 'light' ? '浅色' : '深色'}。两套都要做。`,
		lightSet: '浅色',
		darkSet: '深色',
		roleNames: {
			ground: '底色',
			panel: '面板',
			ink: '正文',
			ink2: '次要文字',
			accent: '主色',
			accent2: '副色'
		},
		tableHead: ['角色', 'HEX', 'OKLCH', '用途'],
		contrastHead: ['组合', '浅色', '深色'],
		limitedRoles:
			'墨的职责：主墨承担插图和标题，副墨只用于日期、标注或一个被选中的物件。始终露出纸色，叠印处用 multiply。',
		finishes: '质感',
		semantic: '状态色',
		semanticNames: { success: '成功', warning: '警告', error: '错误', info: '信息' },
		charts: '图表配色',
		categorical: '分类',
		sequential: '顺序',
		diverging: '发散',
		cvdOk: '色弱检查：相邻的分类色在红色盲、绿色盲、蓝色盲模拟下都能区分。',
		cvdWarn: (kind, pairs) =>
			`色弱检查：在${kind}模拟下，分类色 ${pairs} 太接近，请加标签或图案区分。`,
		cvdNames: { protan: '红色盲', deutan: '绿色盲', tritan: '蓝色盲' },
		families: '字体家族',
		display: '展示',
		body: '正文',
		mono: '只用于代码和数据',
		cjk: '中文搭配',
		scale: (r) => `字号阶梯（基准 16 px，比例 ${r}）：`,
		secondaryVoice: (name) => `可以在一个辅助角色上带一点${name}。`,
		spacing: '间距阶梯（px）：',
		dials: (v, d, e) =>
			`调节项：变化度 ${v}/10，密度 ${d}/10，能量 ${e}/10。直接用这些值，不要重新推断。`,
		signature: (name, card) => `招牌技法：${name}。卡片：https://byeskills.com/zh/design/${card}`,
		showcaseCard: '展示级网站的完整做法：https://byeskills.com/zh/design/showcase-site',
		recipes: '推荐效果：',
		reducedMotion: '开启减少动态效果时只保留透明度变化；招牌元素改为设计过的静态画面。',
		industryLead: '先知道惯例，再决定哪些保留、哪些打破。',
		must: '必须',
		defaults: '默认倾向',
		defaultsLead: '与上面所选风格冲突时，一律以所选风格为准。',
		excluded: '无论什么风格都不做：',
		colorBanNote: '（不适用于上面选定的颜色）',
		refsLead: '参考图只用于理解画法、质感和用色，不要照搬其中的题材（茶壶、小屋等）。',
		freeLead: (dims) => `用户对这些没有偏好：${dims}。由你按项目决定，但要和以上保持一致。`,
		noNote: '无。',
		dimNames: {
			style: '风格',
			scheme: '配色结构',
			tone: '色调',
			hue: '色相',
			voice: '字体声音',
			layout: '版式',
			shape: '形状',
			motion: '动效',
			signature: '招牌技法'
		},
		stackLead: '用这个技术栈实现：',
		nothingChosen: '未选',
		mix: (a, b) => `以${a}为主，可以带一点${b}`,
		poles: (x) => `整体${x}`,
		layoutDensity: (l, d) => `${l}版式、${d}密度`,
		stop: '。',
		space: '',
		avoidLabel: '避免：',
		score: (v) => `（${v}）：`,
		join: '；',
		clauseJoin: '、',
		end: '。'
	},
	fr: {
		title: 'Style visuel',
		sections: {
			direction: 'Direction',
			temperament: 'Tempérament',
			imagery: 'Images et illustration',
			color: 'Couleur',
			type: 'Typographie',
			layout: 'Mise en page et espacements',
			components: 'Composants et matières',
			motion: 'Animation',
			copy: 'Ton des textes',
			industry: 'Codes du secteur',
			baseline: 'Règles de base',
			bans: 'À ne pas faire',
			refs: 'Images de référence',
			free: 'À votre choix',
			note: 'Avec les mots de l’utilisateur',
			stack: 'Stack technique'
		},
		chosenByUser:
			'L’utilisateur a choisi ce style lui-même. Ne choisissez pas un autre univers visuel et ne le réécrivez pas selon vos goûts.',
		accent: (name) => `Style d’appoint : ${name}`,
		accentLead: 'N’empruntez au style d’appoint que ceci\u00a0:',
		mediumRule:
			'Les images doivent utiliser le médium et la technique du style choisi. N’utilisez des photos que si le style est lui-même photographique ; ne glissez pas vers une imagerie réaliste et institutionnelle parce que le projet est commercial.',
		svgAllowed:
			'Ce style peut utiliser des illustrations SVG, mais chaque SVG doit passer ce contrôle :',
		svgDefault:
			'Ne dessinez pas les illustrations en SVG ; utilisez des images bitmap dans le style choisi.',
		imagePrompt: 'Modèle de prompt d’image (remplacez {subject}) :',
		defaultMode: (mode) =>
			`Mode par défaut : ${mode === 'light' ? 'clair' : 'sombre'}. Livrez les deux jeux.`,
		lightSet: 'Clair',
		darkSet: 'Sombre',
		roleNames: {
			ground: 'Fond',
			panel: 'Panneau',
			ink: 'Texte',
			ink2: 'Texte secondaire',
			accent: 'Accent',
			accent2: 'Second accent'
		},
		tableHead: ['Rôle', 'Hex', 'OKLCH', 'Usage'],
		contrastHead: ['Paire', 'Clair', 'Sombre'],
		limitedRoles:
			'Rôle des encres : l’encre principale porte l’illustration et les titres ; la seconde ne marque que dates, notes ou un objet choisi. Le papier reste visible ; les superpositions se font en multiply.',
		finishes: 'Finition',
		semantic: 'Couleurs d’état',
		semanticNames: {
			success: 'Succès',
			warning: 'Avertissement',
			error: 'Erreur',
			info: 'Information'
		},
		charts: 'Couleurs de graphiques',
		categorical: 'Catégorielles',
		sequential: 'Séquentielles',
		diverging: 'Divergentes',
		cvdOk:
			'Contrôle daltonisme : les couleurs catégorielles voisines restent distinctes en protanopie, deutéranopie et tritanopie.',
		cvdWarn: (kind, pairs) =>
			`Contrôle daltonisme : en ${kind}, les couleurs catégorielles ${pairs} sont trop proches ; ajoutez des étiquettes ou des motifs.`,
		cvdNames: { protan: 'protanopie', deutan: 'deutéranopie', tritan: 'tritanopie' },
		families: 'Familles',
		display: 'Titrage',
		body: 'Texte',
		mono: 'Code et données uniquement',
		cjk: 'Association chinoise',
		scale: (r) => `Échelle typographique (base 16 px, rapport ${r}) :`,
		secondaryVoice: (name) => `Une touche de ${name} peut apparaître dans un rôle secondaire.`,
		spacing: 'Paliers d’espacement (px) :',
		dials: (v, d, e) =>
			`Réglages : variation ${v}/10, densité ${d}/10, énergie ${e}/10. Utilisez ces valeurs sans les recalculer.`,
		signature: (name, card) =>
			`Technique signature : ${name}. Fiche : https://byeskills.com/fr/design/${card}`,
		showcaseCard:
			'Méthode complète pour une page vitrine : https://byeskills.com/fr/design/showcase-site',
		recipes: 'Effets suggérés :',
		reducedMotion:
			'Avec prefers-reduced-motion, ne gardez que les variations d’opacité ; un élément signature devient une image fixe soignée.',
		industryLead:
			'Connaissez d’abord les codes, puis décidez ce que vous gardez et ce que vous cassez.',
		must: 'Obligatoire',
		defaults: 'Par défaut',
		defaultsLead: 'En cas de conflit avec le style choisi ci-dessus, le style choisi l’emporte.',
		excluded: 'Jamais, quel que soit le style :',
		colorBanNote: '(ne s’applique pas aux couleurs choisies ci-dessus)',
		refsLead:
			'Les images de référence servent seulement à comprendre la technique, la matière et les couleurs. N’en reprenez pas le sujet (la théière, la maisonnette, etc.).',
		freeLead: (dims) =>
			`L’utilisateur n’a pas de préférence pour : ${dims}. Décidez-en selon le projet, en cohérence avec tout ce qui précède.`,
		noNote: 'Rien d’ajouté.',
		dimNames: {
			style: 'style',
			scheme: 'structure de couleur',
			tone: 'tonalité',
			hue: 'teinte',
			voice: 'voix typographique',
			layout: 'mise en page',
			shape: 'forme',
			motion: 'animation',
			signature: 'technique signature'
		},
		stackLead: 'Réalisez-le avec cette stack :',
		nothingChosen: 'non choisi',
		mix: (a, b) => `${a}, avec une touche de ${b}`,
		poles: (x) => `dans l’ensemble ${x}`,
		layoutDensity: (l, d) => `${l} (mise en page), ${d} (densité)`,
		stop: '.',
		space: ' ',
		avoidLabel: 'À éviter\u00a0: ',
		score: (v) => ` (${v})\u00a0: `,
		join: ' ; ',
		clauseJoin: ', ',
		end: '.'
	}
};
