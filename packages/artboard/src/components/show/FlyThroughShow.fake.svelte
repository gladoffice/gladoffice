<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  /**
   * A stand-in for FlyThroughShow in the show's tests: no layer; a click finds the board of
   * `window.__fakeBoard` (a page index, or null), and the moves are recorded
   */
  let _props: Record<string, unknown> = $props()
  export function boardAt(): number | null {
    return (window as unknown as { __fakeBoard?: number | null }).__fakeBoard ?? null
  }
  export async function move(from: number, to: number): Promise<void> {
    ;(window as unknown as { __fakeMoves?: number[][] }).__fakeMoves?.push([from, to])
  }
</script>
