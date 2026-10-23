// SPDX-License-Identifier: Apache-2.0
import { fireEvent, within } from '@testing-library/dom';
import { flushSync, mount, unmount } from 'svelte';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import PropertiesPanel from '@/app/components/panels/PropertiesPanel.svelte';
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
const mounted: ReturnType<typeof mount>[] = [];
function setup() {
  const target = document.createElement('div');
  document.body.append(target);
  mounted.push(mount(PropertiesPanel, { target }));
  flushSync();
  return { ...within(target), container: target };
}

afterEach(async () => {
  for (const item of mounted.splice(0)) await unmount(item);
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  localStorage.clear();
});

it('PDF narrow properties collapse preserves focus and viewing preferences', () => {
  const view = setup();
  const panel = view.getByTestId('properties-panel');
  const body = view.getByTestId('properties-body');
  const toggle = view.getByTestId('properties-toggle');
  const preferences = localStorage.getItem('gladoffice-pdf-view-preferences');
  expect(panel).toHaveClass('max-h-[40%]', 'sm:w-[240px]');
  expect(toggle).toHaveAttribute('aria-expanded', 'true');
  toggle.focus();
  fireEvent.click(toggle);
  flushSync();
  expect(toggle).toHaveAccessibleName('Properties');
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  expect(toggle).toHaveFocus();
  expect(body).toHaveClass('hidden', 'sm:block');
  expect(body).toBeInTheDocument();
  fireEvent.click(toggle);
  flushSync();
  expect(toggle).toHaveAttribute('aria-expanded', 'true');
  fireEvent.keyDown(body, { key: 'Escape', isComposing: true });
  flushSync();
  expect(toggle).toHaveAttribute('aria-expanded', 'true');
  fireEvent.keyDown(body, { key: 'Escape' });
  flushSync();
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  expect(toggle).toHaveFocus();
  expect(useViewStore.getState().sidebarWidth).toBe(146);
  expect(localStorage.getItem('gladoffice-pdf-view-preferences')).toBe(preferences);
});
