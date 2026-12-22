import React, { useRef, useState } from 'react';
import { Camera, Download, Trash2, Upload } from 'lucide-react';
import { fileAccept } from '../utils/platform';
import { useTranslation } from '../i18n/useTranslation';
import { BCF_PRIORITIES, BCF_STATUSES, type BcfTopic, type BcfVersion, type BcfViewpointData } from '../engine/bcf';

export interface IssueForm {
  title: string;
  description: string;
  status: string;
  priority: string;
}

interface Props {
  issues: BcfTopic[];
  author: string;
  onAuthorChange: (a: string) => void;
  onCreate: (form: IssueForm) => void;
  onJump: (vp: BcfViewpointData) => void;
  onUpdate: (guid: string, patch: Partial<Pick<BcfTopic, 'title' | 'description' | 'status' | 'priority'>>) => void;
  onAddComment: (guid: string, text: string) => void;
  onRecapture: (guid: string) => void;
  onDelete: (guid: string) => void;
  onExport: (version: BcfVersion) => void;
  onImport: (file: File) => void;
}

const statusColor = (s: string) =>
  s === 'Closed' ? 'text-slate-400' : s === 'Resolved' ? 'text-emerald-300' : s === 'In Progress' ? 'text-amber-300' : 'text-sky-300';

