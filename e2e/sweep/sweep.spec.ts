// SPDX-License-Identifier: Apache-2.0
// The UI sweep (docs/testing/ui-sweep.md): every kind, light and dark, desktop and phone; it
// clicks what opens UI and records what looks wrong. A report, not a gate: a test fails only
// when the sweep itself crashes.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test, type Browser, type BrowserContext, type Frame, type Page } from '@playwright/test'
import { fallbackFileApis, isReportOnlyNotice, keepColorScheme, type Kind } from '../web/helpers'
import {
  clickControl,
  clickable,
  plain,
  closeOverlays,
  covered,
  editorRoot,
  menuItems,
  overlays,
  topControls,
  type Found,
  type Overlay,
  type Root,
} from './clicker'
import { deniedReason, opensUi } from './deny'
import { outDir, testUrl } from './out'
import { probeDocument, probeFindings } from './probe'
import { slug, type Finding, type KindStats } from './report'
import { isIsland, openSample, sweptKinds } from './samples'

interface State {
  scheme: 'light' | 'dark'
  name: 'desktop' | 'phone'
  width: number
  height: number
}
const allStates: State[] = [
  { scheme: 'light', name: 'desktop', width: 1280, height: 800 },
  { scheme: 'dark', name: 'desktop', width: 1280, height: 800 },
  { scheme: 'light', name: 'phone', width: 390, height: 844 },
  { scheme: 'dark', name: 'phone', width: 390, height: 844 },
]
const wantedStates = process.env.GLADOFFICE_SWEEP_STATES?.split(',').map((s) => s.trim())
const states = allStates.filter(
  (s) => !wantedStates?.length || wantedStates.includes(`${s.scheme}-${s.name}`),
)
const kindMinutes = Number(process.env.GLADOFFICE_SWEEP_KIND_MINUTES ?? 2.5)
/** menu items tried per menu, one level deep */
const itemsPerMenu = 14

