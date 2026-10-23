<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { Download, Paperclip, Plus, Trash2 } from 'lucide';
  import {
    addAttachment,
    deleteAttachment,
    listAttachments,
    type Attachment,
  } from '@/engine/pdfium/attachments';
  import { useDocumentStore } from '@/app/stores/documentStore';
  import { runDocumentOp } from '@/app/document/runDocumentOp';
  import { getPlatform } from '@/platform';
  import { exportAttachment } from '@/app/document/exportActions';
  import Icon from '@/web-svelte/Icon.svelte';
  import { t, watch } from '@/web-svelte/reactive';

  const document = watch(useDocumentStore);
  const doc = $derived(document.current.doc);
  const revision = $derived(document.current.revision);
  const items = $derived.by(() => {
    void revision;
    return doc ? listAttachments(doc) : [];
  });
  const fmtSize = (n: number) =>
    n > 1024 * 1024
      ? `${(n / 1024 / 1024).toFixed(1)} MB`
      : `${Math.max(1, Math.round(n / 1024))} KB`;

  async function add() {
    const files = await getPlatform().openFiles({
      multiple: true,
      filters: [{ name: 'All files', extensions: ['*'] }],
    });
    if (!files.length) return;
    await runDocumentOp('attach', (d) => {
      for (const f of files) addAttachment(d, f.name, f.bytes);
    });
  }
  async function save(a: Attachment) {
    if (!doc) return;
    await exportAttachment(doc, a, revision);
  }
  const remove = (a: Attachment) =>
    void runDocumentOp('detach', (d) => deleteAttachment(d, a.index));
</script>

<div class="flex h-full flex-col" data-testid="attachments-panel">
  <div class="flex items-center gap-0.5 border-b border-slate-200 px-1 py-0.5">
    <button
      type="button"
      title={t('panels.attachmentAdd')}
      aria-label={t('panels.attachmentAdd')}
      onclick={() => void add()}
      disabled={!doc}
      class="rounded p-1 text-slate-600 hover:bg-slate-200 disabled:opacity-40"
      ><Icon icon={Plus} size={14} /></button
    >
  </div>
  <div class="flex-1 overflow-y-auto p-1">
    {#if items.length === 0}
      <p class="p-2 text-[12px] text-slate-500">{t('panels.attachmentsEmpty')}</p>
    {:else}
      {#each items as a (a.index)}
        <div
          class="group flex items-center gap-1 rounded px-1 py-1 text-[12px] hover:bg-slate-200"
          data-testid={`attachment-${a.index}`}
        >
          <Icon icon={Paperclip} size={12} class="shrink-0 text-slate-500" />
          <span class="flex-1 truncate" title={a.description || a.name}>{a.name}</span>
          <span class="text-[10px] text-slate-400">{fmtSize(a.size)}</span>
          <button
            type="button"
            title={t('panels.attachmentSave')}
            onclick={() => void save(a)}
            class="rounded p-0.5 text-slate-600 hover:bg-white"
          >
            <Icon icon={Download} size={12} />
          </button>
          <button
            type="button"
            title={t('panels.attachmentDelete')}
            onclick={() => remove(a)}
            class="rounded p-0.5 text-slate-600 hover:bg-white"
          >
            <Icon icon={Trash2} size={12} />
          </button>
        </div>
      {/each}
    {/if}
  </div>
</div>
