// SPDX-License-Identifier: Apache-2.0
import { renderSvelte, cleanupSvelte } from './svelte-render';
import { flushSync, tick } from 'svelte';
import { describe, expect, it, beforeAll, afterEach, vi } from 'vitest';
import { screen, fireEvent } from '@testing-library/dom';
import '../engine/helpers/pdfium';
import { makeFixture } from '../engine/helpers/fixtures';
import { PERMISSION } from '@/engine/pdfium/security';
import { protectActions } from '@/app/protect/protectActions';
import { command, pickColor } from './helpers/commands';
import Ribbon from '@/app/components/ribbon/Ribbon.svelte';
import { RotateCw } from 'lucide';
import { uiStore } from '@/app/stores/uiStore';
import RibbonMenuButton from '@/app/components/ribbon/RibbonMenuButton.svelte';
import ColorButton from '@/app/components/ribbon/ColorButton.svelte';
import ribbonSource from '@/app/components/ribbon/Ribbon.svelte?raw';
import ribbonButtonSource from '@/app/components/ribbon/RibbonButton.svelte?raw';
import colorButtonSource from '@/app/components/ribbon/ColorButton.svelte?raw';
import { createComponentProps } from '@gladoffice/ui/svelte/component-props';
import { initI18n } from '@/app/i18n.svelte';
import { viewStore } from '@/app/stores/viewStore';
import { documentStore } from '@/app/stores/documentStore';

