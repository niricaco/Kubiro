import { Search, X } from 'lucide-react';
import type { Box3 } from 'three';
import type { IfcElementRecord } from '../types/bim';
import type { SearchResult } from '../utils/elementSearch';
import { useTranslation } from '../i18n/useTranslation';

interface SearchPanelProps {
  query: string;
  onQueryChange: (q: string) => void;
  isolate: boolean;
  onIsolateChange: (v: boolean) => void;
  results: SearchResult[];
  total: number;
  selectedId: string | null;
  onSelect: (el: IfcElementRecord) => void;
  onFocusBox: (box: Box3) => void;
}

/** Find elements by name, category, level, GlobalId or any property; highlight or isolate the hits (all formats). */
export function SearchPanel({ query, onQueryChange, isolate, onIsolateChange, results, total, selectedId, onSelect, onFocusBox }: SearchPanelProps) {
  const { t } = useTranslation();
  const hasQuery = query.trim().length > 0;
  return (
    <div className="space-y-3" data-testid="search-panel">
      <div className="relative">
        <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500" />
        <input autoComplete="off" data-1p-ignore data-lpignore="true" data-form-type="other"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          placeholder={t.search.placeholder}
          aria-label={t.search.placeholder}
          data-testid="search-input"
          className="w-full bg-white/[0.04] border border-white/10 rounded-lg pl-8 pr-8 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500/60"
        />
        {hasQuery && (
          <button
            onClick={() => onQueryChange('')}
            aria-label={t.search.clear}
            className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-200"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
      <p className="text-[11px] text-slate-500 leading-snug">{t.search.help}</p>
      <label className="flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer">
        <input autoComplete="off" data-1p-ignore data-lpignore="true" data-form-type="other" type="checkbox" checked={isolate} onChange={(e) => onIsolateChange(e.target.checked)} data-testid="search-isolate" className="accent-sky-500" />
        <span>{t.search.isolate}</span>
      </label>
      {hasQuery && (
        <div className="text-[11px] text-slate-400" data-testid="search-count">
          {total === 0 ? t.search.none : t.search.count.replace('{n}', total.toLocaleString())}
          {total > results.length ? ` (${t.search.showing.replace('{n}', String(results.length))})` : ''}
        </div>
      )}
      <div className="divide-y divide-white/[0.05]">
        {results.map(({ element, model }) => (
          <button
            key={element.id}
            data-testid="search-result"
            onClick={() => {
              onSelect(element);
              if (!element.worldBox.isEmpty()) onFocusBox(element.worldBox);
            }}
            className={`w-full text-left py-1.5 px-1.5 hover:bg-white/[0.05] ${selectedId === element.id ? 'bg-sky-500/10' : ''}`}
          >
            <div className="text-xs text-slate-100 truncate">{element.name || element.ifcType}</div>
            <div className="text-[10px] text-slate-500 truncate">
              {element.ifcType} · {element.storeyName} · {model.fileName}
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}
