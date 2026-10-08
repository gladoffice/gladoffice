import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Archive, ScanLine, CodeXml, Files, FileImage, FileInput, FileOutput, FileSpreadsheet, FileText, Images, Presentation, ScanText, TextQuote } from 'lucide-react';
import { RibbonGroup } from '../RibbonGroup';
import { RibbonButton } from '../RibbonButton';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useUiStore } from '@/app/stores/uiStore';
import { useFileActions } from '@/app/hooks/useFileActions';
import { convertActions } from '@/app/convert/convertActions';
import { getPlatform } from '@/platform';

/** Whether Office conversions are possible (desktop with LibreOffice detected). */
export function useLibreOffice(): boolean | null {
  const [state, setState] = useState<boolean | null>(getPlatform().isDesktop() ? null : false);
  useEffect(() => {
    if (state !== null) return;
    let alive = true;
    void getPlatform()
      .hasLibreOffice()
      .then((v) => alive && setState(v))
      .catch(() => alive && setState(false));
    return () => {
      alive = false;
    };
  }, [state]);
  return state;
}

export function ConvertTab() {
  const { t } = useTranslation();
  const hasDoc = useDocumentStore((s) => s.doc !== null);
  const openDialog = useUiStore((s) => s.openDialog);
  const { openFile } = useFileActions();
  const lo = useLibreOffice();
  const officeHint = lo ? undefined : getPlatform().isDesktop() ? t('convert.needsLibreOffice') : t('convert.desktopOnly');
  const d = !hasDoc;
  const desktop = getPlatform().isDesktop();
  const openResult = async (p: Promise<{ name: string; bytes: Uint8Array } | null>) => {
    const file = await p;
    if (file) await openFile(file);
  };
  return (
    <>
      <RibbonGroup label={t('ribbon.groups.toPdf')}>
        <RibbonButton icon={ScanLine} label={t('scanner.title')} disabled={!desktop} hint={desktop ? undefined : t('convert.desktopOnly')} onClick={() => openDialog('scanner')} testId="convert-scanner" />
        <RibbonButton icon={CodeXml} label={t('html.title')} onClick={() => openDialog('html')} testId="convert-html" />
        <RibbonButton icon={FileInput} label={t('ribbon.convert.fromFile')} disabled={!lo} hint={officeHint} onClick={() => void openResult(convertActions.fromOffice())} testId="convert-from-file" />
        <RibbonButton icon={Images} label={t('ribbon.convert.fromImages')} onClick={() => void openResult(convertActions.fromImages())} testId="convert-from-images" />
      </RibbonGroup>
      <RibbonGroup label={t('ribbon.groups.fromPdf')}>
        <RibbonButton icon={Archive} label={t('pdfa.title')} disabled={d || !desktop} hint={desktop ? undefined : t('convert.desktopOnly')} onClick={() => openDialog('pdfa')} testId="convert-pdfa" />
        <RibbonButton icon={FileText} label={t('ribbon.convert.toWord')} disabled={d || !lo} hint={officeHint} onClick={() => void convertActions.toOffice('docx')} testId="convert-to-word" />
        <RibbonButton icon={FileSpreadsheet} label={t('ribbon.convert.toExcel')} disabled={d || !lo} hint={officeHint} onClick={() => void convertActions.toOffice('xlsx')} />
        <RibbonButton icon={Presentation} label={t('ribbon.convert.toPowerPoint')} disabled={d || !lo} hint={officeHint} onClick={() => void convertActions.toOffice('pptx')} />
        <RibbonButton icon={FileImage} label={t('ribbon.convert.toImages')} disabled={d} onClick={() => openDialog('toImages')} testId="convert-to-images" />
        <RibbonButton icon={TextQuote} label={t('ribbon.convert.toText')} disabled={d} onClick={() => void convertActions.toText()} testId="convert-to-text" />
      </RibbonGroup>
      <RibbonGroup label={t('ribbon.groups.ocr')}>
        <RibbonButton icon={ScanText} label={t('ribbon.convert.ocr')} disabled={d} onClick={() => openDialog('ocr')} testId="convert-ocr" />
      </RibbonGroup>
      <RibbonGroup label={t('batch.title')}>
        <RibbonButton icon={Files} label={t('batch.title')} onClick={() => openDialog('batch')} testId="convert-batch" />
      </RibbonGroup>
      <RibbonGroup label={t('ribbon.groups.extract')}>
        <RibbonButton icon={FileOutput} label={t('ribbon.convert.extractImages')} disabled={d} onClick={() => void convertActions.extractImages()} testId="convert-extract-images" />
        <RibbonButton icon={TextQuote} label={t('ribbon.convert.extractText')} disabled={d} onClick={() => openDialog('extractText')} testId="convert-extract-text" />
      </RibbonGroup>
    </>
  );
}
