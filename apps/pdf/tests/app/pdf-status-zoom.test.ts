// SPDX-License-Identifier: Apache-2.0
// The PDF status bar's zoom group and facing pages (docs/spec/editors.md, PDF status bar
// zoom group).
import { renderSvelte, cleanupSvelte } from './svelte-render';
import { flushSync } from 'svelte';
import '../engine/helpers/pdfium';
import { fireEvent } from '@testing-library/dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import StatusBar from '@/app/components/StatusBar.svelte';
import HomeTab from '@/app/components/ribbon/tabs/HomeTab.svelte';
import { command } from './helpers/commands';
import { viewStore, ZOOM_STEPS } from '@/app/stores/viewStore';
import { documentStore } from '@/app/stores/documentStore';
import { createBlankDocument } from '@/engine/pdfium/create';
import { changeLanguage, initI18n } from '@/app/i18n.svelte';

async function open(pages: number) {
  await documentStore
    .getState()
    .openBytes({ name: 'zoom.pdf', bytes: await createBlankDocument(pages) });
  renderSvelte(StatusBar, {});
  flushSync();
}

beforeEach(async () => {
  await initI18n();
  await changeLanguage('en');
  viewStore.setState({ zoom: 0.5, zoomMode: 'custom', facing: false });
});
afterEach(async () => {
  await cleanupSvelte();
  documentStore.getState().close();
});

const group = () => document.querySelector<HTMLElement>('[data-zoom-group]')!;
const controls = () => [...group().querySelectorAll<HTMLElement>('button, [role="slider"]')];
const named = (name: string) => controls().find((el) => el.getAttribute('aria-label') === name)!;
const slider = () => group().querySelector<HTMLElement>('[role="slider"]')!;
const percent = () => group().querySelector<HTMLButtonElement>('[data-zoom-percent]')!;
const field = () => group().querySelector<HTMLInputElement>('[data-zoom-percent-field]');
const zoom = () => viewStore.getState().zoom;
const key = (el: HTMLElement, k: string) => {
  fireEvent.keyDown(el, { key: k });
  flushSync();
};
const click = (el: HTMLElement) => {
  fireEvent.click(el);
  flushSync();
};

