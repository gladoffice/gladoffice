<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- A part that throws while it renders, until `broken.on` is false. -->
<script lang="ts" module>
  export const broken = { on: true }
</script>

<script lang="ts">
  function content(): string {
    if (broken.on) throw new Error('The template shelf broke')
    return 'Home works'
  }
</script>

<p>{content()}</p>