/** BCF issues: create with the current view, jump back to it, comment, export/import .bcfzip. Works for every format. */
export const IssuesPanel: React.FC<Props> = ({
  issues,
  author,
  onAuthorChange,
  onCreate,
  onJump,
  onUpdate,
  onAddComment,
  onRecapture,
  onDelete,
  onExport,
  onImport,
}) => {
  const { t } = useTranslation();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState<IssueForm>({ title: '', description: '', status: 'Open', priority: 'Normal' });
  const [openId, setOpenId] = useState<string | null>(null);
  const [comment, setComment] = useState('');
  // a half-written comment belongs to the issue it was written on: opening another issue starts with an empty box
  const [version, setVersion] = useState<BcfVersion>('2.1');
  const field = 'w-full px-2 py-1.5 rounded bg-[#0E1116] border border-white/10 text-xs text-slate-100';
  const btn = 'px-2.5 py-1.5 rounded-md text-xs font-medium';
  const statusLabel = (s: string) => (t.issues.status as Record<string, string>)[s] ?? s;
  const prioLabel = (s: string) => (t.issues.priority as Record<string, string>)[s] ?? s;

  return (
    <div className="p-3 space-y-3" data-testid="issues-panel">
      <div className="flex items-center gap-2">
        <label className="text-[11px] text-slate-400 shrink-0" htmlFor="bcf-author">
          {t.issues.author}
        </label>
        <input autoComplete="off" data-1p-ignore data-lpignore="true" data-form-type="other" id="bcf-author" className={field} value={author} onChange={(e) => onAuthorChange(e.target.value)} />
      </div>

      {creating ? (
        <form
          className="rounded-md border border-white/10 bg-white/[0.03] p-2.5 space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!form.title.trim()) return;
            onCreate({ ...form, title: form.title.trim() });
            setForm({ title: '', description: '', status: 'Open', priority: 'Normal' });
            setCreating(false);
          }}
        >
          <input autoComplete="off" data-1p-ignore data-lpignore="true" data-form-type="other"
            autoFocus
            className={field}
            placeholder={t.issues.titlePlaceholder}
            aria-label={t.issues.titlePlaceholder}
            value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
          />
          <textarea autoComplete="off" data-1p-ignore data-lpignore="true" data-form-type="other"
            className={`${field} min-h-[56px]`}
            placeholder={t.issues.descriptionPlaceholder}
            aria-label={t.issues.descriptionPlaceholder}
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
          />
          <div className="flex gap-2">
            <select autoComplete="off" data-1p-ignore data-lpignore="true" data-form-type="other" className={field} aria-label={t.issues.statusLabel} value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
              {BCF_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {statusLabel(s)}
                </option>
              ))}
            </select>
            <select autoComplete="off" data-1p-ignore data-lpignore="true" data-form-type="other" className={field} aria-label={t.issues.priorityLabel} value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}>
              {BCF_PRIORITIES.map((s) => (
                <option key={s} value={s}>
                  {prioLabel(s)}
                </option>
              ))}
            </select>
          </div>
          <div className="text-[10px] text-slate-400">{t.issues.captureHint}</div>
          <div className="flex gap-2">
            <button type="submit" className={`${btn} bg-sky-500 hover:bg-sky-400 text-slate-950`} data-testid="issue-create-submit">
              {t.issues.create}
            </button>
            <button type="button" className={`${btn} bg-white/[0.06] hover:bg-white/[0.12] text-slate-200`} onClick={() => setCreating(false)}>
              {t.issues.cancel}
            </button>
          </div>
        </form>
      ) : (
        <button className={`${btn} w-full bg-sky-500 hover:bg-sky-400 text-slate-950`} onClick={() => setCreating(true)} data-testid="issue-new">
          {t.issues.newIssue}
        </button>
      )}

      <div className="flex items-center gap-2 text-[11px] flex-wrap">
        <button
          className="flex items-center gap-1 text-sky-400 hover:text-sky-300 font-medium disabled:opacity-40"
          disabled={issues.length === 0}
          onClick={() => onExport(version)}
          data-testid="bcf-export"
        >
          <Download className="w-3.5 h-3.5" />
          {t.issues.exportBcf}
        </button>
        <select autoComplete="off" data-1p-ignore data-lpignore="true" data-form-type="other" className="px-1 py-0.5 rounded bg-[#0E1116] border border-white/10 text-slate-300" aria-label={t.issues.bcfVersion} value={version} onChange={(e) => setVersion(e.target.value as BcfVersion)}>
          <option value="2.1">BCF 2.1</option>
          <option value="3.0">BCF 3.0</option>
        </select>
        <button className="flex items-center gap-1 text-sky-400 hover:text-sky-300 font-medium" onClick={() => fileRef.current?.click()} data-testid="bcf-import">
          <Upload className="w-3.5 h-3.5" />
          {t.issues.importBcf}
        </button>
        <input autoComplete="off" data-1p-ignore data-lpignore="true" data-form-type="other"
          ref={fileRef}
          type="file"
          accept={fileAccept(".bcf,.bcfzip,.zip")}
          className="hidden"
          data-testid="bcf-file-input"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) onImport(f);
          }}
        />
      </div>

      {issues.length === 0 ? (
        <div className="text-xs text-slate-400 leading-snug">{t.issues.empty}</div>
      ) : (
        <ul className="space-y-2">
          {issues.map((it) => {
            const open = openId === it.guid;
            const vp = it.viewpoints[0];
            return (
              <li key={it.guid} className="rounded-md border border-white/10 bg-white/[0.03]" data-testid="issue-item">
                <div className="flex gap-2 p-2">
                  {vp?.snapshot ? (
                    <img src={vp.snapshot} alt="" className="w-16 h-12 object-cover rounded border border-white/10 shrink-0" />
                  ) : (
                    <div className="w-16 h-12 rounded border border-white/10 flex items-center justify-center text-slate-500 shrink-0">
                      <Camera className="w-4 h-4" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <button
                      className="block w-full text-left text-xs font-semibold text-slate-100 truncate hover:text-sky-300"
                      title={t.issues.jump}
                      disabled={!vp}
                      onClick={() => {
                        if (vp) onJump(vp);
                        if (!open) setComment(''); // an unsent comment stays with the issue it was written on
                        setOpenId(open ? null : it.guid);
                      }}
                    >
                      {it.title}
                    </button>
                    <div className="text-[10px] text-slate-400">
                      <span className={statusColor(it.status)}>{statusLabel(it.status)}</span> · {prioLabel(it.priority)}
                      {it.author ? ` · ${it.author}` : ''}
                    </div>
                  </div>
                </div>
                {open && (
                  <div className="px-2 pb-2 space-y-2 border-t border-white/10 pt-2">
                    <input autoComplete="off" data-1p-ignore data-lpignore="true" data-form-type="other" className={field} aria-label={t.issues.titlePlaceholder} value={it.title} onChange={(e) => onUpdate(it.guid, { title: e.target.value })} />
                    <textarea autoComplete="off" data-1p-ignore data-lpignore="true" data-form-type="other" className={`${field} min-h-[48px]`} aria-label={t.issues.descriptionPlaceholder} value={it.description} onChange={(e) => onUpdate(it.guid, { description: e.target.value })} />
                    <div className="flex gap-2">
                      <select autoComplete="off" data-1p-ignore data-lpignore="true" data-form-type="other" className={field} aria-label={t.issues.statusLabel} value={it.status} onChange={(e) => onUpdate(it.guid, { status: e.target.value })}>
                        {[...new Set([...BCF_STATUSES, it.status])].map((s) => (
                          <option key={s} value={s}>
                            {statusLabel(s)}
                          </option>
                        ))}
                      </select>
                      <select autoComplete="off" data-1p-ignore data-lpignore="true" data-form-type="other" className={field} aria-label={t.issues.priorityLabel} value={it.priority} onChange={(e) => onUpdate(it.guid, { priority: e.target.value })}>
                        {[...new Set([...BCF_PRIORITIES, it.priority])].map((s) => (
                          <option key={s} value={s}>
                            {prioLabel(s)}
                          </option>
                        ))}
                      </select>
                    </div>
                    {it.comments.length > 0 && (
                      <ul className="space-y-1">
                        {it.comments.map((c) => (
                          <li key={c.guid} className="text-[11px] text-slate-300 rounded bg-black/20 px-2 py-1">
                            <span className="text-slate-400">
                              {c.author || '?'} · {c.date ? new Date(c.date).toLocaleString() : ''}
                            </span>
                            <div className="whitespace-pre-wrap">{c.text}</div>
                          </li>
                        ))}
                      </ul>
                    )}
                    <form
                      className="flex gap-1.5"
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (!comment.trim()) return;
                        onAddComment(it.guid, comment.trim());
                        setComment('');
                      }}
                    >
                      <input autoComplete="off" data-1p-ignore data-lpignore="true" data-form-type="other" className={field} placeholder={t.issues.commentPlaceholder} aria-label={t.issues.commentPlaceholder} value={comment} onChange={(e) => setComment(e.target.value)} />
                      <button type="submit" className={`${btn} bg-sky-500 hover:bg-sky-400 text-slate-950`}>
                        {t.issues.addComment}
                      </button>
                    </form>
                    <div className="flex items-center justify-between text-[11px]">
                      <button className="text-sky-400 hover:text-sky-300" onClick={() => onRecapture(it.guid)}>
                        {t.issues.recapture}
                      </button>
                      <button className="flex items-center gap-1 text-red-400 hover:text-red-300" onClick={() => onDelete(it.guid)}>
                        <Trash2 className="w-3.5 h-3.5" />
                        {t.issues.delete}
                      </button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};
