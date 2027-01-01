// SPDX-License-Identifier: Apache-2.0
// The token of a target of the Publish dialog: whether one is kept, and the field for a new one.
import type { PublishReason, PublishStatus } from '@gladoffice/platform/publish-site'
import { tokenShown } from '@gladoffice/platform/sign-in'

export abstract class TokenTarget {
  token = $state('')
  status = $state.raw<PublishStatus>()
  /** the desktop app's: without a keychain it says how long the token stays */
  readonly sessionNote: boolean = true
  /** the kept token did not do: another is asked for */
  private refused = $state(false)
  readonly asksToken = $derived(!!this.status && (!this.status.token || this.refused))
  /** somebody is signed in, in place of a token (docs/spec/publish-sign-in.md) */
  readonly signedIn = $derived(this.status?.as !== undefined)
  /** the person pastes a token though there is a sign-in */
  byToken = $state(false)
  /** the one typed in; none: the kept one goes */
  protected readonly given = $derived(
    this.asksToken && tokenShown(this.status, this.byToken) ? this.token.trim() : undefined,
  )
  readonly hasToken = $derived(!!this.status && (!this.asksToken || !!this.given))
  readonly kept = $derived(!!this.status?.token && !this.signedIn)

  constructor(
    private readonly keeper: { status(): Promise<PublishStatus>; forget(): Promise<unknown> },
  ) {
    void this.readStatus()
  }

  private readStatus(): Promise<void> {
    return this.keeper.status().then(
      (status) => void (this.status = status),
      () => void (this.status = { token: false, session: false }),
    )
  }

  protected refuse(failed: PublishReason, reasons: PublishReason[]) {
    if (failed === 'signed-out') void this.readStatus()
    // until another token has published: one just typed is kept only then
    this.refused ||= !this.signedIn && reasons.includes(failed)
  }

  /** a token has published, or somebody signed in or out */
  async accepted(): Promise<void> {
    this.token = ''
    this.refused = false
    await this.readStatus()
  }

  async forget() {
    try {
      await this.keeper.forget()
    } finally {
      await this.readStatus()
    }
  }
}
