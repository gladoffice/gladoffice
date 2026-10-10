import { useTranslation } from 'react-i18next';
import {
  Combine,
  FileText,
  Hand,
  Highlighter,
  Maximize,
  MousePointer2,
  Search,
  Signature,
  SquarePen,
  StickyNote,
  StretchHorizontal,
  Type,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { RibbonGroup, RibbonStack } from '../RibbonGroup';
import { RibbonButton } from '../RibbonButton';
import { useViewStore } from '@/app/stores/viewStore';
import { useDocumentStore } from '@/app/stores/documentStore';
import { enterEditMode, exitEditMode } from '@/app/editor/editorSession';
import { pageActions } from '@/app/document/pageActions';
import { useAnnotationStore } from '@/app/stores/annotationStore';
import { useUiStore } from '@/app/stores/uiStore';
import { convertActions } from '@/app/convert/convertActions';
import { SvelteFeature } from '../../SvelteFeature';
import ViewControls from '@/web-svelte/ViewControls.svelte';

export function HomeTab() {
  const { t, i18n } = useTranslation();
  const facing = useViewStore((s) => s.facing);
  const setFacing = useViewStore((s) => s.setFacing);
  const night = useViewStore((s) => s.night);
  const setNight = useViewStore((s) => s.setNight);
  const tool = useViewStore((s) => s.tool);
  const setTool = useViewStore((s) => s.setTool);
  const zoomIn = useViewStore((s) => s.zoomIn);
  const zoomOut = useViewStore((s) => s.zoomOut);
  const zoomMode = useViewStore((s) => s.zoomMode);
  const setZoomMode = useViewStore((s) => s.setZoomMode);
  const setZoom = useViewStore((s) => s.setZoom);
  const hasDoc = useDocumentStore((s) => s.doc !== null);
  const editing = tool === 'edit' || tool === 'addText';
  const setFindOpen = useAnnotationStore((s) => s.setFindOpen);
  const findOpen = useAnnotationStore((s) => s.findOpen);
  const openDialog = useUiStore((s) => s.openDialog);

  return (
    <>
      <RibbonGroup label={t('ribbon.groups.tools')}>
        <RibbonButton
          icon={Hand}
          label={t('ribbon.home.hand')}
          active={tool === 'hand'}
          onClick={() => setTool('hand')}
          testId="tool-hand"
        />
        <RibbonButton
          icon={MousePointer2}
          label={t('ribbon.home.select')}
          active={tool === 'select'}
          onClick={() => setTool('select')}
          testId="tool-select"
        />
      </RibbonGroup>
      <RibbonGroup label={t('ribbon.groups.zoom')}>
        <RibbonButton
          icon={ZoomIn}
          label={t('ribbon.home.zoomIn')}
          onClick={zoomIn}
          disabled={!hasDoc}
          testId="zoom-in"
        />
        <RibbonButton
          icon={ZoomOut}
          label={t('ribbon.home.zoomOut')}
          onClick={zoomOut}
          disabled={!hasDoc}
          testId="zoom-out"
        />
        <RibbonStack>
          <RibbonButton
            size="small"
            icon={StretchHorizontal}
            label={t('ribbon.home.fitWidth')}
            active={zoomMode === 'fit-width'}
            onClick={() => setZoomMode('fit-width')}
            disabled={!hasDoc}
          />
          <RibbonButton
            size="small"
            icon={Maximize}
            label={t('ribbon.home.fitPage')}
            active={zoomMode === 'fit-page'}
            onClick={() => setZoomMode('fit-page')}
            disabled={!hasDoc}
          />
          <RibbonButton
            size="small"
            icon={Search}
            label={t('ribbon.home.actualSize')}
            onClick={() => setZoom(1)}
            disabled={!hasDoc}
          />
        </RibbonStack>
      </RibbonGroup>
      <RibbonGroup label={t('ribbon.groups.edit')}>
        <RibbonButton
          icon={SquarePen}
          label={t('ribbon.home.edit')}
          hint={t('ribbon.home.editHint')}
          active={editing}
          disabled={!hasDoc}
          onClick={() => (editing ? exitEditMode() : void enterEditMode())}
          testId="home-edit"
        />
        <RibbonButton
          icon={Type}
          label={t('ribbon.home.typeText')}
          active={tool === 'addText'}
          disabled={!hasDoc}
          onClick={() => {
            if (tool === 'addText') setTool('edit');
            else void enterEditMode().then(() => setTool('addText'));
          }}
          testId="home-type-text"
        />
      </RibbonGroup>
      <RibbonGroup label={t('ribbon.groups.navigation')}>
        <SvelteFeature
          component={ViewControls}
          props={{
            lang: i18n.language,
            night,
            facing,
            disabled: !hasDoc,
            onNight: setNight,
            onFacing: setFacing,
          }}
        />
      </RibbonGroup>
      <RibbonGroup label={t('ribbon.groups.sign')}>
        <RibbonButton
          icon={Signature}
          label={t('ribbon.home.quickSign')}
          disabled={!hasDoc}
          onClick={() => openDialog('quickSign')}
          testId="home-quicksign"
        />
      </RibbonGroup>
      <RibbonGroup label={t('ribbon.groups.create')}>
        <RibbonButton
          icon={Combine}
          label={t('ribbon.home.combine')}
          disabled={!hasDoc}
          onClick={() => void pageActions.combine()}
        />
        <RibbonButton
          icon={FileText}
          label={t('ribbon.home.toWord')}
          disabled={!hasDoc}
          onClick={() => void convertActions.toOffice('docx')}
        />
      </RibbonGroup>
      <RibbonGroup label={t('ribbon.groups.markup')}>
        <RibbonButton
          icon={Highlighter}
          label={t('ribbon.home.highlight')}
          disabled={!hasDoc}
          active={tool === 'highlight'}
          onClick={() => setTool(tool === 'highlight' ? 'hand' : 'highlight')}
          testId="home-highlight"
        />
        <RibbonButton
          icon={StickyNote}
          label={t('ribbon.home.note')}
          disabled={!hasDoc}
          active={tool === 'note'}
          onClick={() => setTool(tool === 'note' ? 'hand' : 'note')}
          testId="home-note"
        />
      </RibbonGroup>
      <RibbonGroup label={t('ribbon.groups.find')}>
        <RibbonButton
          icon={Search}
          label={t('ribbon.home.find')}
          disabled={!hasDoc}
          active={findOpen}
          onClick={() => setFindOpen(!findOpen)}
          testId="home-find"
        />
      </RibbonGroup>
    </>
  );
}
