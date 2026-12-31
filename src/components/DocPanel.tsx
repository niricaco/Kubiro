import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, FileText, Highlighter, ImagePlus, LayoutGrid, Maximize2, Minimize2, Minus, MousePointer2, PanelRightClose, Pencil, Plus, Search, Type, X } from 'lucide-react';
import { useTranslation } from '../i18n/useTranslation';
import { loadPdfjs } from '../engine/pdfParser';
import { pdfNameWith } from '../engine/pdfEdit';
import { editsHash, savePdfEdits } from '../engine/pdfSave';
import { deliverFile } from '../utils/exportFile';
import { clampDocWidth, DOC_DEFAULT_WIDTH, type DocItem, type DocPatch } from '../utils/docItems';
import { PdfPages } from './PdfPages';
import 'pdfjs-dist/web/pdf_viewer.css';

// the editing modes of PDF.js (AnnotationEditorType) and the settings used here (AnnotationEditorParamsType)
const MODE = { none: 0, text: 3, highlight: 9, image: 13, draw: 15 } as const;
const PARAM = { create: 2, textColor: 12, drawColor: 21, highlightColor: 31 } as const;
const HIGHLIGHTS = 'yellow=#FFFF98,green=#53FFBC,blue=#80EBFF,pink=#FFCBE6,red=#FF4F5F';
/** Edits are written into the document this long after the last one (they survive a reload from then on). */
const KEEP_AFTER_MS = 1200;

interface ViewerApi {
  currentPageNumber: number;
  pagesCount: number;
  currentScale: number;
  currentScaleValue: string;
  annotationEditorMode: { mode: number };
  eventBus: { dispatch(name: string, data: unknown): void; on(name: string, cb: (e: never) => void): void };
}

interface ViewerProps {
  doc: DocItem;
  editing: boolean;
  onPatch: (id: string, patch: DocPatch) => void;
  /** Writes the edits made so far into the document and gives back the whole file. */
  flushRef: React.RefObject<(() => Promise<Uint8Array>) | null>;
}

