// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { resetDeviceFonts } from '@gladoffice/fonts/device';
import { FontFamilySelect } from '@/app/components/ribbon/FontFamilySelect';
import { initI18n } from '@/app/i18n';

// The PDF editor's font control mounts the shared picker (docs/spec/fonts.md, Two
// groups) through its Svelte bridge.

function localFontAccess(query: () => Promise<unknown[]>) {
  const fn = vi.fn(query);
  Object.defineProperty(window, 'queryLocalFonts', { value: fn, configurable: true });
  return fn;
}

const open = () => fireEvent.click(screen.getByTestId('font-family'));
const listAllRow = () => document.querySelector<HTMLElement>('[data-font-list-all]');

beforeAll(() => initI18n());
beforeEach(() => resetDeviceFonts());
afterEach(() => {
  cleanup();
  delete (window as { queryLocalFonts?: unknown }).queryLocalFonts;
});

describe('the PDF editor font picker', () => {
  it('lists the GladOffice fonts and the document fonts in the shared picker, and picks one', async () => {
    const onChange = vi.fn();
    render(
      <FontFamilySelect
        value="pdf:12:Helvetica"
        documentFamilies={['Helvetica', 'Some Document Face']}
        onChange={onChange}
      />,
    );
    expect(screen.getByTestId('font-family')).toHaveTextContent('Helvetica');
    open();
    await waitFor(() => expect(screen.getByTestId('font-picker')).toBeInTheDocument());
    const groups = () =>
      [...document.querySelectorAll('[data-font-group]')].map((g) => g.textContent?.trim());
    expect(groups()[0]).toBe('GladOffice fonts');
    // one search over every group: the document's own face is listed apart
    const search = screen.getByRole('combobox', { name: 'Font family' });
    fireEvent.input(search, { target: { value: 'Some Document' } });
    await waitFor(() => expect(groups()).toEqual(['In this document']));
    fireEvent.input(search, { target: { value: 'Inter' } });
    await waitFor(() =>
      expect(document.querySelector('[data-font-family="Inter"]')).not.toBeNull(),
    );
    fireEvent.click(document.querySelector('[data-font-family="Inter"]')!);
    expect(onChange).toHaveBeenCalledWith('Inter');
  });

  it('device font enumeration asks only from its own click and asks again after a denial', async () => {
    const denied = Object.assign(new Error('denied'), { name: 'NotAllowedError' });
    const query = localFontAccess(() => Promise.reject(denied));
    render(<FontFamilySelect value={null} onChange={() => {}} />);
    open();
    await waitFor(() => expect(listAllRow()).not.toBeNull());
    expect(query).not.toHaveBeenCalled();
    await act(async () => fireEvent.click(listAllRow()!));
    expect(query).toHaveBeenCalledTimes(1);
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
    await act(async () => fireEvent.click(listAllRow()!));
    expect(query).toHaveBeenCalledTimes(2);
    await waitFor(() =>
      expect(document.querySelector('[data-font-family="Device Grotesk"]')).not.toBeNull(),
    );
    expect(listAllRow()).toBeNull();
  });
});
