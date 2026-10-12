import { useTranslation } from 'react-i18next';
import {
  CodeXml,
  Files,
  FileImage,
  FileOutput,
  FileSpreadsheet,
  FileText,
  Images,
  Presentation,
  ScanText,
  TextQuote,
} from 'lucide-react';
import { RibbonGroup } from '../RibbonGroup';
import { RibbonButton } from '../RibbonButton';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useUiStore } from '@/app/stores/uiStore';
import { useFileActions } from '@/app/hooks/useFileActions';
import { convertActions } from '@/app/convert/convertActions';

export function ConvertTab() {
  const { t } = useTranslation();
  const hasDoc = useDocumentStore((s) => s.doc !== null);
  const openDialog = useUiStore((s) => s.openDialog);
  const { openGeneratedFile } = useFileActions();
  const d = !hasDoc;
  const openResult = async (p: Promise<{ name: string; bytes: Uint8Array } | null>) => {
    const file = await p;
    if (file) openGeneratedFile(file);
  };
  return (
    <>
      <RibbonGroup label={t('ribbon.groups.toPdf')}>
        <RibbonButton
          icon={CodeXml}
          label={t('html.title')}
          onClick={() => openDialog('html')}
          testId="convert-html"
        />
        <RibbonButton
          icon={Images}
          label={t('ribbon.convert.fromImages')}
          onClick={() => void openResult(convertActions.fromImages())}
          testId="convert-from-images"
        />
      </RibbonGroup>
      <RibbonGroup label={t('ribbon.groups.fromPdf')}>
        <RibbonButton
          icon={FileText}
          label={t('ribbon.convert.toWord')}
          disabled={d}
          onClick={() => void convertActions.toOffice('docx')}
          testId="convert-to-word"
        />
        <RibbonButton
          icon={FileSpreadsheet}
          label={t('ribbon.convert.toExcel')}
          disabled={d}
          onClick={() => void convertActions.toOffice('xlsx')}
          testId="convert-to-excel"
        />
        <RibbonButton
          icon={Presentation}
          label={t('ribbon.convert.toPowerPoint')}
          disabled={d}
          onClick={() => void convertActions.toOffice('pptx')}
          testId="convert-to-powerpoint"
        />
        <RibbonButton
          icon={FileImage}
          label={t('ribbon.convert.toImages')}
          disabled={d}
          onClick={() => openDialog('toImages')}
          testId="convert-to-images"
        />
        <RibbonButton
          icon={TextQuote}
          label={t('ribbon.convert.toText')}
          disabled={d}
          onClick={() => void convertActions.toText()}
          testId="convert-to-text"
        />
      </RibbonGroup>
      <RibbonGroup label={t('ribbon.groups.ocr')}>
        <RibbonButton
          icon={ScanText}
          label={t('ribbon.convert.ocr')}
          disabled={d}
          onClick={() => openDialog('ocr')}
          testId="convert-ocr"
        />
      </RibbonGroup>
      <RibbonGroup label={t('batch.title')}>
        <RibbonButton
          icon={Files}
          label={t('batch.title')}
          onClick={() => openDialog('batch')}
          testId="convert-batch"
        />
      </RibbonGroup>
      <RibbonGroup label={t('ribbon.groups.extract')}>
        <RibbonButton
          icon={FileOutput}
          label={t('ribbon.convert.extractImages')}
          disabled={d}
          onClick={() => void convertActions.extractImages()}
          testId="convert-extract-images"
        />
        <RibbonButton
          icon={TextQuote}
          label={t('ribbon.convert.extractText')}
          disabled={d}
          onClick={() => openDialog('extractText')}
          testId="convert-extract-text"
        />
      </RibbonGroup>
    </>
  );
}
