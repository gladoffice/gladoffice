<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { Download, Paperclip, Plus, Trash2 } from 'lucide';
  import {
    addAttachment,
    deleteAttachment,
    listAttachments,
    type Attachment,
  } from '@/engine/pdfium/attachments';
  import { documentStore } from '@/app/stores/documentStore';
  import { runDocumentOp } from '@/app/document/runDocumentOp';
  import { getPlatform } from '@/platform';
  import { exportAttachment } from '@/app/document/exportActions';
  import Icon from '@/web-svelte/Icon.svelte';
  import { t, watch } from '@/web-svelte/reactive';

  const document = watch(documentStore);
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

<div class="attachments-panel" data-testid="attachments-panel">
  <div class="row">
    <button
      type="button"
      title={t('panels.attachmentAdd')}
      aria-label={t('panels.attachmentAdd')}
      onclick={() => void add()}
      disabled={!doc}
      class="button"
      ><Icon icon={Plus} size={14} /></button
    >
  </div>
  <div class="box">
    {#if items.length === 0}
      <p class="text">{t('panels.attachmentsEmpty')}</p>
    {:else}
      {#each items as a (a.index)}
        <div
          class="group box-row"
          data-testid={`attachment-${a.index}`}
        >
          <Icon icon={Paperclip} size={12} class="shrink-0 text-slate-500" />
          <span class="box-row-text" title={a.description || a.name}>{a.name}</span>
          <span class="text-2">{fmtSize(a.size)}</span>
          <button
            type="button"
            title={t('panels.attachmentSave')}
            onclick={() => void save(a)}
            class="box-row-button"
          >
            <Icon icon={Download} size={12} />
          </button>
          <button
            type="button"
            title={t('panels.attachmentDelete')}
            onclick={() => remove(a)}
            class="box-row-button"
          >
            <Icon icon={Trash2} size={12} />
          </button>
        </div>
      {/each}
    {/if}
  </div>
</div>

<style>
  .attachments-panel {
    display: flex;
    height: 100%;
    flex-direction: column;
  }

  .row {
    display: flex;
    align-items: center;
    gap: 0.125rem;
    border-bottom-style: solid;
    border-bottom-width: 1px;
    border-color: var(--border);
    padding-inline: 0.25rem;
    padding-block: 0.125rem;
  }

  .button {
    border-radius: 0.25rem;
    padding: 0.25rem;
    color: var(--text-secondary);
  }

  @media (hover: hover) {
    .button:hover {
      background-color: var(--border);
    }
  }

  .box {
    flex: 1;
    overflow-y: auto;
    padding: 0.25rem;
  }

  .text {
    padding: 0.5rem;
    font-size: 12px;
    color: var(--text-muted);
  }

  .box-row {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    border-radius: 0.25rem;
    padding-inline: 0.25rem;
    padding-block: 0.25rem;
    font-size: 12px;
  }

  @media (hover: hover) {
    .box-row:hover {
      background-color: var(--border);
    }
  }

  .box-row-text {
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .text-2 {
    font-size: 10px;
    color: var(--text-tertiary);
  }

  .box-row-button {
    border-radius: 0.25rem;
    padding: 0.125rem;
    color: var(--text-secondary);
  }

  @media (hover: hover) {
    .box-row-button:hover {
      background-color: var(--surface);
    }
  }
</style>
