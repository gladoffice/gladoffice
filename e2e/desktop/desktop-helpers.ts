// SPDX-License-Identifier: Apache-2.0
// The system dialogs answered by the test, as dialogs.test.ts stubs them, but in the running
// main process: what each was asked is kept, and the next answer given (none: cancelled).
import { expect, type ElectronApplication, type Page } from '@playwright/test'

export interface Asked {
  kind: 'open' | 'save' | 'message'
  defaultPath?: string
  properties?: string[]
  buttons?: string[]
}

/** The answers, in order: paths for an open dialog, a path for a save, a button's index. */
export type Answer = string[] | string | number | null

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
  await question
    .waitFor({ timeout: 10_000 })
    .then(() => question.locator('[data-close]').click())
    .catch(() => undefined)
}
