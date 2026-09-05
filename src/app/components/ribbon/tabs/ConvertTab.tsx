import { useTranslation } from 'react-i18next';
import { FileImage, FileInput, FileOutput, FileSpreadsheet, FileText, Images, Presentation, ScanText, TextQuote } from 'lucide-react';
import { RibbonGroup } from '../RibbonGroup';
import { RibbonButton } from '../RibbonButton';

export function ConvertTab() {
  const { t } = useTranslation();
  return (
    <>
      <RibbonGroup label={t('ribbon.groups.toPdf')}>
        <RibbonButton icon={FileInput} label={t('ribbon.convert.fromFile')} disabled />
        <RibbonButton icon={Images} label={t('ribbon.convert.fromImages')} disabled />
      </RibbonGroup>
      <RibbonGroup label={t('ribbon.groups.fromPdf')}>
        <RibbonButton icon={FileText} label={t('ribbon.convert.toWord')} disabled />
        <RibbonButton icon={FileSpreadsheet} label={t('ribbon.convert.toExcel')} disabled />
        <RibbonButton icon={Presentation} label={t('ribbon.convert.toPowerPoint')} disabled />
        <RibbonButton icon={FileImage} label={t('ribbon.convert.toImages')} disabled />
        <RibbonButton icon={TextQuote} label={t('ribbon.convert.toText')} disabled />
      </RibbonGroup>
      <RibbonGroup label={t('ribbon.groups.ocr')}>
        <RibbonButton icon={ScanText} label={t('ribbon.convert.ocr')} disabled />
      </RibbonGroup>
      <RibbonGroup label={t('ribbon.groups.extract')}>
        <RibbonButton icon={FileOutput} label={t('ribbon.convert.extractImages')} disabled />
        <RibbonButton icon={TextQuote} label={t('ribbon.convert.extractText')} disabled />
      </RibbonGroup>
    </>
  );
}
