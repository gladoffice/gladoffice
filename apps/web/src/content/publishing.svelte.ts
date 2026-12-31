// SPDX-License-Identifier: Apache-2.0
// How far a saved commit is on its way to the website (docs/spec/site-content.md, 1, After publishing).
import { PublishError } from '@gladoffice/cloud-storage/site'
import type { Site } from './site.svelte'

const EVERY = 10_000
/** without a build by then nobody tells us of one: a host that GitHub does not know of */
const FIRST_BUILD = 60_000
const LONGEST = 600_000

export class Publishing {
  /** `later`: it is not known when */
  step = $state<'saved' | 'building' | 'live' | 'failed' | 'later'>('saved')
  /** the page of the build that failed */
  page = $state<string>()
  readonly over = $derived(/live|failed|later/.test(this.step))
  private timer: ReturnType<typeof setTimeout> | undefined
  private readonly began = Date.now()

  constructor(
    private readonly site: Site,
    private readonly commit: string,
  ) {
    if (site.blind) this.step = 'later'
    else this.wait(3000)
  }

  private wait(time = EVERY) {
    this.timer = setTimeout(() => void this.look(), time)
  }
  private async look() {
    // a page nobody sees asks nothing
    if (document.hidden) return this.wait()
    try {
      const { state, page } = await this.site.content.build(this.commit)
      this.page = page
      if (state !== 'none') this.step = state
    } catch (error) {
      // the token may not read builds: no other right is asked for
      if (error instanceof PublishError && !/^(?:busy|offline)$/.test(error.reason)) {
        this.site.blind = true
        this.step = 'later'
      }
    }
    const time = Date.now() - this.began
    if (time > (this.step === 'saved' ? FIRST_BUILD : LONGEST) && !this.over) this.step = 'later'
    if (!this.over && this.timer !== undefined) this.wait()
  }
  stop() {
    clearTimeout(this.timer)
    this.timer = undefined
  }
}
