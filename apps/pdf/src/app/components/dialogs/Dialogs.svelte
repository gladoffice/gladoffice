<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { Component } from 'svelte';
  import { showToast } from '@gladoffice/ui/toast-bus';
  import { uiStore, type DialogKind, type DialogRequest } from '@/app/stores/uiStore';
  import { documentStore } from '@/app/stores/documentStore';
  import type { VisualSignatureTarget } from '@/app/forms/signature-placement';
  import ImageToolsHost from './ImageToolsHost.svelte';
  import DeletePagesDialog from './DeletePagesDialog.svelte';
  import ExtractPagesDialog from './ExtractPagesDialog.svelte';
  import ReplacePagesDialog from './ReplacePagesDialog.svelte';
  import SplitDialog from './SplitDialog.svelte';
  import CompressDialog from './CompressDialog.svelte';
  import LinkDialog from './LinkDialog.svelte';
  import PropertiesDialog from './PropertiesDialog.svelte';
  import QuickSignDialog from './QuickSignDialog.svelte';
  import ProtectDialog from './ProtectDialog.svelte';
  import RemoveSecurityDialog from './RemoveSecurityDialog.svelte';
  import RemoveMetadataDialog from './RemoveMetadataDialog.svelte';
  import CreateIdDialog from './CreateIdDialog.svelte';
  import ApplyRedactionsDialog from './ApplyRedactionsDialog.svelte';
  import ExtractTextDialog from './ExtractTextDialog.svelte';
  import ExtractImagesDialog from './ExtractImagesDialog.svelte';
  import TrustDialog from './TrustDialog.svelte';
  const ui = uiStore;
  const dialog = $derived(ui.current.dialog);
  const close = () => uiStore.getState().closeDialog();
  type DialogProps = { onClose: () => void; payload?: Record<string, unknown> };
  /** the kinds the markup below opens on its own */
  type OwnBranch = 'imageTools' | 'pageSize' | 'nup' | 'splitGrid' | 'quickSign';
  const pageTools = (kind: DialogKind | undefined) =>
    kind === 'pageSize' || kind === 'nup' || kind === 'splitGrid';
  // loaded when first opened: their Selects (and the shared list) stay out of the first open
  // (docs/spec/shell.md, Selects are our own); the pdf kind's onUseAfterOpen keeps them offline.
  // OCR's language list and remembered language stay out of it too (shared with the image
  // editor's Recognize text).
  const onUse = {
    bates: () => import('./BatesDialog.svelte'),
    batch: () => import('./BatchDialog.svelte'),
    measure: () => import('./MeasureDialog.svelte'),
    compare: () => import('./CompareDialog.svelte'),
    addFiles: () => import('@/app/add-files/AddFilesDialog.svelte'),
    crop: () => import('./CropDialog.svelte'),
    headerFooter: () => import('./HeaderFooterDialog.svelte'),
    pageNumbers: () => import('./PageNumbersDialog.svelte'),
    watermark: () => import('./WatermarkDialog.svelte'),
    background: () => import('./BackgroundDialog.svelte'),
    toImages: () => import('./ToImagesDialog.svelte'),
    print: () => import('./PrintDialog.svelte'),
    ocr: () => import('./OcrDialog.svelte'),
    sign: () => import('./SignDialog.svelte'),
    hiddenData: () => import('./HiddenDataDialog.svelte'),
    translate: () => import('./TranslateDialog.svelte'),
  } satisfies Partial<Record<DialogKind, () => Promise<{ default: Component<DialogProps> }>>>;
  const dialogs: Record<
    Exclude<DialogKind, OwnBranch | keyof typeof onUse>,
    Component<DialogProps>
  > = {
    trust: TrustDialog,
    deletePages: DeletePagesDialog,
    extractPages: ExtractPagesDialog,
    replacePages: ReplacePagesDialog,
    split: SplitDialog,
    compress: CompressDialog,
    link: LinkDialog,
    properties: PropertiesDialog,
    protect: ProtectDialog,
    removeSecurity: RemoveSecurityDialog,
    removeMetadata: RemoveMetadataDialog,
    createId: CreateIdDialog,
    applyRedactions: ApplyRedactionsDialog,
    extractText: ExtractTextDialog,
    extractImages: ExtractImagesDialog,
  };

  /**
   * The open source as a dialog sees it (docs/spec/pdf-source-lifetime.md, Dialogs loaded on
   * use): opening another document (a new generation) or the end of an open that was pending
   * changes it; edits, which replace the document wrapper, do not.
   */
  const sourceOf = (state: { sourceGeneration: number; loading: boolean }) =>
    `${state.sourceGeneration}${state.loading ? '+' : ''}`;
  /**
   * The open dialog's code: one load per opening, kept while requests of the same kind follow
   * (they update the open dialog), a new one after a close or for another kind. The opening
   * belongs to the source open when it was asked for.
   */
  type Opening = {
    kind: DialogKind;
    source: string;
    /**
     * the requests it served, so a failed load clears one of them and nothing else; weak, as
     * a request may carry a whole file (Compare with a version) and Compare may stay open
     */
    requests: WeakSet<DialogRequest>;
  };
  let current: Opening | undefined;
  /**
   * The code of `current` once it is in. Not `{#await}`, which runs again, and mounts the dialog a
   * second time, when the dialog writes to a store as it mounts ("Working…").
   */
  let loaded = $state.raw<{
    dialog?: Component<DialogProps>;
    host?: Component<{ request: DialogRequest }>;
  }>();
  /**
   * Loads a dialog's code for the source open now. A load that is in after its opening was
   * closed shows nothing; a load that fails (offline before it was cached) clears its own
   * request, never a newer one, so the editor's keys are free, and says so.
   */
  async function load(request: DialogRequest) {
    const { kind } = request;
    const opening: Opening = {
      kind,
      source: sourceOf(documentStore.getState()),
      requests: new WeakSet([request]),
    };
    current = opening;
    try {
      const code = pageTools(kind)
        ? { host: (await import('./PageToolsHost.svelte')).default }
        : { dialog: (await onUse[kind as keyof typeof onUse]()).default };
      if (current === opening && sourceOf(documentStore.getState()) === opening.source)
        loaded = code;
    } catch (error) {
      showToast(error instanceof Error ? error.message : String(error), 'error', error);
      // a request made since, not yet drawn, loads again when it is
      if (current === opening) current = undefined;
      // the store's request now, which may be newer than this component has drawn
      const live = uiStore.getState().dialog;
      if (live && opening.requests.has(live)) close();
    }
  }
  $effect.pre(() => {
    // a close, or another dialog (also one loaded at the opening), ends the opening, so a load
    // that fails later clears nothing of what is open now
    if (dialog?.kind !== current?.kind) current = loaded = undefined;
    if (!dialog) return;
    if (current) current.requests.add(dialog);
    else if (pageTools(dialog.kind) || dialog.kind in onUse) void load(dialog);
  });
  // a dialog loaded on use closes when the source it was asked for is no longer the open one,
  // also after it opened, so it never acts on another document
  $effect(() => {
    const source = sourceOf(documentStore.current);
    if (dialog && current?.kind === dialog.kind && current.source !== source) close();
  });
</script>

{#if dialog}
  {#if dialog.kind === 'imageTools'}
    <ImageToolsHost request={dialog} />
  {:else if pageTools(dialog.kind)}
    {#if loaded?.host}
      <loaded.host request={dialog} />
    {/if}
  {:else if dialog.kind === 'quickSign'}
    <QuickSignDialog
      onClose={close}
      target={dialog.payload?.target as VisualSignatureTarget | undefined}
    />
  {:else if dialog.kind in onUse}
    {#if loaded?.dialog}
      <loaded.dialog onClose={close} payload={dialog.payload} />
    {/if}
  {:else}
    {@const Dialog = dialogs[dialog.kind as keyof typeof dialogs]}
    <Dialog onClose={close} payload={dialog.payload} />
  {/if}
{/if}
