// Modified by GladOffice: connect captured PDF feature dialogs.
import { useTranslation } from 'react-i18next';
import {
  Bookmark,
  Crop,
  Droplets,
  FileOutput,
  Hash,
  Heading,
  Link,
  Minimize2,
  PaintBucket,
  Paperclip,
  Plus,
  Replace,
  RotateCw,
  Scissors,
  Trash2,
} from 'lucide-react';
import { RibbonGroup } from '../RibbonGroup';
import { RibbonButton } from '../RibbonButton';
import { RibbonMenuButton } from '../RibbonMenuButton';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useUiStore } from '@/app/stores/uiStore';
import { useViewStore } from '@/app/stores/viewStore';
import { isOwnerUnlocked, readPermissions } from '@/engine/pdfium/security';
import { allPages, pageActions, targetPages } from '@/app/document/pageActions';

export function LayoutTab() {
  const { t } = useTranslation();
  const hasDoc = useDocumentStore((s) => s.doc !== null);
  const pageCount = useDocumentStore((s) => s.pages.length);
  const openDialog = useUiStore((s) => s.openDialog);
  const leftPanel = useViewStore((s) => s.leftPanel);
  const setLeftPanel = useViewStore((s) => s.setLeftPanel);
  const tool = useViewStore((s) => s.tool);
  const setTool = useViewStore((s) => s.setTool);
  const doc = useDocumentStore((s) => s.doc);
  const busy = useUiStore((s) => s.busy !== null);
  const permissions = doc && !doc.isDisposed ? readPermissions(doc) : null;
  const owner = !!doc && !doc.isDisposed && isOwnerUnlocked(doc);
  const canModify = !!permissions && (owner || permissions.modify) && !busy;
  const canCopy = !!permissions && (owner || permissions.copy) && !busy;
  const d = !hasDoc;

  return (
    <>
      <RibbonGroup label={t('ribbon.groups.pages')}>
        <RibbonButton
          icon={Plus}
          label={t('ribbon.layout.insert')}
          disabled={d}
          onClick={() => openDialog('insertPages')}
          testId="layout-insert"
        />
        <RibbonButton
          icon={Trash2}
          label={t('ribbon.layout.delete')}
          disabled={d || pageCount <= 1}
          onClick={() => openDialog('deletePages')}
          testId="layout-delete"
        />
        <RibbonButton
          icon={FileOutput}
          label={t('ribbon.layout.extract')}
          disabled={d}
          onClick={() => openDialog('extractPages')}
        />
        <RibbonButton
          icon={Replace}
          label={t('ribbon.layout.replace')}
          disabled={d}
          onClick={() => openDialog('replacePages')}
        />
        <RibbonMenuButton
          icon={RotateCw}
          label={t('ribbon.layout.rotate')}
          disabled={d}
          testId="layout-rotate"
          entries={[
            {
              label: t('layout.menu.rotateRight'),
              onSelect: () => void pageActions.rotate(targetPages(), 1),
              testId: 'rotate-right',
            },
            {
              label: t('layout.menu.rotateLeft'),
              onSelect: () => void pageActions.rotate(targetPages(), -1),
            },
            {
              label: t('layout.menu.rotate180'),
              onSelect: () => void pageActions.rotate(targetPages(), 2),
            },
            'separator',
            {
              label: t('layout.menu.rotateAllRight'),
              onSelect: () => void pageActions.rotate(allPages(), 1),
            },
            {
              label: t('layout.menu.rotateAllLeft'),
              onSelect: () => void pageActions.rotate(allPages(), -1),
            },
          ]}
        />
        <RibbonButton
          icon={Crop}
          label={t('ribbon.layout.crop')}
          disabled={d}
          active={tool === 'crop'}
          onClick={() => openDialog('crop')}
        />
        <RibbonButton
          icon={Scissors}
          label={t('ribbon.layout.split')}
          disabled={d || pageCount <= 1}
          onClick={() => openDialog('split')}
        />
      </RibbonGroup>
      <RibbonGroup label={t('ribbon.groups.pages')}>
        <RibbonButton
          icon={RotateCw}
          label={t('ribbon.layout.reverse')}
          disabled={!canModify || pageCount < 2}
          onClick={() => void pageActions.reverse()}
          testId="layout-reverse"
        />
        <RibbonButton
          icon={Crop}
          label={t('ribbon.layout.pageSize')}
          disabled={!canModify}
          onClick={() => openDialog('pageSize')}
          testId="layout-page-size"
        />
        <RibbonButton
          icon={FileOutput}
          label={t('ribbon.layout.nup')}
          disabled={!canCopy}
          onClick={() => openDialog('nup')}
          testId="layout-nup"
        />
        <RibbonButton
          icon={Scissors}
          label={t('ribbon.layout.splitGrid')}
          disabled={!canCopy}
          onClick={() => openDialog('splitGrid')}
          testId="layout-split-grid"
        />
      </RibbonGroup>
      <RibbonGroup label={t('ribbon.groups.decorate')}>
        <RibbonButton
          icon={Heading}
          label={t('ribbon.layout.headerFooter')}
          disabled={d}
          onClick={() => openDialog('headerFooter')}
        />
        <RibbonButton
          icon={Hash}
          label={t('bates.title')}
          disabled={d}
          onClick={() => openDialog('bates')}
          testId="layout-bates"
        />
        <RibbonButton
          icon={Hash}
          label={t('ribbon.layout.pageNumbers')}
          disabled={d}
          onClick={() => openDialog('pageNumbers')}
        />
        <RibbonButton
          icon={Droplets}
          label={t('ribbon.layout.watermark')}
          disabled={d}
          onClick={() => openDialog('watermark')}
        />
        <RibbonButton
          icon={PaintBucket}
          label={t('ribbon.layout.background')}
          disabled={d}
          onClick={() => openDialog('background')}
        />
      </RibbonGroup>
      <RibbonGroup label={t('ribbon.groups.navigation')}>
        <RibbonButton
          icon={Bookmark}
          label={t('ribbon.layout.bookmarks')}
          disabled={d}
          active={leftPanel === 'bookmarks'}
          onClick={() => setLeftPanel('bookmarks')}
        />
        <RibbonButton
          icon={Link}
          label={t('ribbon.layout.links')}
          hint={t('layout.linkHint')}
          disabled={d}
          active={tool === 'link'}
          onClick={() => setTool(tool === 'link' ? 'hand' : 'link')}
        />
        <RibbonButton
          icon={Paperclip}
          label={t('ribbon.layout.attachments')}
          disabled={d}
          active={leftPanel === 'attachments'}
          onClick={() => setLeftPanel('attachments')}
        />
      </RibbonGroup>
      <RibbonGroup label={t('ribbon.groups.optimize')}>
        <RibbonButton
          icon={Minimize2}
          label={t('ribbon.layout.compress')}
          disabled={d}
          onClick={() => openDialog('compress')}
        />
      </RibbonGroup>
    </>
  );
}
