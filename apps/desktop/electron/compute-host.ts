// SPDX-License-Identifier: Apache-2.0
// The main process's side of native compute (docs/spec/desktop-electron.md, The compute
// process): it starts the utility process and hands out ports to it, and never sees a byte of
// a call.

/** The parts of Electron's `UtilityProcess` used here. */
export interface ComputeChild {
  postMessage(message: unknown, transfer?: unknown[]): void
  once(event: 'exit', listener: (code: number) => void): unknown
  kill(): boolean
}

const MAX_CRASHES = 3

export class ComputeHost<Port> {
  private child: ComputeChild | null = null
  private crashes = 0

  constructor(
    private readonly fork: () => ComputeChild,
    private readonly channel: () => { port1: Port; port2: Port },
  ) {}

  /** A new port to the compute process for the page, starting the process when none runs. */
  port(): Port {
    if (this.crashes >= MAX_CRASHES)
      throw new Error('Native compute stopped after three crashes; the app uses its web paths.')
    const child = (this.child ??= this.start())
    const { port1, port2 } = this.channel()
    child.postMessage({ type: 'port' }, [port1])
    return port2
  }

  pageLoading(): void {
    this.child?.postMessage({ type: 'page-loading' })
  }

  stop(): void {
    const child = this.child
    this.child = null
    child?.kill()
  }

  private start(): ComputeChild {
    const child = this.fork()
    child.once('exit', () => {
      // `stop` forgets its child first, so only an end nobody asked for counts
      if (this.child !== child) return
      this.child = null
      this.crashes += 1
    })
    return child
  }
}