/** One PDF in pdf.js' normal page view: paging, zoom, text search, selectable text; with `editing`, tools to add to it. */
const DocViewer: React.FC<ViewerProps> = ({ doc, editing, onPatch, flushRef }) => {
  const { t } = useTranslation();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewerRef = useRef<HTMLDivElement | null>(null);
  const api = useRef<ViewerApi | null>(null);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(0);
  const [query, setQuery] = useState('');
  const [failed, setFailed] = useState(false);
  const [tool, setTool] = useState<number>(MODE.none);
  const [color, setColor] = useState('#d92d20');
  const [editable, setEditable] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const onPatchRef = useRef(onPatch);
  onPatchRef.current = onPatch;

  useEffect(() => {
    let disposed = false;
    let cleanup: (() => void) | null = null;
    (async () => {
      try {
        const pdfjs = await loadPdfjs();
        const lib = await import('pdfjs-dist/web/pdf_viewer.mjs');
        if (disposed || !containerRef.current || !viewerRef.current) return;
        const eventBus = new lib.EventBus();
        // External links open in a new tab (noopener), so the Kubiro page is never replaced.
        const linkService = new lib.PDFLinkService({
          eventBus,
          externalLinkTarget: lib.LinkTarget?.BLANK ?? 2,
          externalLinkRel: 'noopener noreferrer',
        });
        const findController = new lib.PDFFindController({ linkService, eventBus });
        const viewer = new lib.PDFViewer({
          container: containerRef.current,
          viewer: viewerRef.current,
          eventBus,
          linkService,
          findController,
          annotationEditorHighlightColors: HIGHLIGHTS,
        });
        linkService.setViewer(viewer);
        const task = pdfjs.getDocument({ data: doc.buffer.slice(), verbosity: 0 });
        const pdf = await task.promise;
        if (disposed) {
          await task.destroy();
          return;
        }
        eventBus.on('pagesinit', () => {
          viewer.currentScaleValue = 'page-width';
          setPages(viewer.pagesCount);
        });
        eventBus.on('pagechanging', (e: { pageNumber: number }) => setPage(e.pageNumber));
        viewer.setDocument(pdf);
        linkService.setDocument(pdf);
        api.current = viewer as unknown as ViewerApi;

        // What is typed, drawn or filled in lives in the viewer; a moment after the last change it is written into the
        // document itself, always starting from the file as it was opened here.
        const opened = doc.buffer;
        let latest = opened;
        let keptHash = editsHash(pdf);
        let timer = 0;
        let queue: Promise<unknown> = Promise.resolve();
        const keep = (leaving = false): Promise<Uint8Array> => {
          window.clearTimeout(timer);
          const run = queue.then(async () => {
            const hash = editsHash(pdf);
            if (hash !== keptHash) {
              const bytes = hash === '' ? opened : await savePdfEdits(pdf);
              keptHash = hash;
              latest = bytes;
              onPatchRef.current(doc.id, { buffer: bytes, unsaved: true, ...(leaving ? { rev: (doc.rev ?? 0) + 1 } : {}) });
              if (!disposed) setSaveFailed(false);
            }
            return latest;
          });
          queue = run.catch(() => undefined);
          return run;
        };
        const area = containerRef.current;
        const later = () => {
          window.clearTimeout(timer);
          timer = window.setTimeout(() => {
            // a text still being typed is not final: it is kept once the typing is over
            const el = document.activeElement as HTMLElement | null;
            if (el?.isContentEditable && area.contains(el)) return later();
            void keep().catch(() => !disposed && setSaveFailed(true));
          }, KEEP_AFTER_MS);
        };
        const storage = pdf.annotationStorage as unknown as { onSetModified: (() => void) | null };
        storage.onSetModified = later;
        eventBus.on('editingstateschanged', later);
        for (const type of ['pointerup', 'keyup', 'change'] as const) area.addEventListener(type, later);
        const flush = async () => {
          if ((viewer.annotationEditorMode as unknown as number) > MODE.none) viewer.annotationEditorMode = { mode: MODE.none }; // ends typing
          setTool(MODE.none);
          await new Promise((r) => window.setTimeout(r, 0));
          return keep();
        };
        flushRef.current = flush;
        eventBus.on('annotationeditoruimanager', () => !disposed && setEditable(true));
        cleanup = () => {
          api.current = null;
          if (flushRef.current === flush) flushRef.current = null;
          for (const type of ['pointerup', 'keyup', 'change'] as const) area.removeEventListener(type, later);
          window.clearTimeout(timer);
          void keep(true)
            .catch(() => undefined)
            .finally(() => void task.destroy());
        };
      } catch {
        if (!disposed) setFailed(true);
      }
    })();
    return () => {
      disposed = true;
      cleanup?.();
    };
  }, [doc.id, doc.rev]);

  const pick = (mode: number) => {
    const v = api.current;
    if (!v || !editable) return;
    const next = mode === tool && mode !== MODE.image ? MODE.none : mode;
    if (next !== tool) v.annotationEditorMode = { mode: next };
    setTool(next);
    if (next === MODE.text || next === MODE.draw) window.setTimeout(() => paint(color, next), 0);
    // the picture tool has nothing to click on the page: it asks for the file at once
    if (next === MODE.image) window.setTimeout(() => param(PARAM.create, {}), 100);
  };
  const param = (type: number, value: unknown) => api.current?.eventBus.dispatch('switchannotationeditorparams', { source: window, type, value });
  const paint = (c: string, mode = tool) => {
    if (mode === MODE.text) param(PARAM.textColor, c);
    if (mode === MODE.draw) param(PARAM.drawColor, c);
  };
  // leaving the editing bar puts the tool down
  useEffect(() => {
    if (editing || tool === MODE.none) return;
    if (api.current) api.current.annotationEditorMode = { mode: MODE.none };
    setTool(MODE.none);
  }, [editing, tool]);

  const find = (again = false, prev = false) => {
    api.current?.eventBus.dispatch('find', {
      source: window,
      type: again ? 'again' : '',
      query,
      caseSensitive: false,
      entireWord: false,
      highlightAll: true,
      findPrevious: prev,
      matchDiacritics: false,
    });
  };
  const zoom = (f: number) => {
    const v = api.current;
    if (v) v.currentScale = Math.max(0.2, Math.min(5, v.currentScale * f));
  };
  const btn = 'p-1.5 rounded text-slate-300 hover:text-white hover:bg-white/[0.08] disabled:opacity-30';

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <div className="flex items-center gap-1 px-2 py-1.5 border-b border-white/10 text-xs text-slate-300 flex-wrap">
        <button className={btn} aria-label={t.docs.prevPage} title={t.docs.prevPage} disabled={page <= 1} onClick={() => api.current && (api.current.currentPageNumber = page - 1)}>
          <ChevronLeft className="w-3.5 h-3.5" />
        </button>
        <input
          aria-label={t.docs.page}
          className="w-9 px-1 py-0.5 rounded bg-[#0E1116] border border-white/10 text-center font-mono"
          value={page}
          onChange={(e) => {
            const n = parseInt(e.target.value, 10);
            if (n >= 1 && n <= pages && api.current) api.current.currentPageNumber = n;
            else if (!Number.isNaN(n)) setPage(Math.min(Math.max(n, 1), Math.max(pages, 1)));
          }}
        />
        <span className="font-mono text-slate-400">/ {pages || '…'}</span>
        <button className={btn} aria-label={t.docs.nextPage} title={t.docs.nextPage} disabled={pages > 0 && page >= pages} onClick={() => api.current && (api.current.currentPageNumber = page + 1)}>
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
        <span className="w-px h-4 bg-white/10 mx-1" />
        <button className={btn} aria-label={t.docs.zoomOut} title={t.docs.zoomOut} onClick={() => zoom(1 / 1.2)}>
          <Minus className="w-3.5 h-3.5" />
        </button>
        <button className={btn} aria-label={t.docs.zoomIn} title={t.docs.zoomIn} onClick={() => zoom(1.2)}>
          <Plus className="w-3.5 h-3.5" />
        </button>
        <button className="px-1.5 py-0.5 rounded text-[11px] text-slate-300 hover:bg-white/[0.08]" onClick={() => api.current && (api.current.currentScaleValue = 'page-width')}>
          {t.docs.fitWidth}
        </button>
        <span className="w-px h-4 bg-white/10 mx-1" />
        <div className="flex items-center gap-1 flex-1 min-w-[120px]">
          <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <input
            aria-label={t.docs.search}
            placeholder={t.docs.search}
            className="flex-1 min-w-0 px-1.5 py-0.5 rounded bg-[#0E1116] border border-white/10"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter') find(true, e.shiftKey);
            }}
          />
          <button className={btn} aria-label={t.docs.findNext} title={t.docs.findNext} onClick={() => find(true, false)}>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
      {editing && (
        <div className="flex items-center gap-1 px-2 py-1.5 border-b border-white/10 text-xs text-slate-300 flex-wrap" data-testid="doc-edit-bar">
          {(
            [
              [MODE.none, MousePointer2, t.docs.toolSelect],
              [MODE.text, Type, t.docs.toolText],
              [MODE.highlight, Highlighter, t.docs.toolHighlight],
              [MODE.draw, Pencil, t.docs.toolDraw],
              [MODE.image, ImagePlus, t.docs.toolImage],
            ] as const
          ).map(([mode, Icon, label]) => (
            <button
              key={mode}
              disabled={!editable}
              aria-pressed={tool === mode}
              onClick={() => pick(mode)}
              className={`px-2 py-1 rounded flex items-center gap-1 text-[11px] disabled:opacity-30 ${tool === mode ? 'bg-sky-500/25 text-sky-200' : 'text-slate-300 hover:bg-white/[0.08]'}`}
            >
              <Icon className="w-3.5 h-3.5" /> {label}
            </button>
          ))}
          {(tool === MODE.text || tool === MODE.draw) && (
            <input
              type="color"
              aria-label={t.docs.color}
              title={t.docs.color}
              value={color}
              onChange={(e) => {
                setColor(e.target.value);
                paint(e.target.value);
              }}
              className="w-6 h-6 rounded bg-transparent cursor-pointer"
            />
          )}
          <span className="basis-full text-[10px] text-slate-400">{pages > 0 && !editable ? t.docs.notEditable : t.docs.editHint}</span>
        </div>
      )}
      {saveFailed && (
        <div role="alert" className="px-3 py-1.5 text-[11px] text-red-200 bg-red-500/15 border-b border-white/10">
          {t.docs.saveFailed}
        </div>
      )}
      <div className="relative flex-1 min-h-0 bg-[#1a1f29]">
        <div ref={containerRef} className="absolute inset-0 overflow-auto" data-testid="doc-viewer-container">
          <div ref={viewerRef} className="pdfViewer" />
        </div>
        {failed && <div className="absolute inset-0 flex items-center justify-center text-sm text-red-300 p-4">{t.docs.failed}</div>}
      </div>
    </div>
  );
};

