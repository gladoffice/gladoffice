import { beforeAll, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Tooltip } from 'radix-ui';
import { EditTab } from '@/app/components/ribbon/tabs/EditTab';
import { initI18n } from '@/app/i18n';

describe('EditTab', () => {
  beforeAll(() => initI18n());

  it('renders every group with history disabled while nothing is loaded', () => {
    render(
      <Tooltip.Provider>
        <EditTab />
      </Tooltip.Provider>,
    );
    for (const label of ['History', 'Font', 'Paragraph', 'Insert', 'Image', 'Arrange', 'Object']) {
      expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    }
    expect(screen.getByTestId('edit-undo')).toBeDisabled();
    expect(screen.getByTestId('edit-delete')).toBeDisabled();
    expect(screen.getByTestId('edit-type-text')).toBeEnabled();
  });
});
