import { render } from '@testing-library/svelte'
import { describe, expect, it } from 'vitest'
import App from './App.svelte'

describe('App', () => {
  it('renders the editor shell', () => {
    const { container } = render(App)

    expect(container.textContent).toContain('SVG Editor')
    expect(
      container.querySelector('[aria-label="800 by 600 artboard"]'),
    ).not.toBeNull()
  })
})