/** an error's first line and, for a Playwright action, the last line of its call log (the why) */
const firstLine = (error: unknown) => {
  const lines = String(error instanceof Error ? error.message : error)
    // eslint-disable-next-line no-control-regex -- the terminal colours of expect's messages
    .replace(/\u001b\[\d+m/g, '')
    .split('\n')
  const why = lines
    .filter((line) => /^\s+- /.test(line))
    .map((line) => line.trim().slice(2))
    .filter((line) => !/^(retrying|waiting \d+ms)/.test(line))
    .pop()
  return (lines[0] + (why ? ` (${why})` : '')).slice(0, 300)
}

/** a click another element took: often a panel the sweep opened and could not close */
const blocked = (message: string) =>
  /intercepts pointer events/.test(message) ? 'covered, perhaps by the sweep' : undefined

/** a console message without what changes between runs: query strings, line numbers */
const steady = (text: string) =>
  text
    .replace(/\?[tv]=[\w.-]+/g, '')
    .replace(/:\d+:\d+\b/g, '')
    .replace(/\s+/g, ' ')
    .slice(0, 240)

interface Session {
  context: BrowserContext
  page: Page
  root: Root
  /** the editor element in the page: gone or hidden means the click left the editor */
  host: string
}

class KindSweep {
  findings: Finding[] = []
  stats: KindStats = { states: 0, clicks: 0, denied: 0, ms: 0 }
  private label = 'open'
  private n = 0
  private prefix = ''
  /** the keys of the controls this state has clicked or passed over */
  private done = new Set<string>()

  constructor(
    private browser: Browser,
    private kind: Kind,
    private dir: string,
  ) {}

  private get stateName() {
    return `${this.prefix}-${this.n}-${slug(this.label)}`
  }

  private note(type: Finding['type'], target: string, detail: string, note?: string) {
    this.findings.push({ kind: this.kind, type, target, detail, note, state: this.stateName })
  }

  private async open(state: State): Promise<Session> {
    const chromium = this.browser.browserType().name() === 'chromium'
    const context = await this.browser.newContext({
      baseURL: testUrl(),
      viewport: { width: state.width, height: state.height },
      colorScheme: state.scheme,
      deviceScaleFactor: 1,
      isMobile: chromium && state.name === 'phone',
      hasTouch: state.name === 'phone',
      acceptDownloads: false,
    })
    const page = await context.newPage()
    // a link to another site or a new window: closed at once
    page.on('popup', (popup) => void popup.close().catch(() => undefined))
    page.on('console', (message) => {
      if (message.type() !== 'error' || isReportOnlyNotice(message.text())) return
      this.note('console-error', steady(message.text()), `console error after "${this.label}"`)
    })
    page.on('pageerror', (error) =>
      this.note('console-error', steady(error.message), `page error after "${this.label}"`),
    )
    page.on('dialog', (dialog) => void dialog.dismiss().catch(() => undefined))
    page.on('filechooser', () => undefined)
    page.setDefaultTimeout(20_000)
    await fallbackFileApis(page)
    await keepColorScheme(page, state.scheme)
    await openSample(page, this.kind)
    const root = await editorRoot(page, this.kind)
    const panel = `[id="${await page.locator('.editor-panel:not([hidden])').getAttribute('id')}"]`
    const host = `${panel} ${isIsland(this.kind) ? 'iframe' : '.editor-page'}[data-editor-kind="${this.kind}"]`
    // let late layout and fonts settle before the first probe
    await page.waitForTimeout(800)
    return { context, page, root, host }
  }

  private async capture(session: Session, label: string) {
    this.label = label
    this.n++
    this.stats.states++
    const file = `${this.stateName}.png`
    const screenshot = `${this.kind}/${file}`
    await session.page
      .screenshot({ path: join(this.dir, file), animations: 'disabled', timeout: 15_000 })
      .catch((error) => this.note('click-failed', 'screenshot', firstLine(error)))
    const { page, root } = session
    const frames =
      root.frame === page.mainFrame() ? [page.mainFrame()] : [page.mainFrame(), root.frame]
    for (const frame of frames) {
      const probe = await frame
        .evaluate(probeDocument, frame !== page.mainFrame())
        .catch((error) => {
          this.note('click-failed', 'probe', firstLine(error))
          return null
        })
      if (probe) this.findings.push(...probeFindings(probe, this.kind, this.stateName, screenshot))
    }
  }

  private alive = (session: Session) =>
    session.page
      .locator(session.host)
      .isVisible()
      .catch(() => false)

  private describe = (control: Found) =>
    `${control.attrs.role ?? 'button'} "${control.name.slice(0, 60)}"${control.attrs.class ? ` .${control.attrs.class.split(/\s+/)[0]}` : ''}`

  /** one state: open the sample, probe at rest, then every control that opens UI */
  async state(state: State, deadline: number): Promise<void> {
    this.prefix = `${state.scheme}-${state.width}`
    this.n = 0
    this.label = 'open'
    let session: Session
    try {
      session = await this.open(state)
    } catch (error) {
      this.note('open-failed', 'editor', firstLine(error))
      return
    }
    try {
      await this.capture(session, 'at rest')
      const done = (this.done = new Set<string>())
      while (Date.now() < deadline) {
        if (!(await this.alive(session))) session = await this.reopen(session, state)
        const controls = await topControls(session.root).catch(() => [] as Found[])
        const todo = controls.filter((c) => !done.has(c.key))
        for (const control of todo)
          if (!clickable(control) && !plain(control)) {
            done.add(control.key)
            if (deniedReason(control)) this.stats.denied++
          }
        // what says it opens UI first, then plain buttons, a tab last: its panel's own
        // controls first, while they are showing
        const next =
          todo.find((c) => clickable(c) && c.attrs.role !== 'tab') ??
          todo.find(plain) ??
          todo.find(clickable)
        if (!next) break
        done.add(next.key)
        session = await this.control(session, state, next, controls, deadline)
      }
      if (Date.now() >= deadline)
        this.stats.stopped = 'the time cap (GLADOFFICE_SWEEP_KIND_MINUTES)'
    } finally {
      await session.context.close().catch(() => undefined)
    }
  }

  private async reopen(session: Session, state: State): Promise<Session> {
    await session.context.close().catch(() => undefined)
    const label = this.label
    const fresh = await this.open(state)
    this.label = label
    return fresh
  }

  /** the control by its key, as the editor shows it now */
  private find = async (session: Session, key: string) =>
    (await topControls(session.root).catch(() => [] as Found[])).find((c) => c.key === key)

  private expandedNow = (session: Session, control: Found) =>
    session.root.frame
      .locator(`[data-sweep-id="${control.id}"]`)
      .getAttribute('aria-expanded', { timeout: 1000 })
      .catch(() => null)

  /**
   * Click one control and capture what it opened; then the items of the menu it opened, or the
   * new controls of the fold or panel it expanded, one level deep.
   */
  private async control(
    session: Session,
    state: State,
    control: Found,
    before: Found[],
    deadline: number,
  ): Promise<Session> {
    const { page } = session
    const rest = await overlays(page, session.root)
    this.label = control.name || control.key
    try {
      await clickControl(session.root.frame, control)
    } catch (error) {
      // hidden since it was listed (a fold or a panel closed again): nothing to report
      if (!/element is not visible|element is outside of the viewport/.test(firstLine(error)))
        this.note(
          'click-failed',
          this.describe(control),
          `could not click: ${firstLine(error)}`,
          blocked(firstLine(error)),
        )
      return session
    }
    this.stats.clicks++
    await page.waitForTimeout(plain(control) ? 250 : 400)
    // a control that works first (a conversion) says so with aria-busy: wait it out, so that
    // what it does (a new tab) is not blamed on the next click
    await session.root.frame
      .locator(`[data-sweep-id="${control.id}"][aria-busy="true"]`)
      .waitFor({ state: 'detached', timeout: 15_000 })
      .catch(() => undefined)
    if (!(await this.alive(session))) {
      this.note('click-failed', this.describe(control), 'the click left the editor', 'reopened')
      return this.reopen(session, state)
    }
    const opened = (await overlays(page, session.root)).filter(
      (o) => !rest.some((r) => r.id === o.id),
    )
    const expanded = await this.expandedNow(session, control)
    const cover = await covered(session.root)
    // a plain button that showed a panel or a bar: new controls appeared
    const seen = new Set(before.map((c) => c.key))
    const appeared =
      plain(control) &&
      !opened.length &&
      !cover &&
      (await topControls(session.root).catch(() => [] as Found[])).some((c) => !seen.has(c.key))
    if (opened.length || cover || appeared || control.attrs.role === 'tab' || expanded === 'true')
      await this.capture(session, control.name)
    const menu = opened[opened.length - 1]
    if (menu && (await this.isMenu(menu))) {
      const items = await menuItems(menu).catch(() => [] as Found[])
      session = await this.items(session, state, control, 'menu', items, rest, deadline)
    } else if (expanded === 'true' && !opened.length) {
      const inner = (await topControls(session.root).catch(() => [] as Found[])).filter(
        (c) => !seen.has(c.key),
      )
      session = await this.items(session, state, control, 'fold', inner, rest, deadline)
    }
    if (!(await closeOverlays(page, session.root, rest))) {
      this.note(
        'click-failed',
        this.describe(control),
        'Escape and Cancel left it open',
        'reopened',
      )
      return this.reopen(session, state)
    }
    // a panel a plain button showed and Escape left: its own click again hides it
    if (appeared) {
      const now = await this.find(session, control.key)
      const still = (await topControls(session.root).catch(() => [] as Found[])).some(
        (c) => !seen.has(c.key),
      )
      if (now && still) {
        await clickControl(session.root.frame, now).catch(() => undefined)
        await page.waitForTimeout(200)
      }
    }
    // an expander that Escape leaves open (a ribbon fold, a side panel): its own click closes it
    if (expanded === 'true' && control.attrs['aria-expanded'] !== 'true') {
      const now = await this.find(session, control.key)
      if (now && (await this.expandedNow(session, now)) === 'true') {
        await clickControl(session.root.frame, now).catch(() => undefined)
        await page.waitForTimeout(200)
      }
    }
    return session
  }

  /** an expanded control without an overlay: Escape, then its own click; false when it stays */
  private async collapse(session: Session, control: Found): Promise<boolean> {
    for (const step of ['Escape', 'click'] as const) {
      if ((await this.expandedNow(session, control)) !== 'true') return true
      if (step === 'Escape') await session.page.keyboard.press('Escape')
      else await clickControl(session.root.frame, control).catch(() => undefined)
      await session.page.waitForTimeout(250)
    }
    return (await this.expandedNow(session, control)) !== 'true'
  }

  private isMenu = (overlay: Overlay) =>
    overlay.frame
      .locator(`[data-sweep-overlay="${overlay.id}"]`)
      .getAttribute('role', { timeout: 1000 })
      .then((role) => role === 'menu')
      .catch(() => false)

  /** shows the menu or fold again and finds the item in it by its key */
  private async again(
    session: Session,
    control: Found,
    mode: 'menu' | 'fold',
    item: Found,
    rest: Overlay[],
  ): Promise<{ frame: Frame; target: Found } | null> {
    const { page } = session
    const now = await this.find(session, control.key)
    if (!now) return null
    if (mode === 'fold') {
      if ((await this.expandedNow(session, now)) !== 'true') {
        await clickControl(session.root.frame, now)
        await page.waitForTimeout(300)
      }
      const target = await this.find(session, item.key)
      return target ? { frame: session.root.frame, target } : null
    }
    await clickControl(session.root.frame, now)
    await page.waitForTimeout(300)
    const menu = (await overlays(page, session.root))
      .filter((o) => !rest.some((r) => r.id === o.id))
      .pop()
    const target = menu && (await menuItems(menu)).find((i) => i.key === item.key)
    return menu && target ? { frame: menu.frame, target } : null
  }

  private async items(
    session: Session,
    state: State,
    control: Found,
    mode: 'menu' | 'fold',
    all: Found[],
    rest: Overlay[],
    deadline: number,
  ): Promise<Session> {
    this.stats.denied += all.filter((i) => opensUi(i) && deniedReason(i)).length
    for (const item of all) this.done.add(item.key)
    const items = all.filter(clickable).slice(0, itemsPerMenu)
    for (const [i, item] of items.entries()) {
      if (Date.now() >= deadline) break
      const { page } = session
      this.label = `${control.name} › ${item.name}`
      // a menu closes on its item's click: close what is open and show it again
      if (mode === 'menu' || i > 0)
        if (!(await closeOverlays(page, session.root, rest))) {
          session = await this.reopen(session, state)
          continue
        }
      try {
        const found =
          mode === 'fold' && i === 0
            ? { frame: session.root.frame, target: item }
            : await this.again(session, control, mode, item, rest)
        // gone after its neighbour's click (a fold that changed): the sweep's loss, not a finding
        if (!found) continue
        await clickControl(found.frame, found.target)
      } catch (error) {
        if (!/element is not visible|element is outside of the viewport/.test(firstLine(error)))
          this.note(
            'click-failed',
            `${this.describe(control)} › ${this.describe(item)}`,
            firstLine(error),
            blocked(firstLine(error)),
          )
        continue
      }
      this.stats.clicks++
      await page.waitForTimeout(500)
      if (!(await this.alive(session))) {
        this.note('click-failed', this.describe(item), 'the click left the editor', 'reopened')
        session = await this.reopen(session, state)
        continue
      }
      const opened = (await overlays(page, session.root)).filter(
        (o) => !rest.some((r) => r.id === o.id),
      )
      // a dropdown in a fold that names no role (a gallery, a ribbon menu) shows as its trigger's
      // aria-expanded only
      const target = await this.find(session, item.key)
      const expanded =
        item.attrs['aria-expanded'] !== 'true' &&
        !!target &&
        (await this.expandedNow(session, target)) === 'true'
      if (opened.length || expanded || (await covered(session.root)))
        await this.capture(session, this.label)
      if (!(await closeOverlays(page, session.root, rest))) {
        this.note('click-failed', this.describe(item), 'Escape and Cancel left it open', 'reopened')
        session = await this.reopen(session, state)
        continue
      }
      if (expanded && target && !(await this.collapse(session, target)))
        this.note(
          'click-failed',
          this.describe(item),
          'Escape and its own click left it expanded',
          'reopened',
        )
    }
    return session
  }
}

for (const kind of sweptKinds())
  test(kind, async ({ browser }) => {
    test.setTimeout((kindMinutes + 4) * 60_000)
    const dir = join(outDir(), kind)
    rmSync(dir, { recursive: true, force: true })
    mkdirSync(dir, { recursive: true })
    const sweep = new KindSweep(browser, kind, dir)
    const started = Date.now()
    const end = started + kindMinutes * 60_000
    for (const [i, state] of states.entries()) {
      // each state gets an equal share of the time that is left
      const deadline = Date.now() + (end - Date.now()) / (states.length - i)
      try {
        await sweep.state(state, deadline)
      } catch (error) {
        sweep.findings.push({
          kind,
          type: 'click-failed',
          target: 'sweep',
          detail: `the state stopped: ${firstLine(error)}`,
          state: `${state.scheme}-${state.width}`,
        })
      }
    }
    sweep.stats.ms = Date.now() - started
    writeFileSync(
      join(dir, 'findings.json'),
      JSON.stringify({ kind, stats: sweep.stats, findings: sweep.findings }, null, 1),
    )
  })
