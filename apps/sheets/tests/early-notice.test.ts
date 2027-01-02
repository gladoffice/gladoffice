// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A notice of the grid in its first moments (docs/spec/editors/spreadsheet-screen.md;
// patches/@univerjs%2Fui).
import { Injector, LocaleService, ThemeService } from '@univerjs/core'
import { DesktopNotificationService, UIPartsService } from '@univerjs/ui'
import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { EMPTY } from 'rxjs'
import { expect, it, vi } from 'vitest'

it('a notice shown before the notices are on the page waits for them', async () => {
  const injector = new Injector([
    [LocaleService, { useValue: { direction$: EMPTY } }],
    [ThemeService, { useValue: { darkMode$: EMPTY } }],
  ])
  const parts = new UIPartsService()
  const notices = new DesktopNotificationService(injector, parts)
  notices.show({ type: 'warning', title: 'Clipboard', content: 'Please allow it' })

  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  const [List] = parts.getComponents('global')
  root.render(createElement(List!))
  await vi.waitFor(() =>
    expect(host.querySelector('[data-sonner-toast]')?.textContent).toContain('Please allow it'),
  )
  notices.show({ title: 'Second', content: 'shown at once' })
  await vi.waitFor(() => expect(host.textContent).toContain('shown at once'))
  expect(host.querySelectorAll('[data-sonner-toast]')).toHaveLength(2)
  root.unmount()
})
