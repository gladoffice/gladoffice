import { describe, expect, it, beforeAll } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { Tooltip } from 'radix-ui';
import { Ribbon } from '@/app/components/ribbon/Ribbon';
import { initI18n } from '@/app/i18n';
import { useViewStore } from '@/app/stores/viewStore';

describe('Ribbon', () => {
  beforeAll(() => initI18n());

  it('renders the Nitro-style tabs and switches on click', () => {
    render(
      <Tooltip.Provider>
        <Ribbon />
      </Tooltip.Provider>,
    );
    for (const label of ['Home', 'Convert', 'Review', 'Forms', 'Protect', 'Page Layout']) {
      expect(screen.getByRole('tab', { name: label })).toBeInTheDocument();
    }
    expect(screen.getByRole('button', { name: 'File' })).toHaveClass('gladoffice-file-menu-trigger');
    fireEvent.click(screen.getByRole('tab', { name: 'Review' }));
    expect(useViewStore.getState().tab).toBe('review');
    expect(screen.getByText('Sticky note')).toBeInTheDocument();
  });
});
