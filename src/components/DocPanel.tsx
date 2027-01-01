import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Columns2, Download, FileText, Highlighter, ImagePlus, LayoutGrid, Maximize2, Minimize2, Minus, MousePointer2, PanelRightClose, Pencil, Plus, Search, Type, X } from 'lucide-react';
import { useTranslation } from '../i18n/useTranslation';
import { loadPdfjs } from '../engine/pdfParser';
import { pdfNameWith } from '../engine/pdfEdit';
import { savePdfEdits, takeEdits } from '../engine/pdfSave';
import { deliverFile } from '../utils/exportFile';
import { clampDocWidth, DOC_DEFAULT_WIDTH, type DocItem, type DocPatch } from '../utils/docItems';
import { pageAfter, readDocView, startView, wheelTurner, writeDocView, type DocView } from '../utils/docView';
import { PdfPages } from './PdfPages';
import 'pdfjs-dist/web/pdf_viewer.css';

// the editing modes of PDF.js (AnnotationEditorType) and the settings used here (AnnotationEditorParamsType)
const MODE = { none: 0, text: 3, highlight: 9, image: 13, draw: 15 } as const;
const PARAM = { create: 2, textColor: 12, drawColor: 21, highlightColor: 31 } as const;
const HIGHLIGHTS = 'yellow=#FFFF98,green=#53FFBC,blue=#80EBFF,pink=#FFCBE6,red=#FF4F5F';
/** Edits are written into the document this long after the last one (they survive a reload from then on). */
const KEEP_AFTER_MS = 1200;
/**
 * Strokes made after each other belong to one drawing (a signature). It is finished after this pause: from then on a
 * stroke that starts on it moves it, so the pause must be longer than anyone waits between two strokes.
 */
const DRAWING_DONE_MS = 15000;

// ScrollMode and SpreadMode of PDF.js
const SCROLL = { on: 0, paged: 3 } as const;
const SPREAD = { one: 0, two: 1 } as const;
/** What the user has set for a document while it is open: editing builds its viewer anew. */
const setViews = new Map<string, DocView>();
/** An overflow this small is the page's own margin, not something to scroll to. */
const MARGIN = 24;

interface ViewerApi {
  currentPageNumber: number;
  pagesCount: number;
  currentScale: number;
  currentScaleValue: string;
  scrollMode: number;
  spreadMode: number;
  annotationEditorMode: { mode: number };
  eventBus: { dispatch(name: string, data: unknown): void; on(name: string, cb: (e: never) => void): void; off(name: string, cb: (e: never) => void): void };
}

/** The parts of PDF.js' editor manager used here. */
interface EditorManager {
  commitOrRemove(): void;
  getLayer(pageIndex: number): { commitOrRemove(): boolean } | undefined;
}

interface ViewerProps {
  doc: DocItem;
  editing: boolean;
  onPatch: (id: string, patch: DocPatch) => void;
  /** Writes the edits made so far into the document and gives back the whole file. */
  flushRef: React.RefObject<(() => Promise<Uint8Array>) | null>;
  /** The viewer goes away while its last edits are still being written: the document is not up to date until then. */
  onLeaving: (doc: DocItem, written: Promise<Uint8Array>) => void;
}

