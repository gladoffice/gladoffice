<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The one AI mark (docs/spec/ai.md, AI mark): put it in every control that sends content to
     the user's AI provider, after its label; never in an on-device feature. -->
<script module lang="ts">
  import { AI_MARK_STYLE, AI_MARK_SVG, aiMarkTip as tooltip } from '../ai-mark'
  export const aiMarkTip = tooltip
</script>

<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'

  let { lang = 'en' }: { lang?: string } = $props()
</script>

<span class="gladoffice-ai-mark" style={AI_MARK_STYLE} aria-hidden="true" title={aiMarkTip(lang)}
  >{@html trustedHtml(AI_MARK_SVG)}</span
>
