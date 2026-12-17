// SPDX-License-Identifier: Apache-2.0
/**
 * The shell's one history queue (docs/spec/libraries.md, 3; shell.md, Addresses): every
 * pushState, replaceState and Back the shell makes goes through here. A Back is a traversal
 * the browser finishes later; while one is under way, the next operations wait for it to land
 * (its popstate, or the hashchange after it that the shell follows) and then run in order, so
 * none of them acts on the entry being left. With no traversal under way an operation runs at
 * once, as a plain history call would.
 */

/** a traversal is under way: operations wait in `waiting` */
let traversing = false
const waiting: (() => void)[] = []

function run(operation: () => void): void {
  if (traversing) waiting.push(operation)
  else operation()
}

function drain(): void {
  while (!traversing && waiting.length) waiting.shift()!()
}

/**
 * a new entry, `url` (its state: what the entry records, such as a template depth); a
 * function state is computed when the push runs, from the entry it is pushed over then
 */
export function historyPush(url: string, state: unknown = null): void {
  run(() => history.pushState(typeof state === 'function' ? state() : state, '', url))
}

/** the current entry becomes `url`, keeping its state unless one is given */
export function historyReplace(url: string, state?: unknown): void {
  run(() => history.replaceState(state === undefined ? history.state : state, '', url))
}

/** run `step` once every traversal before it has landed (a check of where history is) */
export function historyStep(step: () => void): Promise<void> {
  return new Promise((done) =>
    run(() => {
      step()
      done()
    }),
  )
}

/** `steps` entries back; resolves once the browser has landed there, however long it takes */
export function historyBack(steps = 1): Promise<void> {
  if (steps < 1) return Promise.resolve()
  return new Promise((done) =>
    run(() => {
      traversing = true
      const from = location.hash
      let timer: ReturnType<typeof setTimeout> | undefined
      const landed = () => {
        clearTimeout(timer)
        removeEventListener('hashchange', landed)
        traversing = false
        done()
        drain()
      }
      // a changed hash: the browser fires hashchange a task after popstate, and the shell
      // follows the address there (App.svelte), so the Back has landed only after that. The
      // browser compares with the address just before the Back, which a history call outside
      // this queue may have changed: then no hashchange comes, and the timer lands it.
      addEventListener(
        'popstate',
        () => {
          if (location.hash === from) return landed()
          addEventListener('hashchange', landed, { once: true })
          timer = setTimeout(landed, 100)
        },
        { once: true },
      )
      if (steps === 1) history.back()
      else history.go(-steps)
    }),
  )
}
