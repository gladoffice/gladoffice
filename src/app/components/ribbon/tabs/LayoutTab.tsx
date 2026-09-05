import { useTranslation } from 'react-i18next';
import { Bookmark, Crop, Droplets, FileOutput, Hash, Heading, Link, Minimize2, PaintBucket, Paperclip, Plus, Replace, RotateCw, Scissors, Trash2 } from 'lucide-react';
import { RibbonGroup } from '../RibbonGroup';
import { RibbonButton } from '../RibbonButton';

export function LayoutTab() {
  const { t } = useTranslation();
  return (
    <>
      <RibbonGroup label={t('ribbon.groups.pages')}>
        <RibbonButton icon={Plus} label={t('ribbon.layout.insert')} disabled />
        <RibbonButton icon={Trash2} label={t('ribbon.layout.delete')} disabled />
        <RibbonButton icon={FileOutput} label={t('ribbon.layout.extract')} disabled />
        <RibbonButton icon={Replace} label={t('ribbon.layout.replace')} disabled />
        <RibbonButton icon={RotateCw} label={t('ribbon.layout.rotate')} disabled />
        <RibbonButton icon={Crop} label={t('ribbon.layout.crop')} disabled />
        <RibbonButton icon={Scissors} label={t('ribbon.layout.split')} disabled />
      </RibbonGroup>
      <RibbonGroup label={t('ribbon.groups.decorate')}>
        <RibbonButton icon={Heading} label={t('ribbon.layout.headerFooter')} disabled />
        <RibbonButton icon={Hash} label={t('ribbon.layout.pageNumbers')} disabled />
        <RibbonButton icon={Droplets} label={t('ribbon.layout.watermark')} disabled />
        <RibbonButton icon={PaintBucket} label={t('ribbon.layout.background')} disabled />
      </RibbonGroup>
      <RibbonGroup label={t('ribbon.groups.navigation')}>
        <RibbonButton icon={Bookmark} label={t('ribbon.layout.bookmarks')} disabled />
        <RibbonButton icon={Link} label={t('ribbon.layout.links')} disabled />
        <RibbonButton icon={Paperclip} label={t('ribbon.layout.attachments')} disabled />
      </RibbonGroup>
      <RibbonGroup label={t('ribbon.groups.optimize')}>
        <RibbonButton icon={Minimize2} label={t('ribbon.layout.compress')} disabled />
      </RibbonGroup>
    </>
  );
}
