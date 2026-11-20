import 'svelte/internal/disclose-version';
import * as $ from 'svelte/internal/client';
import { Redo2, Save, Undo2 } from 'lucide';
import { IS_MAC, isLang, platformShortcuts } from '@gladoffice/i18n';
import { on } from 'svelte/events';
import { COMMAND_SEARCH_KEYS, CommandSearchIcon, isCommandSearchKey } from './command-search/button';
import { FILE_MENU_LABELS } from './strings-file-menu';
import Icon from './svelte/Icon.svelte';
import './tokens.css';
import './file-menu.css';

var root = $.from_html(`<button type="button" class="gladoffice-quick-access-button"><!></button>`);
var root_1 = $.from_html(`<span class="gladoffice-quick-access-separator" aria-hidden="true"></span>`);
var root_2 = $.from_html(`<div class="gladoffice-quick-access" role="group"><!> <!></div>`);

export default function QuickAccess($$anchor, $$props) {
	$.push($$props, true);

	let canSave = $.prop($$props, 'canSave', 3, false),
		canUndo = $.prop($$props, 'canUndo', 3, false),
		canRedo = $.prop($$props, 'canRedo', 3, false),
		screenTips = $.prop($$props, 'screenTips', 3, false),
		separator = $.prop($$props, 'separator', 3, true);

	/** the editor shows ScreenTips (`installScreenTips`): the tip goes in data-tip, not title */
	/** a divider after the group, where more controls follow it in the row */
	/** the editor's command search adapter: draws Search commands last (command-search.md) */
	const language = $.derived(() => isLang($$props.lang) ? $$props.lang : 'en');

	const labels = $.derived(() => FILE_MENU_LABELS[$.get(language)]);

	// Search commands is named in English until another language's dictionary is fetched, the
	// first time the button is pointed at or focused (command-search.md, Strings)
	let named = $.state($.proxy(['en', 'Search commands']));

	let searchOpen = $.state(false);
	let group = $.state(void 0);

	const buttons = $.derived(() => [
		{
			id: 'save',
			label: $.get(labels).save,
			keys: '⌘S',
			icon: Save,
			enabled: canSave(),
			run: $$props.onSave
		},

		{
			id: 'undo',
			label: $.get(labels).undo,
			keys: '⌘Z',
			icon: Undo2,
			enabled: canUndo(),
			run: $$props.onUndo
		},

		// Office's convention: ⇧⌘Z on macOS, Ctrl+Y elsewhere
		{
			id: 'redo',
			label: $.get(labels).redo,
			keys: IS_MAC ? '⇧⌘Z' : '⌘Y',
			icon: Redo2,
			enabled: canRedo(),
			run: $$props.onRedo
		},

		...$$props.search
			? [
				{
					id: 'search',
					label: $.get(named)[0] === $.get(language) ? $.get(named)[1] : 'Search commands',
					keys: COMMAND_SEARCH_KEYS,
					icon: CommandSearchIcon,
					enabled: true,
					run: () => openSearch(true)
				}
			]
			: []
	]);

	const load = () => import('./command-search/open');

	function nameIt() {
		const want = $.get(language);

		if ($.get(named)[0] !== want) void load().then((m) => m.searchName(want)).then((name) => $.set(named, [want, name], true));
	}

	function openSearch(toggle) {
		nameIt();

		void load().then((m) => toggle && m.closeCommandSearch() || m.openCommandSearch({
			button: $.get(group).querySelector('[data-command="quick.search"]'),
			provider: $$props.search,
			lang: $.get(language),
			onchange: (open) => $.set(searchOpen, open, true)
		}));
	}

	// the key works anywhere in the editor's document, before the editor's own handlers, and
	// only while this group is shown (another tab's editor is hidden)
	$.user_effect(() => $$props.search && on(
		window,
		'keydown',
		(event) => {
			if (!isCommandSearchKey(event) || $.get(group)?.checkVisibility?.() === false) return;

			event.preventDefault();
			event.stopPropagation();
			openSearch(false);
		},
		{ capture: true }
	));

	var div = root_2();
	var node = $.child(div);

	$.each(node, 17, () => $.get(buttons), (button) => button.keys, ($$anchor, button) => {
		const tip = $.derived(() => `${$.get(button).label} (${platformShortcuts($.get(button).keys, $.get(language))})`);
		var button_1 = root();
		var node_1 = $.child(button_1);

		Icon(node_1, {
			get icon() {
				return $.get(button).icon;
			},
			size: 16
		});

		$.reset(button_1);

		$.template_effect(() => {
			$.set_attribute(button_1, 'data-command', `quick.${$.get(button).id}`);
			$.set_attribute(button_1, 'aria-label', $.get(button).label);
			$.set_attribute(button_1, 'title', screenTips() ? undefined : $.get(tip));
			$.set_attribute(button_1, 'data-tip', screenTips() ? $.get(tip) : undefined);
			$.set_attribute(button_1, 'aria-haspopup', $.get(button).id == 'search' ? 'dialog' : undefined);
			$.set_attribute(button_1, 'aria-expanded', $.get(button).id == 'search' ? $.get(searchOpen) : undefined);
			button_1.disabled = !$.get(button).enabled;
		});

		$.delegated('mousedown', button_1, (event) => event.preventDefault());

		$.event('pointerenter', button_1, function (...$$args) {
			($.get(button).id == 'search' ? nameIt : undefined)?.apply(this, $$args);
		});

		$.event('focus', button_1, function (...$$args) {
			($.get(button).id == 'search' ? nameIt : undefined)?.apply(this, $$args);
		});

		$.delegated('click', button_1, () => $.get(button).run());
		$.append($$anchor, button_1);
	});

	var node_2 = $.sibling(node, 2);

	{
		var consequent = ($$anchor) => {
			var span = root_1();

			$.append($$anchor, span);
		};

		$.if(node_2, ($$render) => {
			if (separator()) $$render(consequent);
		});
	}

	$.reset(div);
	$.bind_this(div, ($$value) => $.set(group, $$value), () => $.get(group));
	$.append($$anchor, div);
	$.pop();
}

$.delegate(['mousedown', 'click']);