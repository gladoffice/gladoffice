// SPDX-License-Identifier: Apache-2.0
import { afterEach } from 'vitest';
import { renderSvelte, cleanupSvelte } from './svelte-render';
import { beforeAll, describe, expect, it } from 'vitest';
import { screen } from '@testing-library/dom';
import EditTab from '@/app/components/ribbon/tabs/EditTab.svelte';
import { initI18n } from '@/app/i18n';

describe('EditTab', () => {
  beforeAll(() => initI18n());

  it('renders every group with history disabled while nothing is loaded', () => {
    renderSvelte(EditTab, {});
    for (const label of ['History', 'Font', 'Paragraph', 'Insert', 'Image', 'Arrange', 'Object']) {
      expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    }
    expect(screen.getByTestId('edit-undo')).toBeDisabled();
    expect(screen.getByTestId('edit-delete')).toBeDisabled();
    expect(screen.getByTestId('edit-type-text')).toBeEnabled();
  });
});

afterEach(cleanupSvelte);
