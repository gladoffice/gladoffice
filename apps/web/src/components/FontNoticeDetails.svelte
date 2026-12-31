<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The font notice's Details: one line per substitution (docs/spec/fonts.md). -->
<script lang="ts">
  import type { FontSubstitution } from '@gladoffice/platform'
  import { t } from '../i18n/runtime.svelte'
  import '../i18n/en-late'

  let { fonts }: { fonts: FontSubstitution[] } = $props()
</script>

<ul class="import-strip-details" data-font-notice-details>
  {#each fonts as font (font.family)}
    <li dir="auto">
      {t(font.sameWidths ? 'fontNoticeSameWidths' : 'fontNoticeOtherLook', {
        family: font.family,
        face: font.face ?? t('fontNoticeSimilarFont'),
      })}
    </li>
  {/each}
</ul>
