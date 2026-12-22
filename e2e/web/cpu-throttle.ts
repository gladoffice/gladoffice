// SPDX-License-Identifier: Apache-2.0
// GLADOFFICE_E2E_CPU_THROTTLE=<rate> slows every page's CPU in Chromium by that factor, so a new
// test can be checked under CI-like slowness (docs/testing/e2e.md, Slow CPU).
import playwright from 'playwright'
import type { BrowserContext, Frame, Page } from '@playwright/test'

export function cpuThrottleRate(
  value = process.env.GLADOFFICE_E2E_CPU_THROTTLE,
): number | undefined {
  if (!value) return undefined
  const rate = Number(value)
  if (!(rate >= 1))
    throw new Error(`GLADOFFICE_E2E_CPU_THROTTLE must be a number ≥ 1, not ${value}`)
  return rate
}

async function throttle(context: BrowserContext, target: Page | Frame, rate: number) {
  // The session stays open: closing it would drop its emulation.
  const session = await context.newCDPSession(target)
  await session.send('Emulation.setCPUThrottlingRate', { rate })
}

function throttlePage(context: BrowserContext, page: Page, rate: number) {
  // Rethrown, so an unhandled rejection: Playwright then fails the running test. A pass at full
  // speed would count as one under the slow CPU.
  const failed = (error: Error) => {
    if (page.isClosed() || /has been closed|Target closed/.test(error.message)) return
    throw new Error(`CPU throttle not applied to ${page.url()}: ${error.message}`)
  }
  void throttle(context, page, rate).catch(failed)
  // The rate holds for one renderer process; an out-of-process (cross-site or isolated sandboxed)
  // frame has its own, which a same-process frame refuses a session for.
  page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame()) return
    void throttle(context, frame, rate).catch((error: Error) => {
      if (!frame.isDetached() && !/separate CDP session/.test(error.message)) failed(error)
    })
  })
}

const ignoredOn = new Set<string>()

// Playwright's client instrumentation is the one hook that sees every context, the fixture's and
// those specs make with browser.newContext(), without a fixture in each of the specs.
export function installCpuThrottle() {
  const rate = cpuThrottleRate()
  if (!rate) return
  const instrumentation = (
    playwright as unknown as { _instrumentation?: { addListener(listener: object): void } }
  )._instrumentation
  if (!instrumentation)
    throw new Error('GLADOFFICE_E2E_CPU_THROTTLE: this Playwright has no client instrumentation')
  instrumentation.addListener({
    runAfterCreateBrowserContext: async (context: BrowserContext) => {
      const name = context.browser()?.browserType().name() ?? 'unknown'
      if (name !== 'chromium') {
        if (!ignoredOn.has(name))
          console.log(`GLADOFFICE_E2E_CPU_THROTTLE is ignored on ${name} (Chromium only)`)
        ignoredOn.add(name)
        return
      }
      for (const page of context.pages()) throttlePage(context, page, rate)
      context.on('page', (page) => throttlePage(context, page, rate))
    },
  })
}
