<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Shows a message once in the editor's notice line, from outside the editor (the Picture
     tab: a camera RAW opened as its preview picture), and closes at once. -->
<script lang="ts">
  import type { DialogProps } from '../tools/context'

  let { ctx, close, message }: DialogProps & { message: string } = $props()

  $effect(() => {
    ctx.notice(message)
    const shown = message
    setTimeout(() => ctx.notice(''), 8000)
    close()
    return () => void shown
  })
</script>
