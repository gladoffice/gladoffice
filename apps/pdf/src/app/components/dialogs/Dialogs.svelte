<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { watch } from '@/web-svelte/reactive';
  import { useUiStore } from '@/app/stores/uiStore';
  import type { VisualSignatureTarget } from '@/app/forms/signature-placement';
  import ImageToolsHost from './ImageToolsHost.svelte';
  import PageToolsHost from './PageToolsHost.svelte';
  import InsertPagesDialog from './InsertPagesDialog.svelte';
  import DeletePagesDialog from './DeletePagesDialog.svelte';
  import ExtractPagesDialog from './ExtractPagesDialog.svelte';
  import ReplacePagesDialog from './ReplacePagesDialog.svelte';
  import CropDialog from './CropDialog.svelte';
  import SplitDialog from './SplitDialog.svelte';
  import CompressDialog from './CompressDialog.svelte';
  import HeaderFooterDialog from './HeaderFooterDialog.svelte';
  import PageNumbersDialog from './PageNumbersDialog.svelte';
  import WatermarkDialog from './WatermarkDialog.svelte';
  import BackgroundDialog from './BackgroundDialog.svelte';
  import LinkDialog from './LinkDialog.svelte';
  import PropertiesDialog from './PropertiesDialog.svelte';
  import QuickSignDialog from './QuickSignDialog.svelte';
  import ProtectDialog from './ProtectDialog.svelte';
  import RemoveSecurityDialog from './RemoveSecurityDialog.svelte';
  import SignDialog from './SignDialog.svelte';
  import CreateIdDialog from './CreateIdDialog.svelte';
  import ApplyRedactionsDialog from './ApplyRedactionsDialog.svelte';
  import ToImagesDialog from './ToImagesDialog.svelte';
  import OcrDialog from './OcrDialog.svelte';
  import ExtractTextDialog from './ExtractTextDialog.svelte';
  import BatesDialog from './BatesDialog.svelte';
  import HtmlDialog from './HtmlDialog.svelte';
  import BatchDialog from './BatchDialog.svelte';
  import MeasureDialog from './MeasureDialog.svelte';
  import CompareDialog from './CompareDialog.svelte';
  import TrustDialog from './TrustDialog.svelte';
  import PrintDialog from './PrintDialog.svelte';
  const ui = watch(useUiStore);
  const dialog = $derived(ui.current.dialog);
  const close = () => useUiStore.getState().closeDialog();
  const dialogs = {
    bates: BatesDialog,
    html: HtmlDialog,
    batch: BatchDialog,
    measure: MeasureDialog,
    compare: CompareDialog,
    trust: TrustDialog,
    insertPages: InsertPagesDialog,
    deletePages: DeletePagesDialog,
    extractPages: ExtractPagesDialog,
    replacePages: ReplacePagesDialog,
    crop: CropDialog,
    split: SplitDialog,
    compress: CompressDialog,
    headerFooter: HeaderFooterDialog,
    pageNumbers: PageNumbersDialog,
    watermark: WatermarkDialog,
    background: BackgroundDialog,
    link: LinkDialog,
    properties: PropertiesDialog,
    protect: ProtectDialog,
    removeSecurity: RemoveSecurityDialog,
    sign: SignDialog,
    createId: CreateIdDialog,
    applyRedactions: ApplyRedactionsDialog,
    toImages: ToImagesDialog,
    ocr: OcrDialog,
    extractText: ExtractTextDialog,
    print: PrintDialog,
  };
</script>

{#if dialog}
  {#if dialog.kind === 'imageTools'}
    <ImageToolsHost request={dialog} />
  {:else if dialog.kind === 'pageSize' || dialog.kind === 'nup' || dialog.kind === 'splitGrid'}
    {#key dialog.kind}
      <PageToolsHost request={dialog} />
    {/key}
  {:else if dialog.kind === 'quickSign'}
    <QuickSignDialog
      onClose={close}
      target={dialog.payload?.target as VisualSignatureTarget | undefined}
    />
  {:else if dialog.kind !== 'combine'}
    {@const Dialog = dialogs[dialog.kind]}
    <Dialog onClose={close} payload={dialog.payload} />
  {/if}
{/if}
