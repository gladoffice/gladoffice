import { describe, expect, it, beforeAll, afterEach, vi } from 'vitest';
import { cleanup, render, screen, fireEvent } from '@testing-library/react';
import { Tooltip } from 'radix-ui';
import { Ribbon } from '@/app/components/ribbon/Ribbon';
import { ColorButton } from '@/app/components/ribbon/ColorButton';
import { initI18n } from '@/app/i18n';
import { useViewStore } from '@/app/stores/viewStore';

describe('Ribbon', () => {
  beforeAll(() => initI18n());
  afterEach(cleanup);

  it('renders the Nitro-style tabs and switches on click', () => {
    render(
      <Tooltip.Provider>
        <Ribbon />
      </Tooltip.Provider>,
    );
    for (const label of ['Home', 'Convert', 'Review', 'Forms', 'Protect', 'Page Layout']) {
      expect(screen.getByRole('tab', { name: label })).toBeInTheDocument();
    }
    expect(screen.getByRole('button', { name: 'File' })).toHaveClass(
      'gladoffice-file-menu-trigger',
    );
    fireEvent.click(screen.getByRole('tab', { name: 'Review' }));
    expect(useViewStore.getState().tab).toBe('review');
    expect(screen.getByText('Sticky note')).toBeInTheDocument();
  });

  it('PDF ribbon isolates scrolling tabs from File and collapse controls', () => {
    useViewStore.setState({ tab: 'home', tool: 'edit', ribbonCollapsed: false });
    render(
      <Tooltip.Provider>
        <Ribbon />
      </Tooltip.Provider>,
    );
    const strip = screen.getByRole('tablist');
    expect(strip).toHaveClass('min-w-0', 'overflow-x-auto');
    for (const tab of screen.getAllByRole('tab')) {
      expect(strip).toContainElement(tab);
      expect(tab).toHaveClass('shrink-0', 'whitespace-nowrap');
    }
    expect(strip).not.toContainElement(screen.getByRole('button', { name: 'File' }));
    expect(strip).not.toContainElement(screen.getByRole('button', { name: 'Collapse ribbon' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Edit' }));
    expect(useViewStore.getState().tab).toBe('edit');
    fireEvent.click(screen.getByRole('button', { name: 'Collapse ribbon' }));
    expect(useViewStore.getState().ribbonCollapsed).toBe(true);
    fireEvent.click(screen.getByRole('tab', { name: 'Page Layout' }));
    expect(useViewStore.getState().tab).toBe('layout');
    expect(useViewStore.getState().ribbonCollapsed).toBe(false);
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
      useViewStore.setState({ tab: 'home', ribbonCollapsed: false });
      render(
        <Tooltip.Provider>
          <Ribbon />
        </Tooltip.Provider>,
      );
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
    render(<ColorButton label="Colour" value="#ff0000" onChange={() => {}} testId="colour" />);
    // An absolute input with no positioned ancestor would widen the page on phones.
    const input = screen.getByTestId('colour');
    expect(input).toHaveClass('sr-only');
    expect(input.closest('label')).toHaveClass('relative');
  });

  it('PDF ribbon tab strip row paints the themed chrome background', () => {
    render(
      <Tooltip.Provider>
        <Ribbon />
      </Tooltip.Provider>,
    );
    // bg-slate-100 maps to a chrome token (src/web/theme.css), so the row that
    // holds the tabs and the File and collapse controls follows light and dark.
    expect(screen.getByRole('tablist').parentElement).toHaveClass('bg-slate-100');
  });
});
