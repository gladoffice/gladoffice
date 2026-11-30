<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The file is edited in another window: this tab is read-only, and Edit here takes editing
     over (docs/spec/shell.md, Same file in several windows). In the file-lock chunk. -->
<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import { icon } from '../icons'
  import { t } from '../i18n/runtime.svelte'
  import { takeOver } from '../lib/workspace/file-lock'
  import type { Tab } from '../lib/workspace.svelte'

  let { tab }: { tab: Tab } = $props()
</script>

<div class="import-strip" role="region" aria-label={t('openElsewhereLabel')} data-open-elsewhere>
  <div class="import-strip-row">
    <span class="import-strip-icon" aria-hidden="true">{@html trustedHtml(icon('info'))}</span>
    <p>{t('openElsewhereText')}</p>
    <button class="quiet-button" data-command="panel.edit-here" onclick={() => takeOver(tab)}
      >{t('openElsewhereEditHere')}</button
    >
  </div>
</div>
