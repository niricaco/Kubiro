import React from 'react';
import { Download, Plus, Trash2, Upload, X } from 'lucide-react';
import {
  ClashGroupConfig,
  GroupMember,
  UNGROUPED,
  groupsPerModel,
  isPairEnabled,
  newGroupId,
  parseGroupConfig,
  serializeGroupConfig,
  setPairEnabled,
} from '../utils/clashGroups';
import { useTranslation } from '../i18n/useTranslation';

interface Props {
  config: ClashGroupConfig;
  onChange: (cfg: ClashGroupConfig) => void;
  /** File names of the loaded models. */
  modelFiles: string[];
  /** IFC types / layers present in the loaded models. */
  types: { ifcType: string; label: string }[];
  onError: (message: string) => void;
}

const memberKey = (m: GroupMember) => (m.kind === 'model' ? `model:${m.fileName}` : `type:${m.ifcType}`);

export const ClashGroupsEditor: React.FC<Props> = ({ config, onChange, modelFiles, types, onError }) => {
  const { t } = useTranslation();
  const g = t.clashGroups;
  const typeLabel = (ifcType: string) => types.find((x) => x.ifcType === ifcType)?.label ?? ifcType;

  const updateGroup = (id: string, fn: (m: GroupMember[], name: string) => { members?: GroupMember[]; name?: string }) =>
    onChange({
      ...config,
      groups: config.groups.map((gr) => (gr.id === id ? { ...gr, ...fn(gr.members, gr.name) } : gr)),
    });

  const removeGroup = (id: string) =>
    onChange({
      groups: config.groups.filter((gr) => gr.id !== id),
      disabledPairs: config.disabledPairs.filter((k) => !k.split('|').includes(id)),
    });

  const exportRules = () => {
    const blob = new Blob([serializeGroupConfig(config)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'kubiro-clash-rules.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const importRules = async (file: File) => {
    try {
      onChange(parseGroupConfig(await file.text()));
    } catch {
      onError(g.importFailed);
    }
  };

  const columns = [...config.groups.map((gr) => ({ id: gr.id, name: gr.name })), { id: UNGROUPED, name: g.ungrouped }];

  return (
    <div className="space-y-3" data-testid="clash-groups-editor">
      <p className="text-[11px] text-slate-400 leading-relaxed">{g.intro}</p>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
        <button
          onClick={() => onChange(groupsPerModel(modelFiles))}
          disabled={modelFiles.length === 0}
          className="text-sky-400 hover:text-sky-300 font-medium disabled:opacity-40"
          title={g.quickModelsHint}
        >
          {g.quickModels}
        </button>
        <button onClick={exportRules} className="text-sky-400 hover:text-sky-300 font-medium flex items-center gap-1">
          <Download className="w-3 h-3" />
          {g.exportRules}
        </button>
        <label className="text-sky-400 hover:text-sky-300 font-medium cursor-pointer flex items-center gap-1">
          <Upload className="w-3 h-3" />
          {g.importRules}
          <input autoComplete="off" data-1p-ignore data-lpignore="true" data-form-type="other"
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void importRules(f);
              e.target.value = '';
            }}
          />
        </label>
      </div>

      {config.groups.map((gr) => {
        const usedKeys = new Set(gr.members.map(memberKey));
        return (
          <div key={gr.id} className="rounded-lg border border-white/10 bg-white/[0.03] p-2.5 space-y-2" data-testid="clash-group">
            <div className="flex items-center gap-2">
              <input autoComplete="off" data-1p-ignore data-lpignore="true" data-form-type="other"
                value={gr.name}
                maxLength={80}
                onChange={(e) => updateGroup(gr.id, () => ({ name: e.target.value }))}
                aria-label={g.groupName}
                className="min-w-0 flex-1 px-2 py-1 rounded-md bg-[#0E1116] border border-white/10 text-xs font-semibold text-slate-100"
              />
              <button
                onClick={() => removeGroup(gr.id)}
                title={g.deleteGroup}
                aria-label={g.deleteGroup}
                className="p-1 rounded text-slate-400 hover:text-red-300 hover:bg-white/[0.06]"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="flex flex-wrap gap-1">
              {gr.members.length === 0 && <span className="text-[11px] text-slate-500">{g.noMembers}</span>}
              {gr.members.map((m) => (
                <span
                  key={memberKey(m)}
                  className="inline-flex items-center gap-1 pl-2 pr-1 py-0.5 rounded-full bg-sky-500/15 text-sky-200 text-[11px] max-w-full"
                >
                  <span className="truncate">{m.kind === 'model' ? m.fileName : typeLabel(m.ifcType)}</span>
                  <button
                    onClick={() => updateGroup(gr.id, (ms) => ({ members: ms.filter((x) => memberKey(x) !== memberKey(m)) }))}
                    aria-label={g.removeMember}
                    className="rounded-full hover:bg-white/10 p-0.5"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
            <select autoComplete="off" data-1p-ignore data-lpignore="true" data-form-type="other"
              value=""
              aria-label={g.addMember}
              onChange={(e) => {
                const v = e.target.value;
                if (!v) return;
                const member: GroupMember = v.startsWith('model:')
                  ? { kind: 'model', fileName: v.slice(6) }
                  : { kind: 'type', ifcType: v.slice(5) };
                updateGroup(gr.id, (ms) => ({ members: [...ms, member] }));
              }}
              className="w-full bg-[#0E1116] border border-white/10 rounded-md px-2 py-1 text-[11px] text-slate-300"
            >
              <option value="">{g.addMember}</option>
              {modelFiles
                .filter((f) => !usedKeys.has(`model:${f}`))
                .map((f) => (
                  <option key={`m-${f}`} value={`model:${f}`}>
                    {g.modelPrefix}: {f}
                  </option>
                ))}
              {types
                .filter((x) => !usedKeys.has(`type:${x.ifcType}`))
                .map((x) => (
                  <option key={`t-${x.ifcType}`} value={`type:${x.ifcType}`}>
                    {g.layerPrefix}: {x.label}
                  </option>
                ))}
            </select>
          </div>
        );
      })}

      <button
        onClick={() =>
          onChange({
            ...config,
            groups: [...config.groups, { id: newGroupId(), name: `${g.newGroupName} ${config.groups.length + 1}`, members: [] }],
          })
        }
        className="w-full px-2.5 py-1.5 rounded-md bg-white/[0.06] hover:bg-white/[0.1] text-xs text-slate-200 flex items-center justify-center gap-1"
      >
        <Plus className="w-3.5 h-3.5" />
        {g.addGroup}
      </button>

      <div className="space-y-1.5">
        <div className="text-[11px] font-medium text-slate-300">{g.matrixTitle}</div>
        <p className="text-[11px] text-slate-500">{g.matrixHint}</p>
        <div className="overflow-x-auto">
          <table className="w-full text-[11px] border-collapse" data-testid="clash-matrix">
            <thead>
              <tr>
                <th />
                {/* columns are numbered like the rows, so the matrix fits a narrow panel; the name is in the row and the tooltip */}
                {columns.map((c, ci) => (
                  <th key={c.id} className="w-7 min-w-7 px-1 pb-1 align-bottom text-center font-medium tabular-nums text-slate-400" title={c.name}>
                    {ci + 1}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {columns.map((row, ri) => (
                <tr key={row.id}>
                  <th className="w-full max-w-0 pr-2 py-0.5 text-left font-medium text-slate-400 whitespace-nowrap truncate" title={row.name}>
                    <span className="inline-block w-4 text-slate-500 tabular-nums">{ri + 1}</span>
                    {row.name}
                  </th>
                  {columns.map((col, ci) => {
                    // upper triangle only; inside a real group nothing is tested
                    if (ci < ri) return <td key={col.id} />;
                    if (ci === ri && row.id !== UNGROUPED) {
                      return (
                        <td key={col.id} className="text-center text-slate-600" title={g.sameGroup}>
                          –
                        </td>
                      );
                    }
                    return (
                      <td key={col.id} className="text-center">
                        <input autoComplete="off" data-1p-ignore data-lpignore="true" data-form-type="other"
                          type="checkbox"
                          className="accent-sky-500"
                          aria-label={`${row.name} × ${col.name}`}
                          checked={isPairEnabled(config, row.id, col.id)}
                          onChange={(e) => onChange(setPairEnabled(config, row.id, col.id, e.target.checked))}
                        />
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <label className="flex items-start gap-2 text-[11px] text-slate-300 mt-2 cursor-pointer">
          <input autoComplete="off" data-1p-ignore data-lpignore="true" data-form-type="other"
            type="checkbox"
            className="accent-sky-500 mt-0.5"
            checked={!!config.checkWithinModel}
            onChange={(e) => onChange({ ...config, checkWithinModel: e.target.checked })}
            data-testid="clash-self-check"
          />
          <span>
            {g.selfCheck}
            <span className="block text-slate-500">{g.selfCheckHint}</span>
          </span>
        </label>
      </div>
    </div>
  );
};
