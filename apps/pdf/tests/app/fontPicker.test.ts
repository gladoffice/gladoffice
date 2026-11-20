// SPDX-License-Identifier: Apache-2.0
import { renderSvelte, cleanupSvelte } from './svelte-render';
import { flushSync } from 'svelte';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/dom';
import { resetDeviceFonts } from '@gladoffice/fonts/device';
import FontFamilySelect from '@/app/components/ribbon/FontFamilySelect.svelte';
import { initI18n } from '@/app/i18n.svelte';

// The PDF editor's font control mounts the shared picker (docs/spec/fonts.md, Two
// groups).

function localFontAccess(query: () => Promise<unknown[]>) {
  const fn = vi.fn(query);
  Object.defineProperty(window, 'queryLocalFonts', { value: fn, configurable: true });
  return fn;
}

const open = () => flushSync(() => fireEvent.click(screen.getByTestId('font-family')));
const listAllRow = () => document.querySelector<HTMLElement>('[data-font-list-all]');

beforeAll(() => initI18n());
beforeEach(() => resetDeviceFonts());
afterEach(() => {
  delete (window as { queryLocalFonts?: unknown }).queryLocalFonts;
});

describe('the PDF editor font picker', () => {
  it('lists the GladOffice fonts and the document fonts in the shared picker, and picks one', async () => {
    const onChange = vi.fn();
    renderSvelte(FontFamilySelect, {
      value: 'pdf:12:Helvetica',
      documentFamilies: ['Helvetica', 'Some Document Face'],
      onChange: onChange,
    });
    expect(screen.getByTestId('font-family')).toHaveTextContent('Helvetica');
    open();
    await waitFor(() => expect(screen.getByTestId('font-picker')).toBeInTheDocument());
    const groups = () =>
      [...document.querySelectorAll('[data-font-group]')].map((g) => g.textContent?.trim());
    expect(groups()[0]).toBe('GladOffice fonts');
    // one search over every group: the document's own face is listed apart
    const search = screen.getByRole('combobox', { name: 'Font family' });
    expect(search).toHaveFocus();
    expect(screen.getByTestId('font-family')).toHaveAttribute('aria-expanded', 'true');
    fireEvent.input(search, { target: { value: 'Some Document' } });
    flushSync();
    await waitFor(() => expect(groups()).toEqual(['In this document']));
    fireEvent.input(search, { target: { value: 'Inter' } });
    flushSync();
    await waitFor(() =>
      expect(document.querySelector('[data-font-family="Inter"]')).not.toBeNull(),
    );
    fireEvent.click(document.querySelector('[data-font-family="Inter"]')!);
    flushSync();
    expect(onChange).toHaveBeenCalledWith('Inter');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByTestId('font-family')).toHaveFocus();
    expect(screen.getByTestId('font-family')).toHaveAttribute('aria-expanded', 'false');
  });

  it('device font enumeration asks only from its own click and asks again after a denial', async () => {
    const denied = Object.assign(new Error('denied'), { name: 'NotAllowedError' });
    const query = localFontAccess(() => Promise.reject(denied));
    renderSvelte(FontFamilySelect, { value: null, onChange: () => {} });
    open();
    await waitFor(() => expect(listAllRow()).not.toBeNull());
    expect(query).not.toHaveBeenCalled();
    fireEvent.click(listAllRow()!);
    flushSync();
    expect(query).toHaveBeenCalledTimes(1);
    // Let the denied browser prompt settle before the user's second click.
    await new Promise((resolve) => setTimeout(resolve, 0));
    // the denial is not remembered: the row stays and the next click asks again
    expect(listAllRow()).not.toBeNull();
    query.mockImplementation(async () => [
      {
        family: 'Device Grotesk',
        style: 'Regular',
        fullName: 'Device Grotesk',
        postscriptName: 'DeviceGrotesk',
      },
    ]);
    fireEvent.click(listAllRow()!);
    flushSync();
    expect(query).toHaveBeenCalledTimes(2);
    await waitFor(() =>
      expect(document.querySelector('[data-font-family="Device Grotesk"]')).not.toBeNull(),
    );
    expect(listAllRow()).toBeNull();
  });
});

afterEach(cleanupSvelte);

it('PDF font picker closes on Escape before editor shortcuts and restores trigger focus', () => {
  renderSvelte(FontFamilySelect, { value: 'Helvetica', onChange: vi.fn() });
  const trigger = screen.getByTestId('font-family');
  trigger.focus();
  open();
  const outside = vi.fn();
  document.body.addEventListener('keydown', outside);
  try {
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Font family' }), { key: 'Escape' });
    flushSync();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(trigger).toHaveFocus();
    expect(trigger).toHaveAttribute('aria-haspopup', 'dialog');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(outside).not.toHaveBeenCalled();
  } finally {
    document.body.removeEventListener('keydown', outside);
  }
});
