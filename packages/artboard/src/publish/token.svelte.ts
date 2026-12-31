// SPDX-License-Identifier: Apache-2.0
// The token of a target of the Publish dialog: whether one is kept, and the field for a new one.
import type { PublishReason, PublishStatus } from '@gladoffice/platform/publish-site'

export abstract class TokenTarget {
  token = $state('')
  status = $state.raw<PublishStatus>()
  /** the kept token did not do: another is asked for */
  private refused = $state(false)
  readonly asksToken = $derived(!!this.status && (!this.status.token || this.refused))
  readonly hasToken = $derived(!!this.status && (!this.asksToken || !!this.token.trim()))
  readonly kept = $derived(!!this.status?.token)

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

  /** the one typed in; none: the kept one goes */
  protected given = () => (this.asksToken ? this.token.trim() : undefined)

  protected refuse(failed: PublishReason, reasons: PublishReason[]) {
    // until another token has published: one just typed is kept only then
    this.refused ||= reasons.includes(failed)
  }

  protected async accepted(): Promise<void> {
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
