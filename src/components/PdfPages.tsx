import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, FilePlus2, Files, RotateCcw, RotateCw, Trash2 } from 'lucide-react';
import { useTranslation } from '../i18n/useTranslation';
import { loadPdfjs } from '../engine/pdfParser';
import { buildPdf, pdfNameWith, type PagePick, type PdfjsLike } from '../engine/pdfEdit';
import { fileAccept } from '../utils/platform';

export interface PdfSource {
  name: string;
  data: Uint8Array;
}

interface PageItem extends PagePick {
  key: string;
}

type PdfDoc = Awaited<ReturnType<Awaited<ReturnType<typeof loadPdfjs>>['getDocument']>['promise']>;

/** More pages than this are not taken in: every page gets its own tile. */
const MAX_PAGES = 5000;

const THUMB = 150; // CSS pixels of the longer side

/** The picture of one page, drawn when it scrolls into view. The turn is shown by turning the picture. */
const Thumb: React.FC<{ doc: PdfDoc; page: number; turn: number }> = ({ doc, page, turn }) => {
  const box = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let stop = false;
    let task: { cancel(): void; promise: Promise<unknown> } | null = null;
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        io.disconnect();
        void (async () => {
          try {
            const p = await doc.getPage(page);
            const canvas = canvasRef.current;
            if (stop || !canvas) return;
            const v = p.getViewport({ scale: 1 });
            const scale = THUMB / Math.max(v.width, v.height);
            const sharp = Math.min(2, window.devicePixelRatio || 1);
            const viewport = p.getViewport({ scale: scale * sharp });
            canvas.width = Math.max(1, Math.round(viewport.width));
            canvas.height = Math.max(1, Math.round(viewport.height));
            canvas.style.width = `${canvas.width / sharp}px`;
            canvas.style.height = `${canvas.height / sharp}px`;
            task = p.render({ canvas, viewport });
            await task.promise;
            canvas.dataset.drawn = 'true';
          } catch {
            // cancelled, or a page that cannot be drawn: its number still stands under the empty sheet
          }
        })();
      },
      { rootMargin: '300px' },
    );
    io.observe(el);
    return () => {
      stop = true;
      io.disconnect();
      task?.cancel();
    };
  }, [doc, page]);
  return (
    <div ref={box} className="flex items-center justify-center pointer-events-none" style={{ width: THUMB, height: THUMB }}>
      <canvas ref={canvasRef} className="bg-white shadow" style={{ transform: `rotate(${turn}deg)`, width: THUMB * 0.7, height: THUMB }} />
    </div>
  );
};

interface Props {
  /** The document whose pages are arranged. */
  source: PdfSource;
  /** The other open documents: they can be added with one click. */
  others: string[];
  loadOthers: () => Promise<PdfSource[]>;
  onDone: (data: Uint8Array) => void;
  onExtract: (name: string, data: Uint8Array) => void;
  onCancel: () => void;
  /** Whether the pages differ from the document's. */
  onChanged: (changed: boolean) => void;
}

