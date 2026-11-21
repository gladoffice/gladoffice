// SPDX-License-Identifier: Apache-2.0
import { afterEach } from 'vitest';
import { renderSvelte, cleanupSvelte } from './svelte-render';
import { beforeAll, describe, expect, it } from 'vitest';
import { screen } from '@testing-library/dom';
import EditTab from '@/app/components/ribbon/tabs/EditTab.svelte';
import { initI18n } from '@/app/i18n.svelte';

describe('EditTab', () => {
  beforeAll(() => initI18n());

  it('renders every group, without its own Undo and Redo, while nothing is loaded', () => {
    renderSvelte(EditTab, {});
    for (const label of ['Font', 'Paragraph', 'Insert', 'Image', 'Arrange', 'Object']) {
      expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    }
    // Undo and Redo are quick access, beside File (docs/spec/shell.md, Quick access)
    expect(screen.queryByText('History')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
    expect(screen.getByTestId('edit-delete')).toBeDisabled();
    expect(screen.getByTestId('edit-type-text')).toBeEnabled();
  });
});

afterEach(cleanupSvelte);