describe('Ribbon', () => {
  beforeAll(() => initI18n());

  it('PDF ribbon tabs are Home, Pages, Convert, Edit, Review, Forms and Protect', () => {
    viewStore.setState({ tab: 'home', tool: 'hand', ribbonCollapsed: false });
    renderSvelte(Ribbon, {});
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
      'Home',
      'Pages',
      'Convert',
      'Edit',
      'Review',
      'Forms',
      'Protect',
    ]);
    expect(screen.getByRole('button', { name: 'File' })).toHaveClass(
      'gladoffice-file-menu-trigger',
    );
    fireEvent.click(screen.getByRole('tab', { name: 'Review' }));
    flushSync();
    expect(viewStore.getState().tab).toBe('review');
    expect(screen.getByText('Comment')).toBeInTheDocument();
    // the panel never scrolls vertically; groups collapse instead
    expect(screen.getByTestId('ribbon-panel')).toHaveClass('ribbon-panel');
    expect(rule(ribbonSource, 'ribbon-panel')).toContain('overflow-y: hidden;');
  });

  // docs/spec/accessibility.md, Keyboard
  it('PDF ribbon keeps the focus on a folded group when a command changes the document', async () => {
    // jsdom has no layout: every group is wider than the panel, so all fold
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(300);
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(100);
    viewStore.setState({ tab: 'home', tool: 'hand', ribbonCollapsed: false });
    renderSvelte(Ribbon, {});
    const settle = async () => {
      for (let i = 0; i < 10; i++) await tick();
    };
    await settle();
    expect(screen.getByText('Home')).toHaveAttribute('title', 'Home');
    const fold = () => screen.getByTestId('group-menu-Pages');
    const before = fold();
    before.focus();
    expect(document.activeElement).toBe(before);
    // each document operation installs a new document
    documentStore.setState({ doc: { isDisposed: true } as never });
    await settle();
    expect(fold()).not.toBe(before);
    expect(document.activeElement).toBe(fold());
    documentStore.setState({ doc: null });
    vi.restoreAllMocks();
  });

  // docs/spec/editors/pdf.md, Dialogs that change or export the document
  it('PDF page buttons are off where the permissions of the document forbid their work', async () => {
    const source = { name: 'source.pdf', bytes: await makeFixture('two-pages') };
    await documentStore.getState().openBytes(source);
    const needs = {
      assemble: [
        'ribbon.layout.insert',
        'ribbon.layout.delete',
        'ribbon.layout.replace',
        'ribbon.layout.rotate',
      ],
      modify: [
        'ribbon.layout.crop',
        'ribbon.layout.pageSize',
        'ribbon.layout.headerFooter',
        'ribbon.bates.title',
        'ribbon.layout.pageNumbers',
        'ribbon.layout.watermark',
        'ribbon.layout.background',
      ],
      copy: ['ribbon.layout.extract', 'ribbon.layout.split'],
    };
    /** the buttons that are off */
    const off = () => {
      flushSync();
      return [...needs.assemble, ...needs.modify, ...needs.copy].filter(
        (id) => command(id).disabled,
      );
    };
    const openWith = async (permissions: number) => {
      await documentStore.getState().openBytes(source);
      await protectActions.protect({ userPassword: '', ownerPassword: 'owner', permissions });
      const { bytes } = documentStore.getState().file!;
      await documentStore.getState().openBytes({ name: 'locked.pdf', bytes });
    };
    const homeOff = () => {
      flushSync();
      return ['home-insert', 'home-rotate', 'home-delete'].filter(
        (id) => screen.getByTestId<HTMLButtonElement>(id).disabled,
      );
    };
    viewStore.setState({ tab: 'home', tool: 'hand', ribbonCollapsed: false });
    renderSvelte(Ribbon, {});
    expect(homeOff()).toEqual([]);
    viewStore.setState({ tab: 'pages' });
    expect(off()).toEqual([]);
    uiStore.setState({ busy: 'Working' });
    expect(off()).toEqual([]);
    uiStore.setState({ busy: null });
    await openWith(PERMISSION.COPY);
    expect(off()).toEqual([...needs.assemble, ...needs.modify]);
    await openWith(PERMISSION.ASSEMBLE);
    expect(off()).toEqual([...needs.modify, ...needs.copy]);
    await openWith(PERMISSION.MODIFY);
    expect(off()).toEqual(needs.copy);
    await openWith(0);
    expect(off()).toEqual([...needs.assemble, ...needs.modify, ...needs.copy]);
    viewStore.setState({ tab: 'home' });
    expect(homeOff()).toEqual(['home-insert', 'home-rotate', 'home-delete']);
    documentStore.getState().close();
  });

  // docs/spec/accessibility.md, Keyboard › Composite widgets
  it('PDF ribbon tabs take the arrow keys and Tab enters the tab list once', () => {
    viewStore.setState({ tab: 'home', tool: 'hand', ribbonCollapsed: false });
    renderSvelte(Ribbon, {});
    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((tab) => tab.tabIndex)).toEqual([0, -1, -1, -1, -1, -1, -1]);
    tabs[0]!.focus();
    fireEvent.keyDown(tabs[0]!, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(tabs[1]);
    fireEvent.keyDown(tabs[1]!, { key: 'End' });
    expect(document.activeElement).toBe(tabs[6]);
    fireEvent.keyDown(tabs[6]!, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(tabs[0]);
    fireEvent.click(tabs[4]!);
    flushSync();
    expect(screen.getAllByRole('tab').map((tab) => tab.tabIndex)).toEqual([
      -1, -1, -1, -1, 0, -1, -1,
    ]);
  });

  it('PDF Home groups are Browse with Search, Pages, Create, Export, Edit, Markup and Fill & sign', () => {
    viewStore.setState({ tab: 'home', tool: 'hand', ribbonCollapsed: false });
    renderSvelte(Ribbon, {});
    const panel = screen.getByTestId('ribbon-panel');
    const labels = [...panel.querySelectorAll('button')].map((b) => b.textContent?.trim());
    expect(labels).not.toContain('Type Text');
    expect(labels).not.toContain('Find');
    for (const label of ['Hand', 'Select', 'Zoom', 'Highlight', 'Comment', 'Pen', 'Fill', 'Sign'])
      expect(labels).toContain(label);
    for (const label of ['Insert', 'Rotate', 'Delete', 'Combine files', 'Compress', 'To Word'])
      expect(labels).toContain(label);
    expect(screen.getByTestId('home-find')).toHaveTextContent('Search');
    // Search is Browse's last button
    expect(
      [...panel.querySelector('[data-ribbon-group="Browse"]')!.querySelectorAll('button')]
        .map((b) => b.textContent?.trim())
        .at(-1),
    ).toBe('Search');
    expect(screen.getByTestId('home-edit')).toHaveTextContent('Edit');
    const groups = [...panel.querySelectorAll('[data-ribbon-group]')].map(
      (g) => (g as HTMLElement).dataset.ribbonGroup,
    );
    expect(groups).toEqual([
      'Browse',
      'Pages',
      'Create',
      'Export',
      'Edit',
      'Markup',
      'Fill & sign',
    ]);
    // every large button is the same width and shows its full name as a tip
    for (const button of panel.querySelectorAll<HTMLElement>('[data-ribbon-group] button')) {
      expect(button).toHaveClass('ribbon-button', 'large');
      expect(button.dataset.tip).toBe(button.textContent?.trim());
    }
    expect(rule(ribbonButtonSource, 'large')).toContain('width: 4rem;');
    // Home › Edit opens the Edit tab, as choosing the tab does
    fireEvent.click(screen.getByTestId('home-edit'));
    flushSync();
    expect(viewStore.getState().tab).toBe('edit');
  });

  it('PDF Pages tab groups add, adjust and lay out pages', () => {
    viewStore.setState({ tab: 'pages', tool: 'hand', ribbonCollapsed: false });
    renderSvelte(Ribbon, {});
    const groups = [...screen.getByTestId('ribbon-panel').querySelectorAll('[data-ribbon-group]')];
    expect(groups.map((g) => (g as HTMLElement).dataset.ribbonGroup)).toEqual([
      'Add & remove',
      'Adjust',
      'Layout',
      'Header, footer & watermark',
      'Navigation',
      'Optimize',
    ]);
    expect(groups[0]).toHaveTextContent(/Insert.*Delete.*Extract.*Replace/);
    expect(groups[1]).toHaveTextContent(/Rotate.*Crop.*Split.*Reverse/);
    expect(groups[2]).toHaveTextContent(/Page size.*N-up.*Split into grid/);
  });

  it('PDF Convert tab keeps only PDF to other formats, OCR and Extract', () => {
    viewStore.setState({ tab: 'convert', tool: 'hand', ribbonCollapsed: false });
    renderSvelte(Ribbon, {});
    const panel = screen.getByTestId('ribbon-panel');
    expect(screen.queryByTestId('convert-html')).toBeNull();
    expect(screen.queryByTestId('convert-from-images')).toBeNull();
    expect(
      [...panel.querySelectorAll('[data-ribbon-group]')].map(
        (g) => (g as HTMLElement).dataset.ribbonGroup,
      ),
    ).toEqual(['From PDF', 'OCR', 'Extract']);
  });

  it('PDF ribbon isolates its tabs from File and collapse controls', () => {
    viewStore.setState({ tab: 'home', tool: 'edit', ribbonCollapsed: false });
    renderSvelte(Ribbon, {});
    const strip = screen.getByRole('tablist');
    expect(strip).toHaveClass('tablist');
    expect(rule(ribbonSource, 'tablist')).toMatch(/min-width: 0;[^}]*overflow: hidden;/);
    for (const tab of screen.getAllByRole('tab')) {
      expect(strip).toContainElement(tab);
      expect(tab).toHaveClass('gladoffice-ribbon-tab');
    }
    expect(strip).not.toContainElement(screen.getByRole('button', { name: 'File' }));
    expect(strip).not.toContainElement(screen.getByRole('button', { name: 'Collapse ribbon' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Edit' }));
    flushSync();
    expect(viewStore.getState().tab).toBe('edit');
    fireEvent.click(screen.getByRole('button', { name: 'Collapse ribbon' }));
    flushSync();
    expect(viewStore.getState().ribbonCollapsed).toBe(true);
    fireEvent.click(screen.getByRole('tab', { name: 'Pages' }));
    flushSync();
    expect(viewStore.getState().tab).toBe('pages');
    expect(viewStore.getState().ribbonCollapsed).toBe(false);
  });

  it('PDF Home › Edit from the keyboard hands the focus to the Edit tab it opens', async () => {
    // jsdom has no input modality: the pressed command has the keyboard focus
    const original = Element.prototype.matches;
    const matches = vi.spyOn(Element.prototype, 'matches').mockImplementation(function (
      this: Element,
      selector: string,
    ) {
      return original.call(this, selector === ':focus-visible' ? '*' : selector);
    });
    try {
      viewStore.setState({ tab: 'home', tool: 'hand', ribbonCollapsed: false });
      renderSvelte(Ribbon, {});
      screen.getByRole('button', { name: 'Hand' }).focus();
      viewStore.getState().setTab('edit');
      await vi.waitFor(() =>
        expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Edit' })),
      );
    } finally {
      matches.mockRestore();
    }
  });

  it('PDF ribbon scrolls a keyboard-focused tab or command fully into view', () => {
    const scrolled: [string | null, unknown][] = [];
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      value(this: HTMLElement, options: unknown) {
        scrolled.push([this.textContent, options]);
      },
    });
    // jsdom has no input modality, so it stands in for :focus-visible here.
    let keyboard = false;
    const original = Element.prototype.matches;
    const matches = vi.spyOn(Element.prototype, 'matches').mockImplementation(function (
      this: Element,
      selector: string,
    ) {
      if (selector !== ':focus-visible') return original.call(this, selector);
      return keyboard && document.activeElement === this;
    });
    try {
      viewStore.setState({ tab: 'home', ribbonCollapsed: false });
      renderSvelte(Ribbon, {});
      const protect = screen.getByRole('tab', { name: 'Protect' });
      const hand = screen.getByRole('button', { name: 'Hand' });
      // Mouse focus must not scroll the target away from the pointer.
      protect.focus();
      expect(document.activeElement).toBe(protect);
      expect(scrolled).toEqual([]);
      // Browsers leave a partly visible focused element in place; Tab must reveal all of it.
      keyboard = true;
      hand.focus();
      protect.focus();
      const nearest = { block: 'nearest', inline: 'nearest' };
      expect(scrolled).toEqual([
        ['Hand', nearest],
        ['Protect', nearest],
      ]);
    } finally {
      matches.mockRestore();
      delete (HTMLElement.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    }
  });

  it('PDF colour button is the shared colour field, with no native colour input', () => {
    const view = renderSvelte(ColorButton, {
      label: 'Colour',
      value: '#ff0000',
      onChange: () => {},
      testId: 'colour',
    });
    const button = screen.getByTestId('colour');
    expect(button.tagName).toBe('BUTTON');
    expect(button).toHaveAttribute('aria-haspopup', 'dialog');
    expect(button.closest('.color-button')).not.toBeNull();
    expect(view.container.querySelector('input[type="color"]')).toBeNull();
    expect(colorButtonSource).toContain('ColorDropdown');
  });

  it('PDF no-colour checker follows the theme and choosing a colour updates the swatch', async () => {
    const props = createComponentProps({
      label: 'Fill colour',
      value: null as string | null,
      onChange: (hex: string): void => {
        props.value = hex;
      },
      testId: 'fill-colour',
    });
    const view = renderSvelte(ColorButton, props);
    const swatch = view.container.querySelector<HTMLElement>('.swatch')!;
    expect(swatch).toHaveClass('no-colour');
    await pickColor(screen.getByTestId('fill-colour'), 'Dark Blue');
    expect(swatch).toHaveStyle({ background: '#002060' });
    expect(swatch).not.toHaveClass('no-colour');
    flushSync(() => {
      props.value = null;
    });
    expect(swatch).toHaveClass('no-colour');
    expect(swatch.style.background).toBe('');
  });

  it('PDF ribbon tab strip row paints the themed chrome background', () => {
    renderSvelte(Ribbon, {});
    // As in Docs, the File row and the panel share the ribbon's chrome background
    // (docs/spec/shell.md, Ribbon tabs), so they follow light and dark.
    const row = screen.getByRole('tablist').parentElement!;
    expect(row.parentElement).toHaveClass('ribbon');
    expect(rule(ribbonSource, 'ribbon')).toContain('background-color: var(--chrome-bg);');
    for (const name of ['gladoffice-file-row', 'ribbon-panel'])
      expect(rule(ribbonSource, name)).not.toContain('background');
  });
});