/** Pages of a PDF as pictures: add other files (merge), reorder, turn, delete, take some out into a new file. */
export const PdfPages: React.FC<Props> = ({ source, others, loadOthers, onDone, onExtract, onCancel, onChanged }) => {
  const { t } = useTranslation();
  const [items, setItems] = useState<PageItem[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [othersAdded, setOthersAdded] = useState(false);
  const [dragKey, setDragKey] = useState<string | null>(null);
  const sources = useRef<{ name: string; data: Uint8Array; doc: PdfDoc; layers: boolean; files: boolean }[]>([]);
  const closers = useRef<(() => void)[]>([]);
  const alive = useRef(true);
  const fileInput = useRef<HTMLInputElement | null>(null);
  const changed = items.some((it, i) => it.source !== 0 || it.page !== i + 1 || it.turn !== 0) || items.length !== (sources.current[0]?.doc.numPages ?? 0);

  const wasChanged = useRef(false);
  useEffect(() => {
    if (busy || wasChanged.current === changed) return;
    wasChanged.current = changed;
    onChanged(changed);
  });

  const add = async (files: PdfSource[]) => {
    setBusy(true);
    setError(null);
    const failed: string[] = [];
    const tooLong: string[] = [];
    try {
      const pdfjs = await loadPdfjs();
      for (const f of files) {
        const task = pdfjs.getDocument({ data: f.data.slice(), verbosity: 0 });
        try {
          const doc = await task.promise;
          if (!alive.current) {
            void task.destroy();
            return;
          }
          if (sources.current.reduce((n, s) => n + s.doc.numPages, 0) + doc.numPages > MAX_PAGES) {
            void task.destroy();
            tooLong.push(f.name);
            continue;
          }
          // what a file put together from pages does not keep, or keeps without showing it
          const [config, files] = await Promise.all([doc.getOptionalContentConfig(), doc.getAttachments()]);
          if (!alive.current) {
            void task.destroy();
            return;
          }
          closers.current.push(() => void task.destroy());
          const attached = files instanceof Map ? files.size : Object.keys(files ?? {}).length;
          const n = sources.current.push({ name: f.name, data: f.data, doc, layers: [...config].some(([, g]) => !(g as { visible: boolean }).visible), files: attached > 0 }) - 1;
          setItems((prev) => [
            ...prev,
            ...Array.from({ length: doc.numPages }, (_, i) => ({ key: `${n}-${i + 1}`, source: n, page: i + 1, turn: 0 })),
          ]);
        } catch {
          void task.destroy();
          failed.push(f.name);
        }
      }
    } catch {
      failed.push(...files.map((f) => f.name));
    }
    if (!alive.current) return;
    const problems = [
      ...(failed.length ? [t.docs.addFailed.replace('{files}', failed.join(', '))] : []),
      ...(tooLong.length ? [t.docs.tooManyPages.replace('{n}', String(MAX_PAGES)).replace('{files}', tooLong.join(', '))] : []),
    ];
    if (problems.length) setError(problems.join(' '));
    setBusy(false);
  };
  const started = useRef(false);
  useEffect(() => {
    alive.current = true;
    if (!started.current) {
      started.current = true;
      void add([source]);
    }
    return () => {
      alive.current = false;
      closers.current.forEach((c) => c());
      closers.current = [];
    };
  }, []);

  const toggle = (key: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  const turn = (by: number) => setItems((prev) => prev.map((it) => (selected.has(it.key) ? { ...it, turn: (it.turn + by + 360) % 360 } : it)));
  const remove = () => {
    setItems((prev) => prev.filter((it) => !selected.has(it.key)));
    setSelected(new Set());
  };
  /** Moves the selected pages one place; a block that has reached the end stays together. */
  const move = (dir: -1 | 1) =>
    setItems((prev) => {
      const next = [...prev];
      const order = next.map((_, i) => i);
      if (dir === 1) order.reverse();
      for (const i of order) {
        const j = i + dir;
        if (j < 0 || j >= next.length || !selected.has(next[i].key) || selected.has(next[j].key)) continue;
        [next[i], next[j]] = [next[j], next[i]];
      }
      return next;
    });
  const dropOn = (key: string) => {
    if (!dragKey || dragKey === key) return;
    setItems((prev) => {
      const from = prev.findIndex((it) => it.key === dragKey);
      const to = prev.findIndex((it) => it.key === key);
      if (from < 0 || to < 0) return prev;
      const next = [...prev];
      next.splice(to, 0, ...next.splice(from, 1));
      return next;
    });
  };

  // without the document itself there is nothing to arrange: another file must not take its place
  const unreadable = !busy && sources.current.length === 0;
  const build = async (picks: PageItem[], use: (data: Uint8Array) => void) => {
    const used = sources.current.filter((_, i) => picks.some((p) => p.source === i));
    const names = (list: typeof used) => list.map((s) => s.name).join(', ');
    const layers = used.filter((s) => s.layers);
    const files = used.filter((s) => s.files);
    const partly = sources.current.filter((s, i) => {
      const taken = new Set(picks.filter((p) => p.source === i).map((p) => p.page));
      return taken.size > 0 && taken.size < s.doc.numPages;
    });
    const warnings = [
      ...(partly.length ? [t.docs.partsStay.replace('{files}', names(partly))] : []),
      ...(layers.length ? [t.docs.layersLost.replace('{files}', names(layers))] : []),
      ...(files.length ? [t.docs.filesInside.replace('{files}', names(files))] : []),
    ];
    if (warnings.length && !window.confirm([...warnings, t.docs.goOn].join('\n\n'))) return;
    setBusy(true);
    setError(null);
    try {
      const data = await buildPdf((await loadPdfjs()) as unknown as PdfjsLike, sources.current.map((s) => s.data), picks);
      if (!alive.current) return;
      setBusy(false);
      use(data);
    } catch {
      if (!alive.current) return;
      setBusy(false);
      setError(t.docs.buildFailed);
    }
  };

  const none = selected.size === 0;
  const btn = 'p-1.5 rounded text-slate-300 hover:text-white hover:bg-white/[0.08] disabled:opacity-30 disabled:pointer-events-none';
  const textBtn = `${btn} flex items-center gap-1 text-[11px] whitespace-nowrap`;
  const icon = 'w-3.5 h-3.5';
  return (
    <div className="flex-1 min-h-0 flex flex-col" data-testid="pdf-pages">
      <input
        ref={fileInput}
        type="file"
        accept={fileAccept('.pdf,application/pdf')}
        multiple
        className="hidden"
        data-testid="pdf-pages-input"
        onChange={async (e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = '';
          if (files.length) await add(await Promise.all(files.map(async (f) => ({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) }))));
        }}
      />
      <div className="flex items-center gap-1 px-2 py-1.5 border-b border-white/10 text-xs text-slate-300 flex-wrap">
        <button className={textBtn} disabled={busy || unreadable} onClick={() => fileInput.current?.click()} title={t.docs.addPdfHint} data-testid="pdf-pages-add">
          <FilePlus2 className={icon} /> {t.docs.addPdf}
        </button>
        {others.length > 0 && (
          <button
            className={textBtn}
            disabled={busy || unreadable || othersAdded}
            onClick={() => {
              setOthersAdded(true);
              void loadOthers().then(add);
            }}
            title={others.join(', ')}
            data-testid="pdf-pages-add-open"
          >
            <Files className={icon} /> {t.docs.addOpen.replace('{n}', String(others.length))}
          </button>
        )}
        <span className="w-px h-4 bg-white/10 mx-1" />
        <button className={btn} disabled={none || busy} aria-label={t.docs.turnLeft} title={t.docs.turnLeft} onClick={() => turn(-90)}>
          <RotateCcw className={icon} />
        </button>
        <button className={btn} disabled={none || busy} aria-label={t.docs.turnRight} title={t.docs.turnRight} onClick={() => turn(90)}>
          <RotateCw className={icon} />
        </button>
        <button className={btn} disabled={none || busy} aria-label={t.docs.moveEarlier} title={t.docs.moveEarlier} onClick={() => move(-1)}>
          <ArrowLeft className={icon} />
        </button>
        <button className={btn} disabled={none || busy} aria-label={t.docs.moveLater} title={t.docs.moveLater} onClick={() => move(1)}>
          <ArrowRight className={icon} />
        </button>
        <button className={btn} disabled={none || busy} aria-label={t.docs.deletePages} title={t.docs.deletePages} onClick={remove}>
          <Trash2 className={icon} />
        </button>
        <button
          className={textBtn}
          disabled={none || busy}
          title={t.docs.extractHint}
          onClick={() => void build(items.filter((it) => selected.has(it.key)), (data) => onExtract(pdfNameWith(source.name, t.docs.suffixPages), data))}
        >
          {t.docs.extract}
        </button>
        <button className={textBtn} disabled={busy || items.length === 0} onClick={() => setSelected(selected.size === items.length ? new Set() : new Set(items.map((it) => it.key)))}>
          {selected.size === items.length && items.length > 0 ? t.docs.selectNone : t.docs.selectAll}
        </button>
        <span className="flex-1" />
        <button className={textBtn} onClick={onCancel}>
          {t.docs.cancel}
        </button>
        <button
          className="px-2.5 py-1 rounded bg-sky-500 hover:bg-sky-400 text-slate-950 text-[11px] font-semibold flex items-center gap-1 disabled:opacity-40"
          disabled={busy || items.length === 0}
          onClick={() => (changed ? void build(items, onDone) : onCancel())}
          data-testid="pdf-pages-done"
        >
          <Check className={icon} /> {t.docs.done}
        </button>
      </div>
      {error && (
        <div role="alert" className="px-3 py-1.5 text-[11px] text-red-200 bg-red-500/15 border-b border-white/10">
          {error}
        </div>
      )}
      <div className="px-3 pt-2 text-[11px] text-slate-400" aria-live="polite">
        {busy ? t.docs.working : t.docs.pagesHint.replace('{n}', String(items.length)).replace('{s}', String(selected.size))}
      </div>
      <div className="flex-1 min-h-0 overflow-auto p-3 flex flex-wrap content-start gap-3">
        {items.map((it, i) => {
          const s = sources.current[it.source];
          const on = selected.has(it.key);
          return (
            <button
              key={it.key}
              type="button"
              draggable={!busy}
              aria-pressed={on}
              aria-label={`${t.docs.page} ${i + 1}`}
              data-testid="pdf-page"
              onClick={() => toggle(it.key)}
              onDragStart={(e) => {
                // a page is moved inside this list only: it must not look like a file dropped on the app
                e.stopPropagation();
                e.dataTransfer.effectAllowed = 'move';
                setDragKey(it.key);
              }}
              onDragEnter={(e) => {
                if (!dragKey) return;
                e.stopPropagation();
                dropOn(it.key);
              }}
              onDragOver={(e) => {
                if (!dragKey) return;
                e.preventDefault();
                e.stopPropagation();
              }}
              onDrop={(e) => {
                if (!dragKey) return;
                e.preventDefault();
                e.stopPropagation();
                setDragKey(null);
              }}
              onDragEnd={() => setDragKey(null)}
              className={`p-1.5 rounded-lg border text-[11px] ${on ? 'border-sky-400 bg-sky-500/20 text-white' : 'border-white/10 bg-white/[0.03] text-slate-300 hover:border-white/30'} ${dragKey === it.key ? 'opacity-50' : ''}`}
            >
              <Thumb doc={s.doc} page={it.page} turn={it.turn} />
              <span className="block pt-1 font-mono">{i + 1}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
