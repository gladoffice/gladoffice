// SPDX-License-Identifier: Apache-2.0
// The system dialogs answered by the test, as dialogs.test.ts stubs them, but in the running
// main process: what each was asked is kept, and the next answer given (none: cancelled).
import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join, parse, relative, sep } from 'node:path'
import { expect, type ElectronApplication, type Page } from '@playwright/test'
import { editor, fileMenuItem, repoRoot } from '../web/helpers'

interface Asked {
  kind: 'open' | 'save' | 'message'
  defaultPath?: string
  properties?: string[]
  buttons?: string[]
}

/** The answers, in order: paths for an open dialog, a path for a save, a button's index. */
type Answer = string[] | string | number | null

type Store = { answers: Answer[]; asked: Asked[] }

export async function stubDialogs(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ dialog }) => {
    const store: Store = { answers: [], asked: [] }
    ;(globalThis as { e2eDialogs?: Store }).e2eDialogs = store
    // the window comes first when the main process names one
    const options = (args: unknown[]) => args[args.length - 1] as Record<string, unknown>
    dialog.showOpenDialog = (async (...args: unknown[]) => {
      const { defaultPath, properties } = options(args)
      store.asked.push({ kind: 'open', defaultPath, properties } as Asked)
      const answer = store.answers.shift()
      return Array.isArray(answer)
        ? { canceled: false, filePaths: answer }
        : { canceled: true, filePaths: [] }
    }) as typeof dialog.showOpenDialog
    dialog.showSaveDialog = (async (...args: unknown[]) => {
      const { defaultPath, properties } = options(args)
      store.asked.push({ kind: 'save', defaultPath, properties } as Asked)
      const answer = store.answers.shift()
      return typeof answer === 'string'
        ? { canceled: false, filePath: answer }
        : { canceled: true, filePath: '' }
    }) as typeof dialog.showSaveDialog
    dialog.showMessageBox = (async (...args: unknown[]) => {
      store.asked.push({ kind: 'message', buttons: options(args).buttons } as Asked)
      const answer = store.answers.shift()
      return { response: typeof answer === 'number' ? answer : 1, checkboxChecked: false }
    }) as typeof dialog.showMessageBox
  })
}

export async function answerDialogs(app: ElectronApplication, ...answers: Answer[]) {
  await app.evaluate(
    (_, given) => void (globalThis as { e2eDialogs?: Store }).e2eDialogs!.answers.push(...given),
    answers,
  )
}

export async function dialogsAsked(app: ElectronApplication): Promise<Asked[]> {
  return app.evaluate(() => (globalThis as { e2eDialogs?: Store }).e2eDialogs!.asked)
}

/** A command through the preload as the page calls it: its answer, or its refusal's text. */
export async function invoke(
  page: Page,
  command: string,
  args?: Record<string, unknown>,
  body?: string,
): Promise<{ ok: unknown } | { error: string }> {
  return page.evaluate(
    async ({ command, args, body }) => {
      type Desktop = { invoke(c: string, a?: unknown, b?: Uint8Array): Promise<unknown> }
      const desktop = (window as unknown as { gladofficeDesktop: Desktop }).gladofficeDesktop
      try {
        const ok = await desktop.invoke(
          command,
          args,
          body === undefined ? undefined : new TextEncoder().encode(body),
        )
        // bytes come back as text, so the test compares them with the file's
        const bytes =
          ok instanceof ArrayBuffer || ok instanceof Uint8Array ? new Uint8Array(ok) : null
        return { ok: bytes ? new TextDecoder().decode(bytes) : (ok ?? null) }
      } catch (error) {
        return { error: String(error) }
      }
    },
    { command, args, body },
  )
}

/** Home is shown and the first run's update question, which opens over it, is closed. */
export async function homeReady(page: Page): Promise<void> {
  await expect(page.locator('.create-card.image')).toBeVisible()
  await closeUpdateQuestion(page)
}

/** Closed, the first run's question stays unanswered (desktop-electron.md, First run). */
export async function closeUpdateQuestion(page: Page): Promise<void> {
  const question = page.locator('#update-setting-prompt[open]')
  const close = () =>
    question
      .locator('[data-close]')
      .click()
      .catch(() => undefined)
  await question.waitFor({ timeout: 10_000 }).then(close, () => undefined)
  // on a slow machine it opens after the wait, or the page answers no click for as long: then
  // it is closed when it is in an action's way
  await page.addLocatorHandler(question, close)
}

/** `file` opened from Home through the stubbed open dialog, in Code & Text */
export async function openText(app: ElectronApplication, page: Page, file: string) {
  await answerDialogs(app, [file])
  const home = page.getByRole('button', { name: 'Open or drop a file', exact: false })
  if (await home.isVisible()) await home.click()
  else await fileMenuItem(page, /^Open…/)
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText(basename(file, '.txt'))
  return editor(page, 'code')
}

/** `file` opened and edited: its tab has unsaved changes */
export async function editText(app: ElectronApplication, page: Page, file: string, text: string) {
  const code = await openText(app, page, file)
  await code.locator('.cm-line').last().click()
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.type(text)
  await expect(page.locator('.tab.is-dirty', { hasText: basename(file) })).toHaveCount(1)
}

/** the unsaved-changes question, about `name`, answered with `button` */
export async function answerClose(page: Page, name: string, button: string) {
  const question = page.locator('#close-dialog')
  await expect(question).toBeVisible()
  await expect(question.locator('#close-message')).toContainText(name)
  await question.getByRole('button', { name: button, exact: true }).click()
}

/**
 * A new folder the folder dialog accepts: it refuses a folder inside a hidden one
 * (dialogs.ts, refusedFolder), and a TMPDIR such as ~/.cache/… is one, so then the nearest
 * writable folder above the first hidden one holds it. Never inside the checkout (a TMPDIR of
 * <checkout>/.cache/…): the Git-folder tests need a folder outside any repository.
 */
export async function pickableTemp(prefix: string): Promise<string> {
  const real = await realpath(tmpdir())
  const { root } = parse(real)
  const names = relative(root, real).split(sep)
  const hidden = names.findIndex((name) => name.startsWith('.'))
  let base = hidden < 0 ? real : join(root, ...names.slice(0, hidden))
  const checkout = await realpath(repoRoot)
  const inside = relative(checkout, base)
  if (!inside.startsWith('..') && !isAbsolute(inside)) base = dirname(checkout)
  for (;;) {
    try {
      return await mkdtemp(join(base, prefix))
    } catch (error) {
      if (dirname(base) === base) throw error
      base = dirname(base)
    }
  }
}

// the folder may sit outside the temp dir (pickableTemp), so only the exact path it returned goes
export const removePickableTemp = (path: string): Promise<void> =>
  rm(path, { recursive: true, force: true })
