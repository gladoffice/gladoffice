<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { FilePlus2, FileText, FolderOpen } from 'lucide';
  import { newBlank, requestOpen } from '@/app/hooks/useFileActions';
  import Icon from '@/web-svelte/Icon.svelte';
  import { t } from '@/web-svelte/reactive';
</script>

<!-- Shown while no document is open (a new PDF tab before it has content). -->
<div
  class="flex h-full flex-col items-center justify-center gap-6 bg-slate-200/60 text-slate-700"
  data-testid="welcome"
>
  <Icon icon={FileText} size={56} strokeWidth={1.25} class="text-slate-400" />
  <div class="flex gap-3">
    <button
      type="button"
      data-testid="welcome-new"
      onclick={() => void newBlank()}
      class="flex items-center gap-2 rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white shadow hover:bg-blue-700"
    >
      <Icon icon={FilePlus2} size={16} />
      {t('welcome.new')}
    </button>
    <button
      type="button"
      data-testid="welcome-open"
      onclick={requestOpen}
      class="flex items-center gap-2 rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 shadow-sm hover:bg-slate-50"
    >
      <Icon icon={FolderOpen} size={16} />
      {t('welcome.open')}
    </button>
  </div>
  <p class="text-xs text-slate-500">{t('welcome.dropHint')}</p>
</div>
