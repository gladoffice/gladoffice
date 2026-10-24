// SPDX-License-Identifier: Apache-2.0
import { renderSvelte, cleanupSvelte } from './svelte-render';
import { flushSync } from 'svelte';
import { describe, expect, it, beforeAll, afterEach, vi } from 'vitest';
import { screen, fireEvent } from '@testing-library/dom';
import Ribbon from '@/app/components/ribbon/Ribbon.svelte';
import { RotateCw } from 'lucide';
import RibbonMenuButton from '@/app/components/ribbon/RibbonMenuButton.svelte';
import ColorButton from '@/app/components/ribbon/ColorButton.svelte';
import { createComponentProps } from '@gladoffice/ui/svelte/component-props';
import { initI18n } from '@/app/i18n';
import { viewStore } from '@/app/stores/viewStore';

describe('Ribbon', () => {
  beforeAll(() => initI18n());

  it('renders the Nitro-style tabs and switches on click', () => {
    renderSvelte(Ribbon, {});
    for (const label of ['Home', 'Convert', 'Review', 'Forms', 'Protect', 'Page Layout']) {
      expect(screen.getByRole('tab', { name: label })).toBeInTheDocument();
    }
    expect(screen.getByRole('button', { name: 'File' })).toHaveClass(
      'gladoffice-file-menu-trigger',
    );
    fireEvent.click(screen.getByRole('tab', { name: 'Review' }));
    flushSync();
    expect(viewStore.getState().tab).toBe('review');
    expect(screen.getByText('Sticky note')).toBeInTheDocument();
  });

  it('PDF ribbon isolates scrolling tabs from File and collapse controls', () => {
    viewStore.setState({ tab: 'home', tool: 'edit', ribbonCollapsed: false });
    renderSvelte(Ribbon, {});
    const strip = screen.getByRole('tablist');
    expect(strip).toHaveClass('min-w-0', 'overflow-x-auto');
    for (const tab of screen.getAllByRole('tab')) {
      expect(strip).toContainElement(tab);
      expect(tab).toHaveClass('shrink-0', 'whitespace-nowrap');
    }
    expect(strip).not.toContainElement(screen.getByRole('button', { name: 'File' }));
    expect(strip).not.toContainElement(screen.getByRole('button', { name: 'Collapse ribbon' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Edit' }));
    flushSync();
    expect(viewStore.getState().tab).toBe('edit');
    fireEvent.click(screen.getByRole('button', { name: 'Collapse ribbon' }));
    flushSync();
    expect(viewStore.getState().ribbonCollapsed).toBe(true);
    fireEvent.click(screen.getByRole('tab', { name: 'Page Layout' }));
    flushSync();
    expect(viewStore.getState().tab).toBe('layout');
    expect(viewStore.getState().ribbonCollapsed).toBe(false);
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

  it('PDF colour button keeps its hidden input inside the scrolling band', () => {
    renderSvelte(ColorButton, {
      label: 'Colour',
      value: '#ff0000',
      onChange: () => {},
      testId: 'colour',
    });
    // An absolute input with no positioned ancestor would widen the page on phones.
    const input = screen.getByTestId('colour');
    expect(input).toHaveClass('sr-only');
    expect(input.closest('label')).toHaveClass('relative');
  });

  it('PDF no-colour checker follows the theme and choosing a colour updates the swatch', () => {
    const props = createComponentProps({
      label: 'Fill colour',
      value: null as string | null,
      onChange: (hex: string): void => {
        props.value = hex;
      },
      testId: 'fill-colour',
    });
    const view = renderSvelte(ColorButton, props);
    const swatch = view.container.querySelector<HTMLElement>('label > span')!;
    expect(swatch).toHaveClass('no-colour');
    flushSync(() =>
      fireEvent.input(screen.getByTestId('fill-colour'), { target: { value: '#123456' } }),
    );
    expect(swatch).toHaveStyle({ background: '#123456' });
    expect(swatch).not.toHaveClass('no-colour');
    flushSync(() => {
      props.value = null;
    });
    expect(swatch).toHaveClass('no-colour');
    expect(swatch.style.background).toBe('');
  });

  it('PDF ribbon tab strip row paints the themed chrome background', () => {
    renderSvelte(Ribbon, {});
    // bg-slate-100 maps to a chrome token (src/web/theme.css), so the row that
    // holds the tabs and the File and collapse controls follows light and dark.
    expect(screen.getByRole('tablist').parentElement).toHaveClass('bg-slate-100');
  });
});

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
