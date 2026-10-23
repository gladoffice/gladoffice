// Modified by GladOffice.
import { SvelteFeature } from '../SvelteFeature';
import { ImageToolsHost } from './ImageToolsHost';
import type { VisualSignatureTarget } from '@/app/forms/signature-placement';
import { PageToolsHost } from './PageToolsHost';
import { useUiStore } from '@/app/stores/uiStore';
import { InsertPagesDialog } from './InsertPagesDialog';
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
import { QuickSignDialog } from './QuickSignDialog';
import ProtectDialog from './ProtectDialog.svelte';
import RemoveSecurityDialog from './RemoveSecurityDialog.svelte';
import { SignDialog } from './SignDialog';
import CreateIdDialog from './CreateIdDialog.svelte';
import ApplyRedactionsDialog from './ApplyRedactionsDialog.svelte';
import ToImagesDialog from './ToImagesDialog.svelte';
import OcrDialog from './OcrDialog.svelte';
import ExtractTextDialog from './ExtractTextDialog.svelte';
import BatesDialog from './BatesDialog.svelte';
import HtmlDialog from './HtmlDialog.svelte';
import { BatchDialog } from './BatchDialog';
import { MeasureDialog } from './MeasureDialog';
import { CompareDialog } from './CompareDialog';
import TrustDialog from './TrustDialog.svelte';
import PrintDialog from './PrintDialog.svelte';

/** Mounts whichever feature dialog the UI store asked for. */
export function Dialogs() {
  const dialog = useUiStore((s) => s.dialog);
  const close = useUiStore((s) => s.closeDialog);
  if (!dialog) return null;
  const props = { onClose: close, payload: dialog.payload };
  switch (dialog.kind) {
    case 'imageTools':
      return <ImageToolsHost request={dialog} />;
    case 'pageSize':
    case 'nup':
    case 'splitGrid':
      return <PageToolsHost key={dialog.kind} request={dialog} />;
    case 'bates':
      return <SvelteFeature component={BatesDialog} props={props} />;
    case 'html':
      return <SvelteFeature component={HtmlDialog} props={props} />;
    case 'batch':
      return <BatchDialog {...props} />;
    case 'measure':
      return <MeasureDialog {...props} />;
    case 'compare':
      return <CompareDialog {...props} />;
    case 'trust':
      return <SvelteFeature component={TrustDialog} props={props} />;
    case 'insertPages':
      return <InsertPagesDialog {...props} />;
    case 'deletePages':
      return <SvelteFeature component={DeletePagesDialog} props={props} />;
    case 'extractPages':
      return <SvelteFeature component={ExtractPagesDialog} props={props} />;
    case 'replacePages':
      return <SvelteFeature component={ReplacePagesDialog} props={props} />;
    case 'crop':
      return <SvelteFeature component={CropDialog} props={props} />;
    case 'split':
      return <SvelteFeature component={SplitDialog} props={props} />;
    case 'compress':
      return <SvelteFeature component={CompressDialog} props={props} />;
    case 'headerFooter':
      return <SvelteFeature component={HeaderFooterDialog} props={props} />;
    case 'pageNumbers':
      return <SvelteFeature component={PageNumbersDialog} props={props} />;
    case 'watermark':
      return <SvelteFeature component={WatermarkDialog} props={props} />;
    case 'background':
      return <SvelteFeature component={BackgroundDialog} props={props} />;
    case 'link':
      return <SvelteFeature component={LinkDialog} props={props} />;
    case 'properties':
      return <SvelteFeature component={PropertiesDialog} props={props} />;
    case 'quickSign':
      return (
        <QuickSignDialog
          {...props}
          target={dialog.payload?.target as VisualSignatureTarget | undefined}
        />
      );
    case 'protect':
      return <SvelteFeature component={ProtectDialog} props={props} />;
    case 'removeSecurity':
      return <SvelteFeature component={RemoveSecurityDialog} props={props} />;
    case 'sign':
      return <SignDialog {...props} />;
    case 'createId':
      return <SvelteFeature component={CreateIdDialog} props={props} />;
    case 'applyRedactions':
      return <SvelteFeature component={ApplyRedactionsDialog} props={props} />;
    case 'toImages':
      return <SvelteFeature component={ToImagesDialog} props={props} />;
    case 'ocr':
      return <SvelteFeature component={OcrDialog} props={props} />;
    case 'extractText':
      return <SvelteFeature component={ExtractTextDialog} props={props} />;
    case 'print':
      return <SvelteFeature component={PrintDialog} props={props} />;
    default:
      return null;
  }
}
