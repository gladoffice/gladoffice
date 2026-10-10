// SPDX-License-Identifier: Apache-2.0
import { useEffect, useState } from 'react';
import { buildHeadingOutline, type HeadingNode } from '@/app/navigation/heading-outline';
import { SvelteFeature } from '@/app/components/SvelteFeature';
import HeadingOutline from '@/web-svelte/HeadingOutline.svelte';
import { useTranslation } from 'react-i18next';
import {
  ChevronDown,
  ChevronRight,
  Indent,
  Outdent,
  Pencil,
  Plus,
  Trash2,
  Crosshair,
} from 'lucide-react';
import clsx from 'clsx';
import { readBookmarks, writeBookmarks, type Bookmark } from '@/engine/pdfium/bookmarks';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useViewStore } from '@/app/stores/viewStore';
import { runDocumentOp } from '@/app/document/runDocumentOp';

type Path = number[];

function at(list: Bookmark[], path: Path): Bookmark | undefined {
  let cur: Bookmark | undefined;
  let arr = list;
  for (const i of path) {
    cur = arr[i];
    if (!cur) return undefined;
    arr = cur.children;
  }
  return cur;
}

function parentList(list: Bookmark[], path: Path): Bookmark[] {
  let arr = list;
  for (const i of path.slice(0, -1)) arr = arr[i]!.children;
  return arr;
}

function clone(list: Bookmark[]): Bookmark[] {
  return list.map((b) => ({ ...b, children: clone(b.children) }));
}

function IconButton({
  icon: Icon,
  label,
  onClick,
  disabled,
}: {
  icon: typeof Plus;
  label: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      disabled={disabled}
      className="rounded p-1 text-slate-600 hover:bg-slate-200 disabled:opacity-40"
    >
      <Icon size={14} />
    </button>
  );
}