/** One PDF in pdf.js' normal page view: paging, zoom, text search, selectable text; with `editing`, tools to add to it. */
const DocViewer: React.FC<ViewerProps> = ({ doc, editing, onPatch, flushRef, onLeaving }) => {
  const { t } = useTranslation();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewerRef = useRef<HTMLDivElement | null>(null);
  const api = useRef<ViewerApi | null>(null);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(0);
  const [query, setQuery] = useState('');
  const [view, setView] = useState<DocView>({ fit: 'width', two: false, paged: false });
  const [viewBar, setViewBar] = useState(false);
  const [always, setAlways] = useState(readDocView);
  /** Works out how the document is shown and shows it so; the zoom the user has set by hand stays unless `refit`. */
  const layout = useRef<(refit?: boolean) => void>(() => {});
  const viewNow = useRef(view);
  const [failed, setFailed] = useState(false);
  const [undrawn, setUndrawn] = useState<number[]>([]);
  const [tool, setTool] = useState<number>(MODE.none);
  const [color, setColor] = useState('#d92d20');
  const [editable, setEditable] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const onPatchRef = useRef(onPatch);
  onPatchRef.current = onPatch;
  const onLeavingRef = useRef(onLeaving);
  onLeavingRef.current = onLeaving;
  const turn = useRef<(step: 1 | -1) => void>(() => {});
  const drawing = useRef(false);
  drawing.current = tool === MODE.draw;

  // a layout effect: its cleanup runs while the pages are still in the window, so the last edits can be read from them
  useLayoutEffect(() => {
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
        const first = (await pdf.getPage(1)).getViewport({ scale: 4 / 3 });
        if (disposed) {
          await task.destroy();
          return;
        }
        const pane = containerRef.current;
        layout.current = (refit = false) => {
          if (!pane.clientHeight || !viewer.pagesCount) return; // out of sight
          const v = setViews.get(doc.id) ?? startView(first, { width: pane.offsetWidth, height: pane.offsetHeight }, pdf.numPages, readDocView());
          const byHand = !refit && !Number.isNaN(Number(viewer.currentScaleValue || NaN));
          viewer.spreadMode = v.two ? SPREAD.two : SPREAD.one;
          viewer.scrollMode = v.paged ? SCROLL.paged : SCROLL.on;
          if (!byHand) viewer.currentScaleValue = v.fit === 'width' ? 'page-width' : 'page-fit';
          viewNow.current = v;
          setView(v);
        };
        eventBus.on('pagesinit', () => {
          layout.current(true);
          setPages(viewer.pagesCount);
        });
        // Only the pane itself counts: its inside also changes when a scroll bar comes or goes, and a page that fits only
        // without the bar would be fitted back and forth for ever.
        let paneSize = '';
        const resized = new ResizeObserver(() => {
          const now = `${pane.offsetWidth}x${pane.offsetHeight}`;
          if (now === paneSize) return;
          paneSize = now;
          layout.current();
        });
        resized.observe(pane);
        const turner = wheelTurner();
        let scrolled = -Infinity;
        const wheel = (e: WheelEvent) => {
          if (!viewNow.current.paged || e.ctrlKey || e.metaKey || e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
          // a page larger than the window is scrolled first; the next turn of the wheel at its edge leads on
          const rest = pane.scrollHeight - pane.clientHeight;
          if (rest > MARGIN && (e.deltaY > 0 ? pane.scrollTop < rest - 1 : pane.scrollTop > 1)) {
            scrolled = e.timeStamp;
            return;
          }
          e.preventDefault();
          if (e.timeStamp - scrolled < 250) {
            scrolled = e.timeStamp;
            return;
          }
          const step = turner(e.deltaMode === 1 ? e.deltaY * 40 : e.deltaMode === 2 ? e.deltaY * 800 : e.deltaY, e.timeStamp);
          if (step) turn.current(step);
        };
        pane.addEventListener('wheel', wheel, { passive: false });
        eventBus.on('pagerendered', (e: { pageNumber: number; error?: unknown }) =>
          setUndrawn((was) => {
            if (was.includes(e.pageNumber) === !!e.error) return was;
            return e.error ? [...was, e.pageNumber].sort((a, b) => a - b) : was.filter((n) => n !== e.pageNumber);
          }),
        );
        eventBus.on('pagechanging', (e: { pageNumber: number }) => setPage(e.pageNumber));
        viewer.setDocument(pdf);
        linkService.setDocument(pdf);
        api.current = viewer as unknown as ViewerApi;

        // What is typed, drawn or filled in lives in the viewer; a moment after the last change it is written into the
        // document itself, always starting from the file as it was opened here.
        const opened = doc.buffer;
        let latest = opened;
        let keptHash = '';
        let formTouched = false;
        let writing = 0;
        const edits = () => takeEdits(pdf, formTouched);
        let timer = 0;
        let queue: Promise<unknown> = Promise.resolve();
        const keep = (leaving = false): Promise<Uint8Array> => {
          window.clearTimeout(timer);
          const last = leaving ? edits() : null;
          writing++;
          const run = queue.then(async () => {
            const now = last ?? edits();
            if (now.hash !== keptHash) {
              const bytes = now.hash === '' ? opened : await savePdfEdits(pdf, now);
              keptHash = now.hash;
              latest = bytes;
              onPatchRef.current(doc.id, { buffer: bytes, unsaved: true, edited: true, ...(leaving ? { rev: (doc.rev ?? 0) + 1 } : {}) });
              if (!disposed) setSaveFailed(false);
            }
            return latest;
          });
          queue = run.catch(() => undefined).finally(() => writing--);
          return run;
        };
        const area = containerRef.current;
        let manager: EditorManager | null = null;
        /** Ends what is being typed or drawn: PDF.js counts it among the edits only from then on. */
        const finish = () => {
          manager?.commitOrRemove();
          for (let i = 0; i < pdf.numPages; i++) manager?.getLayer(i)?.commitOrRemove();
        };
        let pressed = false;
        const later = () => {
          window.clearTimeout(timer);
          if (pressed) return; // in the middle of a stroke
          timer = window.setTimeout(() => {
            // a text still being typed is not final: it is kept once the typing is over
            const el = document.activeElement as HTMLElement | null;
            if (el?.isContentEditable && area.contains(el)) return later();
            if (drawing.current) finish();
            void keep().catch(() => !disposed && setSaveFailed(true));
          }, drawing.current ? DRAWING_DONE_MS : KEEP_AFTER_MS);
        };
        const press = () => {
          pressed = true;
          window.clearTimeout(timer);
        };
        const release = () => {
          if (!pressed) return;
          pressed = false;
          if (drawing.current) onPatchRef.current(doc.id, { unsaved: true }); // not in the document yet, but already worth asking about
          later();
        };
        const touch = (e: Event) => {
          const el = e.target as Element;
          // a click counts on links only: a form can be reset with one
          if (el.closest?.('.annotationLayer') && (e.type !== 'click' || el.closest('a'))) formTouched = true;
        };
        /** Work that a reload would lose. */
        const pending = () => writing > 0 || edits().hash !== keptHash;
        const unload = (e: BeforeUnloadEvent) => {
          finish();
          if (!pending()) return;
          e.preventDefault();
          void keep().catch(() => !disposed && setSaveFailed(true));
        };
        // While a tool is in the hand, PDF.js takes copy, paste and the delete keys of the whole page: the text fields
        // elsewhere in the app keep theirs.
        const elsewhere = (e: Event) => {
          const el = e.target as HTMLElement;
          if (area.contains(el) || !(el.isContentEditable || /^(INPUT|TEXTAREA)$/.test(el.tagName))) return;
          if (e instanceof KeyboardEvent && !/^(Backspace|Delete)$/.test(e.key) && !((e.ctrlKey || e.metaKey) && /^[azy]$/i.test(e.key))) return;
          e.stopPropagation();
        };
        // the tab goes to the background, perhaps for good: nothing waits any longer
        const background = () => {
          if (document.visibilityState !== 'hidden') return;
          finish();
          void keep().catch(() => !disposed && setSaveFailed(true));
        };
        const storage = pdf.annotationStorage as unknown as { onSetModified: (() => void) | null };
        storage.onSetModified = later;
        eventBus.on('editingstateschanged', later);
        for (const type of ['keyup', 'change'] as const) area.addEventListener(type, later);
        area.addEventListener('pointerdown', press, true);
        for (const type of ['pointerup', 'pointercancel'] as const) window.addEventListener(type, release);
        document.addEventListener('visibilitychange', background);
        window.addEventListener('beforeunload', unload);
        for (const type of ['input', 'change', 'click'] as const) area.addEventListener(type, touch, true);
        for (const type of ['copy', 'cut', 'paste', 'keydown'] as const) document.body.addEventListener(type, elsewhere);
        const flush = async () => {
          finish();
          if ((viewer.annotationEditorMode as unknown as number) > MODE.none) viewer.annotationEditorMode = { mode: MODE.none };
          setTool(MODE.none);
          await new Promise((r) => window.setTimeout(r, 0));
          return keep();
        };
        flushRef.current = flush;
        eventBus.on('annotationeditoruimanager', (e: { uiManager: EditorManager }) => {
          manager = e.uiManager;
          if (!disposed) setEditable(true);
        });
        cleanup = () => {
          api.current = null;
          layout.current = () => {};
          resized.disconnect();
          pane.removeEventListener('wheel', wheel);
          if (flushRef.current === flush) flushRef.current = null;
          for (const type of ['keyup', 'change'] as const) area.removeEventListener(type, later);
          area.removeEventListener('pointerdown', press, true);
          for (const type of ['pointerup', 'pointercancel'] as const) window.removeEventListener(type, release);
          document.removeEventListener('visibilitychange', background);
          window.removeEventListener('beforeunload', unload);
          for (const type of ['input', 'change', 'click'] as const) area.removeEventListener(type, touch, true);
          for (const type of ['copy', 'cut', 'paste', 'keydown'] as const) document.body.removeEventListener(type, elsewhere);
          finish();
          window.clearTimeout(timer);
          if (!pending()) return void task.destroy();
          const written = keep(true);
          onLeavingRef.current(doc, written);
          void written.catch(() => undefined).finally(() => void task.destroy());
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
    // the picture tool has nothing to click on the page: it asks for the file at once
    const ready = () => (next === MODE.image ? param(PARAM.create, {}) : paint(color, next));
    setTool(next);
    if (next === tool) return ready();
    // PDF.js may first draw pages again: the tool works from the moment it says so
    const switched = (e: { mode: number }) => {
      if (e.mode !== next) return;
      v.eventBus.off('annotationeditormodechanged', switched);
      ready();
    };
    v.eventBus.on('annotationeditormodechanged', switched);
    v.annotationEditorMode = { mode: next };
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
  turn.current = (step) => {
    const v = api.current;
    const next = v && pageAfter(v.currentPageNumber, v.pagesCount, step, viewNow.current.two);
    if (!v || !next) return;
    v.currentPageNumber = next;
    const pane = containerRef.current;
    // going back in a page larger than the window goes on from its bottom
    if (pane && viewNow.current.paged) pane.scrollTop = step < 0 && pane.scrollHeight - pane.clientHeight > MARGIN ? pane.scrollHeight : 0;
  };
  const show = (patch: Partial<DocView>) => {
    setViews.set(doc.id, { ...viewNow.current, ...patch });
    layout.current(true);
  };
  const openAlways = (v: DocView | null) => {
    writeDocView(v);
    setAlways(v);
    if (!v) {
      setViews.delete(doc.id);
      layout.current(true);
    }
  };
  const isAutomatic = !always && !setViews.has(doc.id);
  const isAlways = !!always && always.fit === view.fit && always.two === view.two && always.paged === view.paged;
  const zoom = (f: number) => {
    const v = api.current;
    if (v) v.currentScale = Math.max(0.2, Math.min(5, v.currentScale * f));
  };
  const btn = 'p-1.5 rounded text-slate-300 hover:text-white hover:bg-white/[0.08] disabled:opacity-30';
  const choice = (on: boolean) => `px-1.5 py-0.5 rounded text-[11px] ${on ? 'bg-sky-500/25 text-sky-200' : 'text-slate-300 hover:bg-white/[0.08]'}`;

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <div className="flex items-center gap-1 px-2 py-1.5 border-b border-white/10 text-xs text-slate-300 flex-wrap">
        <button className={btn} aria-label={t.docs.prevPage} title={t.docs.prevPage} disabled={!pageAfter(page, pages, -1, view.two)} onClick={() => turn.current(-1)}>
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
        <button className={btn} aria-label={t.docs.nextPage} title={t.docs.nextPage} disabled={pages > 0 && !pageAfter(page, pages, 1, view.two)} onClick={() => turn.current(1)}>
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
        <span className="w-px h-4 bg-white/10 mx-1" />
        <button className={btn} aria-label={t.docs.zoomOut} title={t.docs.zoomOut} onClick={() => zoom(1 / 1.2)}>
          <Minus className="w-3.5 h-3.5" />
        </button>
        <button className={btn} aria-label={t.docs.zoomIn} title={t.docs.zoomIn} onClick={() => zoom(1.2)}>
          <Plus className="w-3.5 h-3.5" />
        </button>
        <button className={choice(view.fit === 'width')} aria-pressed={view.fit === 'width'} onClick={() => show({ fit: 'width' })}>
          {t.docs.fitWidth}
        </button>
        <button className={choice(view.fit === 'page')} aria-pressed={view.fit === 'page'} title={t.docs.fitHeightHint} onClick={() => show({ fit: 'page' })}>
          {t.docs.fitHeight}
        </button>
        <button className={`${choice(viewBar)} flex items-center gap-1`} aria-expanded={viewBar} title={t.docs.viewHint} onClick={() => setViewBar((x) => !x)} data-testid="doc-view">
          <Columns2 className="w-3.5 h-3.5" /> {t.docs.view}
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
      {viewBar && (
        <div className="flex items-center gap-1 px-2 py-1.5 border-b border-white/10 text-xs text-slate-300 flex-wrap" data-testid="doc-view-bar">
          <button className={choice(!view.two)} aria-pressed={!view.two} onClick={() => show({ two: false })}>
            {t.docs.onePage}
          </button>
          <button className={choice(view.two)} aria-pressed={view.two} onClick={() => show({ two: true })}>
            {t.docs.twoPages}
          </button>
          <span className="w-px h-4 bg-white/10 mx-1" />
          <button className={choice(!view.paged)} aria-pressed={!view.paged} onClick={() => show({ paged: false })}>
            {t.docs.scrolling}
          </button>
          <button className={choice(view.paged)} aria-pressed={view.paged} title={t.docs.pagedHint} onClick={() => show({ paged: true })}>
            {t.docs.paged}
          </button>
          <span className="w-px h-4 bg-white/10 mx-1" />
          <button className={choice(isAlways)} aria-pressed={isAlways} title={t.docs.alwaysHint} onClick={() => openAlways(view)}>
            {t.docs.always}
          </button>
          <button className={choice(isAutomatic)} aria-pressed={isAutomatic} title={t.docs.automaticHint} onClick={() => openAlways(null)}>
            {t.docs.automatic}
          </button>
        </div>
      )}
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
      {undrawn.length > 0 && (
        <div role="alert" className="px-3 py-1.5 text-[11px] text-red-200 bg-red-500/15 border-b border-white/10">
          {t.docs.undrawn.replace('{pages}', undrawn.join(', '))}
        </div>
      )}
      {saveFailed && (
        <div role="alert" className="px-3 py-1.5 text-[11px] text-red-200 bg-red-500/15 border-b border-white/10">
          {t.docs.saveFailed}
        </div>
      )}
      <div className="relative flex-1 min-h-0 bg-[#1a1f29]">
        <div
          ref={containerRef}
          tabIndex={0}
          aria-label={doc.fileName}
          className="absolute inset-0 overflow-auto outline-none"
          data-testid="doc-viewer-container"
          onKeyDown={(e) => {
            const el = e.target as HTMLElement;
            if (!view.paged || e.ctrlKey || e.metaKey || e.altKey || el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
            if (e.key !== 'PageDown' && e.key !== 'PageUp') return;
            e.preventDefault();
            turn.current(e.key === 'PageDown' ? 1 : -1);
          }}
        >
          <div ref={viewerRef} className="pdfViewer" />
        </div>
        {failed && <div className="absolute inset-0 flex items-center justify-center text-sm text-red-300 p-4">{t.docs.failed}</div>}
      </div>
    </div>
  );
};

interface Props {
  /** Out of sight; pages being arranged are kept as they are. */
  hidden: boolean;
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
  onPatchDoc: (id: string, patch: DocPatch | ((d: DocItem) => DocPatch)) => void;
  /** Opens a file made here (pages taken out) as a further document. */
  onNewDoc: (fileName: string, buffer: Uint8Array) => void;
  /** The panel covers the 3D view (nothing but documents is open, or the user asked for it). */
  wide: boolean;
  /** Where the wide panel starts: the width of the open sidebar. */
  wideLeft: number;
  onToggleWide: () => void;
  /** The browser could not store the changed documents: they would be gone after a reload. */
  notKept: boolean;
  notice?: string | null;
  onDismissNotice?: () => void;
}

export const DocPanel: React.FC<Props> = ({
  hidden,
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
  notKept,
  notice,
  onDismissNotice,
}) => {
  const { t } = useTranslation();
  const active = docs.find((d) => d.id === activeId) ?? docs[0] ?? null;
  const [editing, setEditing] = useState(false);
  // documents whose pages are being arranged; true once something was changed there
  const [arranged, setArranged] = useState<Record<string, boolean>>({});
  const stopArranging = (id: string) => setArranged(({ [id]: _gone, ...rest }) => rest);
  const [error, setError] = useState<string | null>(null);
  // documents left a moment ago whose last edits are still being written
  const [saving, setSaving] = useState<Record<string, Promise<Uint8Array>>>({});
  const leaving = (d: DocItem, written: Promise<Uint8Array>) => {
    setSaving((prev) => ({ ...prev, [d.id]: written }));
    written
      .catch(() => setError(t.docs.leaveFailed.replace('{file}', d.fileName)))
      .finally(() => setSaving((prev) => (prev[d.id] === written ? Object.fromEntries(Object.entries(prev).filter(([id]) => id !== d.id)) : prev)));
  };
  const unfinished = Object.keys(saving).length > 0 || Object.values(arranged).some(Boolean);
  useEffect(() => {
    if (!unfinished) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [unfinished]);
  const flushRef = useRef<(() => Promise<Uint8Array>) | null>(null);
  const arranging = !!active && active.id in arranged;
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
    const name = active.edited || data !== active.buffer ? pdfNameWith(active.fileName, t.docs.suffixEdited) : active.fileName;
    const result = await deliverFile(new Blob([data as BlobPart], { type: 'application/pdf' }), name, active.fileName);
    if (result !== 'cancelled') onPatchDoc(active.id, (d) => (d.buffer === data ? { unsaved: false } : {})); // changed again meanwhile: not saved
  };
  const close = async (d: DocItem) => {
    let changed = !!d.unsaved || !!arranged[d.id] || d.id in saving;
    if (!changed && d.id === active?.id && !arranging) {
      // the last seconds of work may not be in the document yet
      const data = await current();
      changed = data !== d.buffer;
    }
    if (changed && !window.confirm(t.docs.closeUnsaved.replace('{file}', d.fileName))) return;
    stopArranging(d.id);
    onCloseDoc(d.id);
  };
  const headBtn = 'px-1.5 py-0.5 rounded text-[11px] whitespace-nowrap flex items-center gap-1';
  return (
    <aside
      className={`${wide ? 'absolute inset-y-0 right-0 z-30' : 'relative shrink-0 h-full'} ${hidden ? 'hidden' : 'flex'} flex-col bg-[#121822] border-l border-white/10`}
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
            <button className="p-0.5 rounded hover:bg-white/10" aria-label={t.docs.close} title={t.docs.close} onClick={() => void close(d)}>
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
      {active && !arranging && !(active.id in saving) && (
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
              if (await current()) setArranged((prev) => ({ ...prev, [active.id]: false }));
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
      {notKept && (
        <div role="alert" className="px-3 py-1.5 text-[11px] text-red-200 bg-red-500/15 border-b border-white/10">
          {t.docs.notKept}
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
      {docs
        .filter((d) => d.id in arranged)
        .map((d) => (
          <div key={`${d.id}:pages`} className={arranging && d.id === active?.id ? 'flex-1 min-h-0 flex flex-col' : 'hidden'}>
            <PdfPages
              source={{ name: d.fileName, data: d.buffer }}
              others={docs.filter((o) => o.id !== d.id).map((o) => o.fileName)}
              loadOthers={() =>
                Promise.all(
                  docs.filter((o) => o.id !== d.id).map(async (o) => ({ name: o.fileName, data: (await saving[o.id]?.catch(() => null)) ?? o.buffer })),
                )
              }
              onChanged={(changed) => setArranged((prev) => (d.id in prev && prev[d.id] !== changed ? { ...prev, [d.id]: changed } : prev))}
              onCancel={() => stopArranging(d.id)}
              onDone={(buffer) => {
                onPatchDoc(d.id, { buffer, unsaved: true, edited: true, rev: (d.rev ?? 0) + 1 });
                stopArranging(d.id);
              }}
              onExtract={onNewDoc}
            />
          </div>
        ))}
      {hidden || arranging ? null : active && active.id in saving ? (
        <div className="flex-1 flex items-center justify-center text-sm text-slate-400">{t.docs.working}</div>
      ) : active ? (
        <DocViewer key={`${active.id}:${active.rev ?? 0}`} doc={active} editing={editing} onPatch={onPatchDoc} flushRef={flushRef} onLeaving={leaving} />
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
