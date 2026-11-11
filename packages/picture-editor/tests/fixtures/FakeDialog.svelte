<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- A test command's dialog: Enter calls ok, Escape cancel. -->
<script lang="ts">
  import type { DialogProps } from '../../src/tools/context'

  let { log, value }: DialogProps & { log: string[]; value: number } = $props()

  export function ok() {
    log.push(`ok ${value}`)
  }
  export function cancel() {
    log.push('cancel dialog')
  }
</script>

<p data-fake-dialog>{value}</p>