it('PDF status bar zoom group reads zoom out, slider, zoom in, percentage, fit width, fit width & height', async () => {
  await open(2);
  expect(controls().map((el) => el.getAttribute('aria-label'))).toEqual([
    'Zoom out',
    'Zoom',
    'Zoom in',
    expect.stringMatching(/^Zoom level \d+%$/),
    'Fit width',
    'Fit width & height',
  ]);
  // the tooltip is the name; the percentage's name also says the percentage it shows
  for (const el of controls())
    expect(el.getAttribute('aria-label')).toMatch(
      new RegExp(
        `^${el.getAttribute('data-tip')!.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}( \\d+%)?$`,
      ),
    );
  expect(percent().textContent?.trim()).toBe('50%');
  // the group follows the night display button
  const night = document.querySelector('[data-testid="view-night"]')!;
  expect(night.compareDocumentPosition(group()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

it('PDF zoom slider runs from 10 % to 800 % with 100 % at the centre', async () => {
  await open(2);
  const s = slider();
  expect(s.getAttribute('aria-valuemin')).toBe('10');
  expect(s.getAttribute('aria-valuemax')).toBe('800');
  expect(s.getAttribute('aria-valuenow')).toBe('50');
  const track = s.querySelector<HTMLElement>('[data-zoom-track]')!;
  track.getBoundingClientRect = () => ({ left: 100, width: 100, top: 0, height: 10 }) as DOMRect;
  fireEvent.pointerDown(s, { clientX: 152, pointerId: 1, button: 0 });
  flushSync();
  expect(zoom()).toBe(1);
  expect(viewStore.getState().zoomMode).toBe('custom');
  fireEvent.pointerMove(s, { clientX: 200, pointerId: 1, buttons: 1 });
  flushSync();
  expect(zoom()).toBe(8);
  key(s, 'Home');
  expect(zoom()).toBe(0.1);
  key(s, 'End');
  expect(zoom()).toBe(8);
});

it('PDF zoom out and zoom in step through the zoom steps', async () => {
  await open(2);
  click(named('Zoom in'));
  expect(zoom()).toBe(ZOOM_STEPS[ZOOM_STEPS.indexOf(0.5) + 1]);
  click(named('Zoom out'));
  click(named('Zoom out'));
  expect(zoom()).toBe(ZOOM_STEPS[ZOOM_STEPS.indexOf(0.5) - 1]);
  key(slider(), 'ArrowRight');
  expect(zoom()).toBe(0.5);
  key(slider(), 'ArrowLeft');
  expect(zoom()).toBe(ZOOM_STEPS[ZOOM_STEPS.indexOf(0.5) - 1]);
});

it('PDF zoom percentage is edited in place and clamped to 800 %', async () => {
  await open(2);
  fireEvent.click(percent());
  await Promise.resolve();
  flushSync();
  const input = field()!;
  expect(input.value).toBe('50');
  fireEvent.input(input, { target: { value: '150' } });
  key(input, 'Enter');
  expect(zoom()).toBe(1.5);
  expect(percent().textContent?.trim()).toBe('150%');
  click(percent());
  fireEvent.input(field()!, { target: { value: '9000' } });
  key(field()!, 'Enter');
  expect(zoom()).toBe(8);
  click(percent());
  fireEvent.input(field()!, { target: { value: '300' } });
  key(field()!, 'Escape');
  expect(field()).toBeNull();
  expect(zoom()).toBe(8);
});

it('PDF fit buttons set the zoom mode and show pressed while it holds', async () => {
  await open(2);
  const width = () => named('Fit width');
  const page = () => named('Fit width & height');
  expect(width().getAttribute('aria-pressed')).toBe('false');
  click(width());
  expect(viewStore.getState().zoomMode).toBe('fit-width');
  expect(width().getAttribute('aria-pressed')).toBe('true');
  expect(page().getAttribute('aria-pressed')).toBe('false');
  click(page());
  expect(viewStore.getState().zoomMode).toBe('fit-page');
  expect(page().getAttribute('aria-pressed')).toBe('true');
  expect(width().getAttribute('aria-pressed')).toBe('false');
  click(named('Zoom in'));
  expect(viewStore.getState().zoomMode).toBe('custom');
  expect(page().getAttribute('aria-pressed')).toBe('false');
});

it('PDF fit tooltips show their shortcuts', async () => {
  await open(2);
  // jsdom is no Mac: Ctrl and Alt
  expect(named('Fit width').getAttribute('data-tip-kbd')).toBe('Ctrl+Alt+0');
  expect(named('Fit width & height').getAttribute('data-tip-kbd')).toBe('Ctrl+0');
  expect(named('Zoom in').hasAttribute('data-tip-kbd')).toBe(false);
});

it('PDF facing pages is disabled for a one-page PDF with a tooltip', async () => {
  await open(1);
  const facing = document.querySelector<HTMLButtonElement>('[data-testid="view-facing-pages"]')!;
  expect(facing.disabled).toBe(true);
  expect(facing.getAttribute('data-tip')).toBe('Facing pages needs two pages or more');
  await cleanupSvelte();
  documentStore.getState().close();
  await open(2);
  const two = document.querySelector<HTMLButtonElement>('[data-testid="view-facing-pages"]')!;
  expect(two.disabled).toBe(false);
  expect(two.getAttribute('data-tip')).toBe('Facing pages');
});

it('PDF Home Zoom menu Fit width and Fit page set the zoom mode, mark the menu row and press the status bar button', async () => {
  await open(2);
  renderSvelte(HomeTab, {});
  flushSync();
  const choose = (id: string) => {
    click(command('ribbon.home.zoom'));
    click(command(id));
  };
  choose('ribbon-menu.home.fitWidth');
  expect(viewStore.getState().zoomMode).toBe('fit-width');
  expect(named('Fit width').getAttribute('aria-pressed')).toBe('true');
  click(command('ribbon.home.zoom'));
  expect(command('ribbon-menu.home.fitWidth').getAttribute('aria-checked')).toBe('true');
  expect(command('ribbon-menu.home.fitPage').getAttribute('aria-checked')).toBe('false');
  click(command('ribbon-menu.home.fitPage'));
  expect(viewStore.getState().zoomMode).toBe('fit-page');
  expect(named('Fit width & height').getAttribute('aria-pressed')).toBe('true');
  expect(named('Fit width').getAttribute('aria-pressed')).toBe('false');
  click(command('ribbon.home.zoom'));
  expect(command('ribbon-menu.home.fitPage').getAttribute('aria-checked')).toBe('true');
  expect(command('ribbon-menu.home.fitWidth').getAttribute('aria-checked')).toBe('false');
});

it('the shortcuts button is the last control before Zoom out and opens the list', async () => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  await open(2);
  const bar = document.querySelector<HTMLElement>('[data-testid="status-bar"]')!;
  const all = [...bar.querySelectorAll<HTMLElement>('button, [role="slider"]')];
  const help = all[all.indexOf(named('Zoom out')) - 1]!;
  expect(help.hasAttribute('data-shortcuts-button')).toBe(true);
  expect(help.getAttribute('aria-label')).toBe('Keyboard shortcuts');
  // no key opens the list in the PDF editor: the tooltip is the name alone
  expect(help.title).toBe('Keyboard shortcuts');
  click(help);
  const list = await vi.waitFor(
    () => {
      const found = document.querySelector<HTMLElement>('[data-shortcuts-dialog]');
      expect(found).not.toBeNull();
      return found!;
    },
    { timeout: 15_000 },
  );
  expect(list.querySelector('h2')?.textContent).toBe('Keyboard shortcuts');
  const zoomIn = list.querySelector('[data-shortcut-row="zoom-in"]')!;
  expect(zoomIn.querySelector('dt')?.textContent).toBe('Zoom in');
  expect(zoomIn.querySelector('kbd')?.textContent).toMatch(/^(Ctrl\+=|⌘=)$/);
  expect(list.querySelectorAll('h3').length).toBe(6);
  click(list.querySelector<HTMLButtonElement>('[data-close]')!);
  expect(document.querySelector('[data-shortcuts-dialog]')).toBeNull();
});

it('below 420 px the page counter reads N / M in every language', async () => {
  await changeLanguage('ms');
  await open(3);
  const count = document.querySelector<HTMLElement>('[data-testid="page-count"]')!;
  // the language's word ("daripada") and the compact slash, one of which CSS shows
  const word = count.querySelector<HTMLElement>('.page-of')!;
  const slash = count.querySelector<HTMLElement>('.page-slash')!;
  expect(word.textContent).not.toBe('/');
  expect(slash.textContent).toBe('/');
  expect(count.textContent).toContain('3');
  const css = (await import('node:fs')).readFileSync('src/app/components/StatusBar.svelte', 'utf8');
  const narrow = css.slice(css.lastIndexOf('@media (width < 420px)'));
  expect(narrow).toMatch(/\.page-of\s*\{\s*display: none;/);
  expect(narrow).toMatch(/\.page-slash\s*\{\s*display: inline;/);
});
