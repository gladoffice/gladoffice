<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { PhoneShow } from './phone-show'
  import type { PresentPhone } from './present-phone.svelte'
  import PhoneRemote from './PhoneRemote.svelte'

  /** The phone remote's panel over Present, with the clock that Present itself does not show. */
  let {
    phone,
    startedAt,
    ...show
  }: { phone: PresentPhone; startedAt: number } & Omit<PhoneShow, 'elapsed' | 'now'> = $props()

  let now = $state(Date.now())
  $effect(() => {
    const timer = setInterval(() => (now = Date.now()), 1000)
    return () => clearInterval(timer)
  })
  const phoneShow: PhoneShow = {
    get doc() {
      return show.doc
    },
    get index() {
      return show.index
    },
    get ended() {
      return show.ended
    },
    get elapsed() {
      return Math.max(0, now - startedAt)
    },
    get now() {
      return now
    },
    get tools() {
      return show.tools
    },
    step: (move) => show.step(move),
    go: (index) => show.go(index),
  }
</script>

<!-- a click or a key in the panel turns no slide and reaches no editor behind the show -->
<div
  role="presentation"
  style="display: contents"
  onclick={(e) => e.stopPropagation()}
  onkeydown={(e) => e.stopPropagation()}
>
  <PhoneRemote
    show={phoneShow}
    close={phone.close}
    hidden={!phone.shown}
    audience
    onphone={phone.onphone}
  />
</div>
