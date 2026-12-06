<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { Component } from 'svelte';
  import { uiStore, type DialogKind } from '@/app/stores/uiStore';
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
  type OwnBranch = 'imageTools' | 'pageSize' | 'nup' | 'splitGrid' | 'ocr' | 'sign' | 'quickSign';
  // loaded when first opened: their Selects (and the shared list) stay out of the first open
  // (docs/spec/shell.md, Selects are our own); the pdf kind's onUseAfterOpen keeps them offline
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
    createId: CreateIdDialog,
    applyRedactions: ApplyRedactionsDialog,
    extractText: ExtractTextDialog,
    extractImages: ExtractImagesDialog,
  };
  // the module follows the kind only, so a request of the same kind updates the open dialog
  const kind = $derived(dialog?.kind);
  const loading = $derived(
    kind && kind in onUse ? onUse[kind as keyof typeof onUse]() : undefined,
  );
</script>

{#if dialog}
  {#if dialog.kind === 'imageTools'}
    <ImageToolsHost request={dialog} />
  {:else if dialog.kind === 'pageSize' || dialog.kind === 'nup' || dialog.kind === 'splitGrid'}
    <!-- loaded when first opened, as the dialogs below -->
    {#await import('./PageToolsHost.svelte') then host}
      {#key dialog.kind}
        <host.default request={dialog} />
      {/key}
    {/await}
  {:else if dialog.kind === 'ocr'}
    <!-- loaded when first opened: its language list and the remembered language stay out of
         the first open (shared with the image editor's Recognize text) -->
    {#await import('./OcrDialog.svelte') then ocr}
      <ocr.default onClose={close} />
    {/await}
  {:else if dialog.kind === 'sign'}
    <!-- loaded when first opened: its Select (and the shared list) stay out of the first open
         (docs/spec/shell.md, Selects are our own) -->
    {#await import('./SignDialog.svelte') then sign}
      <sign.default onClose={close} payload={dialog.payload} />
    {/await}
  {:else if dialog.kind === 'quickSign'}
    <QuickSignDialog
      onClose={close}
      target={dialog.payload?.target as VisualSignatureTarget | undefined}
    />
  {:else if loading}
    {#await loading then loaded}
      <loaded.default onClose={close} payload={dialog.payload} />
    {/await}
  {:else}
    {@const Dialog = dialogs[dialog.kind as keyof typeof dialogs]}
    <Dialog onClose={close} payload={dialog.payload} />
  {/if}
{/if}