interface Props {
  docs: DocItem[];
  activeId: string | null;
  width: number;
  onWidthChange: (w: number) => void;
  onWidthCommit: (w: number) => void;
  onSelect: (id: string) => void;
  onCloseDoc: (id: string) => void;
  onHide: () => void;
  onOpenFile: () => void;
  onOpenAsDrawing: (id: string, buffer?: Uint8Array) => void;
  onPatchDoc: (id: string, patch: DocPatch) => void;
  /** Opens a file made here (pages taken out) as a further document. */
  onNewDoc: (fileName: string, buffer: Uint8Array) => void;
  /** The panel covers the 3D view (nothing but documents is open, or the user asked for it). */
  wide: boolean;
  /** Where the wide panel starts: the width of the open sidebar. */
  wideLeft: number;
  onToggleWide: () => void;
  notice?: string | null;
  onDismissNotice?: () => void;
}

export const DocPanel: React.FC<Props> = ({
  docs,
  activeId,
  width,
  onWidthChange,
  onWidthCommit,
  onSelect,
  onCloseDoc,
  onHide,
  onOpenFile,
  onOpenAsDrawing,
  onPatchDoc,
  onNewDoc,
  wide,
  wideLeft,
  onToggleWide,
  notice,
  onDismissNotice,
}) => {
  const { t } = useTranslation();
  const active = docs.find((d) => d.id === activeId) ?? docs[0] ?? null;
  const [editing, setEditing] = useState(false);
  const [pagesOf, setPagesOf] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const flushRef = useRef<(() => Promise<Uint8Array>) | null>(null);
  const arranging = !!active && pagesOf === active.id;
  /** The active document with everything edited so far; null when the edits cannot be written into it. */
  const current = async (): Promise<Uint8Array | null> => {
    if (!active) return null;
    setError(null);
    try {
      return (await flushRef.current?.()) ?? active.buffer;
    } catch {
      setError(t.docs.saveFailed);
      return null;
    }
  };
  const save = async () => {
    const data = await current();
    if (!data || !active) return;
    const name = active.unsaved || data !== active.buffer ? pdfNameWith(active.fileName, t.docs.suffixEdited) : active.fileName;
    const result = await deliverFile(new Blob([data as BlobPart], { type: 'application/pdf' }), name, active.fileName);
    if (result !== 'cancelled') onPatchDoc(active.id, { unsaved: false });
  };
  const headBtn = 'px-1.5 py-0.5 rounded text-[11px] whitespace-nowrap flex items-center gap-1';
  return (
    <aside
      className={`${wide ? 'absolute inset-y-0 right-0 z-30' : 'relative shrink-0 h-full'} flex flex-col bg-[#121822] border-l border-white/10`}
      style={wide ? { left: wideLeft } : { width }}
      data-testid="doc-panel"
      data-wide={wide}
    >
      {!wide && <div
        role="separator"
        aria-orientation="vertical"
        onDoubleClick={() => onWidthCommit(DOC_DEFAULT_WIDTH)}
        onPointerDown={(e) => {
          e.preventDefault();
          const id = e.pointerId;
          const startX = e.clientX;
          const startW = width;
          let last = startW;
          const move = (ev: PointerEvent) => {
            if (ev.pointerId !== id) return;
            last = clampDocWidth(startW - (ev.clientX - startX), 340);
            onWidthChange(last);
          };
          const end = (ev: PointerEvent) => {
            if (ev.pointerId !== id) return;
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', end);
            window.removeEventListener('pointercancel', end);
            document.body.style.cursor = '';
            onWidthCommit(last);
          };
          document.body.style.cursor = 'col-resize';
          window.addEventListener('pointermove', move);
          window.addEventListener('pointerup', end);
          window.addEventListener('pointercancel', end);
        }}
        className="absolute left-0 top-0 bottom-0 w-1.5 -ml-0.5 cursor-col-resize z-20 hover:bg-sky-500/40"
        title={t.docs.resize}
      />}
      <div className="flex items-center gap-1 px-2 pt-2 border-b border-white/10 overflow-x-auto">
        {docs.map((d) => (
          <div
            key={d.id}
            className={`flex items-center gap-1 pl-2 pr-1 py-1 rounded-t text-xs max-w-[180px] ${
              d.id === active?.id ? 'bg-[#1a1f29] text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <button className="truncate" onClick={() => onSelect(d.id)} title={d.fileName}>
              <FileText className="w-3 h-3 inline mr-1 -mt-0.5" />
              {d.fileName}
              {d.unsaved && <span title={t.docs.unsaved}> •</span>}
            </button>
            <button className="p-0.5 rounded hover:bg-white/10" aria-label={t.docs.close} title={t.docs.close} onClick={() => (!d.unsaved || window.confirm(t.docs.closeUnsaved.replace('{file}', d.fileName))) && onCloseDoc(d.id)}>
              <X className="w-3 h-3" />
            </button>
          </div>
        ))}
        <button className="ml-1 p-1 rounded text-slate-300 hover:bg-white/10" aria-label={t.docs.open} title={t.docs.open} onClick={onOpenFile}>
          <Plus className="w-3.5 h-3.5" />
        </button>
        <span className="flex-1" />
        <button
          className="p-1 rounded text-slate-300 hover:bg-white/10"
          aria-label={wide ? t.docs.narrow : t.docs.wide}
          title={wide ? t.docs.narrow : t.docs.wide}
          onClick={onToggleWide}
          data-testid="doc-wide"
        >
          {wide ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
        </button>
        <button className="p-1 rounded text-slate-300 hover:bg-white/10" aria-label={t.docs.hide} title={t.docs.hide} onClick={onHide}>
          <PanelRightClose className="w-3.5 h-3.5" />
        </button>
      </div>
      {active && !arranging && (
        <div className="flex items-center gap-1 px-2 pt-1.5 text-slate-300 flex-wrap">
          <button
            className={`${headBtn} ${editing ? 'bg-sky-500/25 text-sky-200' : 'hover:bg-white/10'}`}
            aria-pressed={editing}
            onClick={() => setEditing((v) => !v)}
            data-testid="doc-edit"
          >
            <Pencil className="w-3 h-3" /> {t.docs.edit}
          </button>
          <button
            className={`${headBtn} hover:bg-white/10`}
            title={t.docs.pagesTitle}
            onClick={async () => {
              if (await current()) setPagesOf(active.id);
            }}
            data-testid="doc-pages"
          >
            <LayoutGrid className="w-3 h-3" /> {t.docs.pages}
          </button>
          <button className={`${headBtn} hover:bg-white/10`} title={t.docs.saveHint} onClick={() => void save()} data-testid="doc-save">
            <Download className="w-3 h-3" /> {t.docs.save}
          </button>
          <span className="flex-1" />
          <button
            className={`${headBtn} hover:bg-white/10`}
            onClick={async () => {
              const data = await current();
              if (data) onOpenAsDrawing(active.id, data);
            }}
            title={t.docs.asDrawingHint}
          >
            {t.docs.asDrawing}
          </button>
        </div>
      )}
      {error && (
        <div role="alert" className="px-3 py-1.5 text-[11px] text-red-200 bg-red-500/15 border-b border-white/10">
          {error}
        </div>
      )}
      {notice && (
        <div className="flex items-start gap-2 px-3 py-1.5 text-[11px] bg-sky-500/10 text-sky-200 border-b border-white/10">
          <span className="flex-1">{notice}</span>
          <button className="p-0.5 rounded hover:bg-white/10" aria-label={t.docs.close} onClick={onDismissNotice}>
            <X className="w-3 h-3" />
          </button>
        </div>
      )}
      {active && arranging ? (
        <PdfPages
          key={`${active.id}:pages`}
          source={{ name: active.fileName, data: active.buffer }}
          others={docs.filter((d) => d.id !== active.id).map((d) => ({ name: d.fileName, data: d.buffer }))}
          onCancel={() => setPagesOf(null)}
          onDone={(buffer) => {
            onPatchDoc(active.id, { buffer, unsaved: true, rev: (active.rev ?? 0) + 1 });
            setPagesOf(null);
          }}
          onExtract={(name, buffer) => {
            setPagesOf(null);
            onNewDoc(name, buffer);
          }}
        />
      ) : active ? (
        <DocViewer key={`${active.id}:${active.rev ?? 0}`} doc={active} editing={editing} onPatch={onPatchDoc} flushRef={flushRef} />
      ) : (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 text-sm text-slate-400 p-6 text-center">
          <span>{t.docs.empty}</span>
          <button className="px-3 py-1.5 rounded bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold" onClick={onOpenFile}>
            {t.docs.open}
          </button>
        </div>
      )}
    </aside>
  );
};
