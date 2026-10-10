// Modified by GladOffice: connect captured PDF feature dialogs.
import { ImageToolsHost } from './ImageToolsHost';
import type { VisualSignatureTarget } from '@/app/forms/signature-placement';
import { PageToolsHost } from './PageToolsHost';
import { useUiStore } from '@/app/stores/uiStore';
import { InsertPagesDialog } from './InsertPagesDialog';
import { DeletePagesDialog } from './DeletePagesDialog';
import { ExtractPagesDialog } from './ExtractPagesDialog';
import { ReplacePagesDialog } from './ReplacePagesDialog';
import { CropDialog } from './CropDialog';
import { SplitDialog } from './SplitDialog';
import { CompressDialog } from './CompressDialog';
import { HeaderFooterDialog } from './HeaderFooterDialog';
import { PageNumbersDialog } from './PageNumbersDialog';
import { WatermarkDialog } from './WatermarkDialog';
import { BackgroundDialog } from './BackgroundDialog';
import { LinkDialog } from './LinkDialog';
import { PropertiesDialog } from './PropertiesDialog';
import { QuickSignDialog } from './QuickSignDialog';
import { ProtectDialog } from './ProtectDialog';
import { RemoveSecurityDialog } from './RemoveSecurityDialog';
import { SignDialog } from './SignDialog';
import { CreateIdDialog } from './CreateIdDialog';
import { ApplyRedactionsDialog } from './ApplyRedactionsDialog';
import { ToImagesDialog } from './ToImagesDialog';
import { OcrDialog } from './OcrDialog';
import { ExtractTextDialog } from './ExtractTextDialog';
import { BatesDialog } from './BatesDialog';
import { HtmlDialog } from './HtmlDialog';
import { BatchDialog } from './BatchDialog';
import { MeasureDialog } from './MeasureDialog';
import { CompareDialog } from './CompareDialog';
import { TrustDialog } from './TrustDialog';
import { PrintDialog } from './PrintDialog';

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
      return <BatesDialog {...props} />;
    case 'html':
      return <HtmlDialog {...props} />;
    case 'batch':
      return <BatchDialog {...props} />;
    case 'measure':
      return <MeasureDialog {...props} />;
    case 'compare':
      return <CompareDialog {...props} />;
    case 'trust':
      return <TrustDialog {...props} />;
    case 'insertPages':
      return <InsertPagesDialog {...props} />;
    case 'deletePages':
      return <DeletePagesDialog {...props} />;
    case 'extractPages':
      return <ExtractPagesDialog {...props} />;
    case 'replacePages':
      return <ReplacePagesDialog {...props} />;
    case 'crop':
      return <CropDialog {...props} />;
    case 'split':
      return <SplitDialog {...props} />;
    case 'compress':
      return <CompressDialog {...props} />;
    case 'headerFooter':
      return <HeaderFooterDialog {...props} />;
    case 'pageNumbers':
      return <PageNumbersDialog {...props} />;
    case 'watermark':
      return <WatermarkDialog {...props} />;
    case 'background':
      return <BackgroundDialog {...props} />;
    case 'link':
      return <LinkDialog {...props} />;
    case 'properties':
      return <PropertiesDialog {...props} />;
    case 'quickSign':
      return (
        <QuickSignDialog
          {...props}
          target={dialog.payload?.target as VisualSignatureTarget | undefined}
        />
      );
    case 'protect':
      return <ProtectDialog {...props} />;
    case 'removeSecurity':
      return <RemoveSecurityDialog {...props} />;
    case 'sign':
      return <SignDialog {...props} />;
    case 'createId':
      return <CreateIdDialog {...props} />;
    case 'applyRedactions':
      return <ApplyRedactionsDialog {...props} />;
    case 'toImages':
      return <ToImagesDialog {...props} />;
    case 'ocr':
      return <OcrDialog {...props} />;
    case 'extractText':
      return <ExtractTextDialog {...props} />;
    case 'print':
      return <PrintDialog {...props} />;
    default:
      return null;
  }
}