export function BookmarksPanel() {
  const { t, i18n } = useTranslation();
  const doc = useDocumentStore((s) => s.doc);
  const revision = useDocumentStore((s) => s.revision);
  const pageRevisions = useDocumentStore((s) => s.pageRevisions);
  const [generated, setGenerated] = useState<{
    doc: typeof doc;
    revision: number;
    pageRevisions: number[];
    nodes: HeadingNode[];
  } | null>(null);
  const currentPage = useViewStore((s) => s.currentPage);
  const goToPage = useViewStore((s) => s.goToPage);
  const [list, setList] = useState<Bookmark[]>(() => (doc ? readBookmarks(doc) : []));
  const [selected, setSelected] = useState<Path | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<{ path: Path; title: string } | null>(null);

  // Re-read the outline when the document (or its revision) changes; done
  // during render so no effect needs to set state.
  const [synced, setSynced] = useState({ doc, revision });
  if (synced.doc !== doc || synced.revision !== revision) {
    setSynced({ doc, revision });
    setList(doc ? readBookmarks(doc) : []);
    setSelected(null);
  }

  useEffect(() => {
    if (!doc || doc.isDisposed || list.length) return;
    let cancelled = false;
    const isCurrent = () =>
      !cancelled &&
      useDocumentStore.getState().doc === doc &&
      useDocumentStore.getState().revision === revision &&
      useDocumentStore.getState().pageRevisions === pageRevisions;
    void buildHeadingOutline(doc, isCurrent)
      .then((nodes) => {
        if (nodes && isCurrent()) setGenerated({ doc, revision, pageRevisions, nodes });
      })
      .catch(() => {
        /* Unsupported text extraction leaves the existing empty state. */
      });
    return () => {
      cancelled = true;
    };
  }, [doc, revision, pageRevisions, list.length]);
  const generatedNodes =
    generated?.doc === doc &&
    generated.revision === revision &&
    generated.pageRevisions === pageRevisions
      ? generated.nodes
      : [];

  const commit = (next: Bookmark[]) => {
    setList(next);
    void runDocumentOp('bookmarks', (d) => writeBookmarks(d, next));
  };

  const add = () => {
    const next = clone(list);
    const node: Bookmark = {
      title: t('panels.bookmarkDefault', { page: currentPage + 1 }),
      pageIndex: currentPage,
      children: [],
    };
    if (selected) {
      const arr = parentList(next, selected);
      arr.splice(selected[selected.length - 1]! + 1, 0, node);
      setSelected([...selected.slice(0, -1), selected[selected.length - 1]! + 1]);
    } else {
      next.push(node);
      setSelected([next.length - 1]);
    }
    commit(next);
  };
  const remove = () => {
    if (!selected) return;
    const next = clone(list);
    parentList(next, selected).splice(selected[selected.length - 1]!, 1);
    setSelected(null);
    commit(next);
  };
  const rename = (path: Path, title: string) => {
    const next = clone(list);
    const node = at(next, path);
    if (node) node.title = title || node.title;
    commit(next);
  };
  const retarget = () => {
    if (!selected) return;
    const next = clone(list);
    const node = at(next, selected);
    if (node) {
      node.pageIndex = currentPage;
      delete node.uri;
    }
    commit(next);
  };
  const indent = () => {
    if (!selected) return;
    const idx = selected[selected.length - 1]!;
    if (idx === 0) return;
    const next = clone(list);
    const arr = parentList(next, selected);
    const [node] = arr.splice(idx, 1);
    arr[idx - 1]!.children.push(node!);
    setSelected([...selected.slice(0, -1), idx - 1, arr[idx - 1]!.children.length - 1]);
    commit(next);
  };
  const outdent = () => {
    if (!selected || selected.length < 2) return;
    const next = clone(list);
    const idx = selected[selected.length - 1]!;
    const parentPath = selected.slice(0, -1);
    const arr = parentList(next, selected);
    const [node] = arr.splice(idx, 1);
    const grand = parentList(next, parentPath);
    const pIdx = parentPath[parentPath.length - 1]!;
    grand.splice(pIdx + 1, 0, node!);
    setSelected([...parentPath.slice(0, -1), pIdx + 1]);
    commit(next);
  };

  const render = (items: Bookmark[], base: Path, depth: number): React.ReactNode =>
    items.map((b, i) => {
      const path = [...base, i];
      const key = path.join('.');
      const isSel = selected?.join('.') === key;
      const isCollapsed = collapsed.has(key);
      return (
        <div key={key}>
          <div
            className={clsx(
              'flex items-center gap-1 rounded py-0.5 pr-1 text-[12px]',
              isSel ? 'bg-blue-100 text-blue-900' : 'hover:bg-slate-200',
            )}
            style={{ paddingLeft: 4 + depth * 14 }}
            onClick={() => {
              setSelected(path);
              if (b.pageIndex !== null) goToPage(b.pageIndex);
            }}
            onDoubleClick={() => setEditing({ path, title: b.title })}
            data-testid={`bookmark-${key}`}
          >
            <button
              type="button"
              className={clsx(
                'h-4 w-4 shrink-0 text-slate-500',
                b.children.length === 0 && 'invisible',
              )}
              onClick={(e) => {
                e.stopPropagation();
                const next = new Set(collapsed);
                if (isCollapsed) next.delete(key);
                else next.add(key);
                setCollapsed(next);
              }}
            >
              {isCollapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
            </button>
            {editing && editing.path.join('.') === key ? (
              <input
                autoFocus
                className="h-5 flex-1 rounded border border-slate-300 bg-white px-1 text-[12px]"
                value={editing.title}
                onChange={(e) => setEditing({ path, title: e.target.value })}
                onBlur={() => {
                  rename(path, editing.title.trim());
                  setEditing(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                  if (e.key === 'Escape') setEditing(null);
                }}
                onClick={(e) => e.stopPropagation()}
              />
            ) : (
              <span className="flex-1 truncate">{b.title || '—'}</span>
            )}
            <span className="shrink-0 text-[10px] text-slate-400">
              {b.pageIndex !== null ? b.pageIndex + 1 : b.uri ? '↗' : ''}
            </span>
          </div>
          {!isCollapsed && b.children.length > 0 && render(b.children, path, depth + 1)}
        </div>
      );
    });

  return (
    <div className="flex h-full flex-col" data-testid="bookmarks-panel">
      <div className="flex flex-wrap items-center gap-0.5 border-b border-slate-200 px-1 py-0.5 sm:flex-nowrap">
        <IconButton icon={Plus} label={t('panels.bookmarkAdd')} onClick={add} disabled={!doc} />
        <IconButton
          icon={Pencil}
          label={t('panels.bookmarkRename')}
          onClick={() =>
            selected && setEditing({ path: selected, title: at(list, selected)?.title ?? '' })
          }
          disabled={!selected}
        />
        <IconButton
          icon={Crosshair}
          label={t('panels.bookmarkSetTarget')}
          onClick={retarget}
          disabled={!selected}
        />
        <IconButton
          icon={Indent}
          label={t('panels.bookmarkIndent')}
          onClick={indent}
          disabled={!selected}
        />
        <IconButton
          icon={Outdent}
          label={t('panels.bookmarkOutdent')}
          onClick={outdent}
          disabled={!selected || selected.length < 2}
        />
        <IconButton
          icon={Trash2}
          label={t('panels.bookmarkDelete')}
          onClick={remove}
          disabled={!selected}
        />
      </div>
      <div className="flex-1 overflow-y-auto p-1">
        {list.length === 0 ? (
          generatedNodes.length ? (
            <SvelteFeature
              component={HeadingOutline}
              props={{ lang: i18n.language, nodes: generatedNodes, onNavigate: goToPage }}
            />
          ) : (
            <p className="p-2 text-[12px] text-slate-500">{t('panels.bookmarksEmpty')}</p>
          )
        ) : (
          render(list, [], 0)
        )}
      </div>
    </div>
  );
}