/** the declarations of `.name { ... }` in a component's <style> */
function rule(source: string, name: string) {
  return new RegExp(`\\n  \\.${name} \\{([^}]*)\\}`).exec(source)?.[1] ?? '';
}

afterEach(cleanupSvelte);

it('PDF ribbon action menu keeps trigger state and keyboard dismissal', () => {
  const chosen = vi.fn();
  renderSvelte(RibbonMenuButton, {
    icon: RotateCw,
    label: 'Rotate',
    entries: [
      { label: 'Right', onSelect: chosen },
      { label: 'Unavailable', onSelect: chosen, disabled: true },
      { label: 'Left', onSelect: chosen },
    ],
  });
  const trigger = screen.getByRole('button', { name: 'Rotate' });
  trigger.focus();
  fireEvent.keyDown(trigger, { key: 'ArrowDown' });
  flushSync();
  expect(trigger).toHaveAttribute('aria-haspopup', 'menu');
  expect(trigger).toHaveAttribute('aria-expanded', 'true');
  const right = screen.getByRole('menuitem', { name: 'Right' });
  expect(right).toHaveFocus();
  fireEvent.keyDown(right, { key: 'ArrowDown' });
  expect(screen.getByRole('menuitem', { name: 'Left' })).toHaveFocus();
  fireEvent.keyDown(document.activeElement!, { key: 'Enter' });
  flushSync();
  expect(chosen).toHaveBeenCalledOnce();
  expect(screen.queryByRole('menu')).toBeNull();
  expect(trigger).toHaveFocus();
  expect(trigger).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(trigger);
  flushSync();
  fireEvent.click(trigger);
  flushSync();
  expect(screen.queryByRole('menu')).toBeNull();
  expect(trigger).toHaveAttribute('aria-expanded', 'false');
});
