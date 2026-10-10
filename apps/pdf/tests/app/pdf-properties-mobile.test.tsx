// SPDX-License-Identifier: Apache-2.0
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PropertiesPanel } from '@/app/components/panels/PropertiesPanel';
import { useViewStore } from '@/app/stores/viewStore';
import { useAnnotationStore } from '@/app/stores/annotationStore';
import { useFormStore } from '@/app/forms/formActions';
import { initI18n, changeLanguage } from '@/app/i18n';

beforeEach(async () => {
  await initI18n();
  await changeLanguage('en');
  vi.stubGlobal('innerWidth', 390);
  useViewStore.setState({ tool: 'edit', tab: 'home', sidebarWidth: 146 });
  useAnnotationStore.setState({ selected: null });
  useFormStore.setState({ selected: null });
  localStorage.setItem('gladoffice-pdf-view-preferences', JSON.stringify({ sidebarWidth: 146 }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

it('PDF narrow properties collapse preserves focus and viewing preferences', () => {
  const view = render(<PropertiesPanel />);
  const panel = view.getByTestId('properties-panel');
  const body = view.getByTestId('properties-body');
  const toggle = view.getByTestId('properties-toggle');
  const preferences = localStorage.getItem('gladoffice-pdf-view-preferences');
  expect(panel).toHaveClass('max-h-[40%]', 'sm:w-[240px]');
  expect(toggle).toHaveAttribute('aria-expanded', 'true');
  toggle.focus();
  fireEvent.click(toggle);
  expect(toggle).toHaveAccessibleName('Properties');
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  expect(toggle).toHaveFocus();
  expect(body).toHaveClass('hidden', 'sm:block');
  expect(body).toBeInTheDocument();
  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute('aria-expanded', 'true');
  fireEvent.keyDown(body, { key: 'Escape', isComposing: true });
  expect(toggle).toHaveAttribute('aria-expanded', 'true');
  fireEvent.keyDown(body, { key: 'Escape' });
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  expect(toggle).toHaveFocus();
  expect(useViewStore.getState().sidebarWidth).toBe(146);
  expect(localStorage.getItem('gladoffice-pdf-view-preferences')).toBe(preferences);
});
