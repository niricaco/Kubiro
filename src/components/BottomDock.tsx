import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Box,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Eye,
  Footprints,
  Grid3x3,
  LoaderCircle,
  Lock,
  LockOpen,
  Maximize2,
  MousePointer,
  Orbit,
  Palette,
  Paintbrush,
  Ruler,
  Scissors,
} from 'lucide-react';
import { ActiveTool, MeasureKind, CameraPreset, NavMode, SectionAxis, SectionBoxState, SectionPlanesState, UnitSystem } from '../types/bim';
import { useTranslation } from '../i18n/useTranslation';
import { formatDistance } from '../utils/units';

export interface BottomDockProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
  navMode: NavMode;
  onChangeNavMode: (mode: NavMode) => void;
  walkSpeed: number;
  onChangeWalkSpeed: (speed: number) => void;
  activeTool: ActiveTool;
  onChangeTool: (tool: ActiveTool) => void;
  measureKind: MeasureKind;
  onChangeMeasureKind: (k: MeasureKind) => void;
  bgColor: string;
  onChangeBgColor: (hex: string) => void;
  showEdges: boolean;
  onToggleEdges: () => void;
  edgeProgress?: number | null;
  xrayMode: boolean;
  onToggleXray: () => void;
  colorByCategory: boolean;
  onToggleColorByCategory: () => void;
  showGrid: boolean;
  onToggleGrid: () => void;
  sectionEnabled: boolean;
  onToggleSection: () => void;
  sectionPlanes: SectionPlanesState;
  sectionBoundsByAxis: Record<SectionAxis, [number, number]>;
  /** Current unit setting (m, cm, mm, ft, in) used for the section labels. */
  unitSystem?: UnitSystem;
  onToggleSectionAxis: (axis: SectionAxis) => void;
  onChangeSectionPosition: (axis: SectionAxis, pos: number) => void;
  onToggleSectionFlip: (axis: SectionAxis) => void;
  onResetSections: () => void;
  sectionBox: SectionBoxState;
  onToggleSectionBox: () => void;
  onChangeSectionBox: (box: SectionBoxState) => void;
  onCameraPreset: (preset: CameraPreset) => void;
  /** Rotation lock toggle; shown only in axis-aligned (non-3D) views. */
  axisAligned?: boolean;
  rotateLock?: boolean;
  onToggleRotateLock?: () => void;
}

export const BottomDock: React.FC<BottomDockProps> = ({
  collapsed,
  onToggleCollapse,
  navMode,
  onChangeNavMode,
  walkSpeed,
  onChangeWalkSpeed,
  activeTool,
  measureKind,
  onChangeMeasureKind,
  onChangeTool,
  bgColor,
  onChangeBgColor,
  showEdges,
  onToggleEdges,
  edgeProgress,
  xrayMode,
  onToggleXray,
  colorByCategory,
  onToggleColorByCategory,
  showGrid,
  onToggleGrid,
  sectionEnabled,
  onToggleSection,
  sectionPlanes,
  sectionBoundsByAxis,
  unitSystem = 'm',
  onToggleSectionAxis,
  onChangeSectionPosition,
  onToggleSectionFlip,
  onResetSections,
  sectionBox,
  onToggleSectionBox,
  onChangeSectionBox,
  onCameraPreset,
  axisAligned = false,
  rotateLock = false,
  onToggleRotateLock,
}) => {
  const { t } = useTranslation();
  const [bgPickerOpen, setBgPickerOpen] = useState(false);
  // when the dock still does not fit, fade + arrow at the hidden side say that there is more
  const dockRef = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState({ l: false, r: false });
  const updateEdges = () => {
    const el = dockRef.current;
    if (!el) return;
    const l = el.scrollLeft > 2;
    const r = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
    setEdge((e) => (e.l === l && e.r === r ? e : { l, r }));
  };
  useEffect(updateEdges);
  useEffect(() => {
    const el = dockRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(updateEdges);
    ro.observe(el);
    if (el.parentElement) ro.observe(el.parentElement);
    return () => ro.disconnect();
  }, [collapsed]);

  const VIEWPORT_BG_PRESETS = [
    { id: 'dark', label: t.viewport.bgDark, hex: '#000000' },
    { id: 'slate', label: t.viewport.bgSlate, hex: '#26303D' },
    { id: 'steel', label: t.viewport.bgSteel, hex: '#64748B' },
    { id: 'light', label: t.viewport.bgLight, hex: '#E8EEF5' },
    { id: 'white', label: t.viewport.bgWhite, hex: '#FFFFFF' },
    { id: 'blueprint', label: t.viewport.bgBlueprint, hex: '#0F2342' },
  ] as const;

  return (
    <div className="@container pointer-events-none absolute bottom-4 inset-x-2 z-20 flex flex-col items-center">
      {/* Collapse / Expand toggle */}
      <button
        onClick={onToggleCollapse}
        aria-expanded={!collapsed}
        className="pointer-events-auto mb-1.5 px-3 py-1 rounded-md bg-[#141922]/95 border border-white/10 text-[11px] font-medium text-slate-300 hover:text-white flex items-center gap-1.5 transition-colors whitespace-nowrap"
      >
        {collapsed ? (
          <>
            <ChevronUp className="w-3.5 h-3.5" />
            <span>{t.viewport.expandDock}</span>
          </>
        ) : (
          <>
            <ChevronDown className="w-3.5 h-3.5" />
            <span>{t.viewport.collapseDock}</span>
          </>
        )}
      </button>

      {!collapsed && (
        <div className="pointer-events-auto relative flex flex-col items-center gap-2 max-w-full min-w-0">
          {/* Background Color Popover */}
          {bgPickerOpen && (
            <div className="px-3.5 py-2.5 rounded-xl bg-[#141922]/98 border border-white/15 shadow-2xl flex flex-wrap items-center gap-2.5">
              <span className="text-[11px] font-medium text-slate-300 whitespace-nowrap">
                {t.viewport.bgPickerTitle}
              </span>
              <div className="flex items-center gap-1.5">
                {VIEWPORT_BG_PRESETS.map((preset) => {
                  const active = bgColor.toLowerCase() === preset.hex.toLowerCase();
                  return (
                    <button
                      key={preset.id}
                      onClick={() => onChangeBgColor(preset.hex)}
                      title={preset.label}
                      className={`px-2 py-1 rounded-md text-[11px] flex items-center gap-1.5 border transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-sky-500/20 border-sky-400 text-white font-medium'
                          : 'bg-[#0E1116] border-white/10 text-slate-300 hover:text-white hover:border-white/25'
                      }`}
                    >
                      <span
                        className="w-3 h-3 rounded-sm border border-white/25 shrink-0"
                        style={{ backgroundColor: preset.hex }}
                      />
                      <span>{preset.label}</span>
                    </button>
                  );
                })}
              </div>
              <label
                className="flex items-center gap-1.5 px-2 py-1 rounded-md bg-[#0E1116] border border-white/10 hover:border-white/25 text-[11px] text-slate-300 cursor-pointer whitespace-nowrap"
                title={t.viewport.bgCustom}
              >
                <input
                  type="color"
                  value={bgColor}
                  onChange={(e) => onChangeBgColor(e.target.value)}
                  className="w-4 h-4 bg-transparent border-0 p-0 cursor-pointer"
                />
                <span>{t.viewport.bgCustom}</span>
              </label>
            </div>
          )}

          {/* Stackable Multi-Axis Section Cut Bar */}
          {sectionEnabled && (
            <div className="px-3.5 py-2.5 rounded-xl bg-[#141922]/96 border border-white/10 flex flex-col gap-2 shadow-lg min-w-[360px]">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1">
                  {(
                    [
                      { id: 'y', label: t.viewport.sectionHorizY },
                      { id: 'x', label: t.viewport.sectionVertX },
                      { id: 'z', label: t.viewport.sectionVertZ },
                    ] as { id: SectionAxis; label: string }[]
                  ).map((opt) => {
                    const active = sectionPlanes[opt.id].enabled;
                    return (
                      <button
                        key={opt.id}
                        onClick={() => onToggleSectionAxis(opt.id)}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-sky-500 border-sky-400 text-slate-950 font-semibold'
                            : 'bg-[#0E1116] border-white/10 text-slate-300 hover:text-white hover:border-white/25'
                        }`}
                      >
                        {active ? '✓ ' : '+ '}
                        {opt.label}
                      </button>
                    );
                  })}
                </div>

                <button
                  onClick={onToggleSectionBox}
                  aria-pressed={sectionBox.enabled}
                  data-testid="section-box-toggle"
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors whitespace-nowrap ${
                    sectionBox.enabled
                      ? 'bg-sky-500 border-sky-400 text-slate-950 font-semibold'
                      : 'bg-[#0E1116] border-white/10 text-slate-300 hover:text-white hover:border-white/25'
                  }`}
                >
                  {sectionBox.enabled ? '✓ ' : '+ '}
                  {t.viewport.sectionBox}
                </button>
                <button
                  onClick={onResetSections}
                  className="text-[11px] text-slate-400 hover:text-white transition-colors whitespace-nowrap px-1.5"
                >
                  {t.viewport.sectionReset}
                </button>
              </div>

              {sectionBox.enabled && (
                <div className="space-y-1.5" data-testid="section-box-controls">
                  {(
                    [
                      { axis: 'x' as SectionAxis, i: 0, label: 'X' },
                      { axis: 'y' as SectionAxis, i: 1, label: 'Y' },
                      { axis: 'z' as SectionAxis, i: 2, label: 'Z' },
                    ]
                  ).map(({ axis, i, label }) => {
                    const [lo, hi] = sectionBoundsByAxis[axis];
                    const step = Math.max(0.1, Number(((hi - lo) / 200).toFixed(2)));
                    const setVal = (which: 'min' | 'max', v: number) => {
                      const next: SectionBoxState = { enabled: true, min: [...sectionBox.min], max: [...sectionBox.max] };
                      next[which][i] = v;
                      if (which === 'min') next.min[i] = Math.min(v, next.max[i] - 0.05);
                      else next.max[i] = Math.max(v, next.min[i] + 0.05);
                      onChangeSectionBox(next);
                    };
                    return (
                      <div key={axis} className="flex items-center gap-2">
                        <span className="text-[11px] font-medium text-sky-300 w-4 shrink-0">{label}</span>
                        <input type="range" min={lo} max={hi} step={step} value={Math.min(hi, Math.max(lo, sectionBox.min[i]))} onChange={(e) => setVal('min', parseFloat(e.target.value))} aria-label={`${label} ${t.viewport.sectionBoxFrom}`} className="flex-1 min-w-[90px] accent-sky-500 cursor-pointer" />
                        <input type="range" min={lo} max={hi} step={step} value={Math.min(hi, Math.max(lo, sectionBox.max[i]))} onChange={(e) => setVal('max', parseFloat(e.target.value))} aria-label={`${label} ${t.viewport.sectionBoxTo}`} className="flex-1 min-w-[90px] accent-sky-500 cursor-pointer" />
                        <span className="text-[11px] font-mono tabular-nums text-slate-300 w-40 text-right shrink-0">
                          {formatDistance(sectionBox.min[i], unitSystem)} … {formatDistance(sectionBox.max[i], unitSystem)}
                        </span>
                      </div>
                    );
                  })}
                  <div className="text-[10px] text-slate-500">{t.viewport.sectionBoxHint}</div>
                </div>
              )}

              {(['y', 'x', 'z'] as SectionAxis[])
                .filter((axis) => sectionPlanes[axis].enabled)
                .map((axis) => {
                  const state = sectionPlanes[axis];
                  const bounds = sectionBoundsByAxis[axis];
                  const label =
                    axis === 'y'
                      ? t.viewport.sectionHeightY
                      : axis === 'x'
                        ? t.viewport.sectionVertX
                        : t.viewport.sectionVertZ;
                  return (
                    <div key={axis} className="flex items-center gap-2.5">
                      <span className="text-[11px] font-medium text-sky-300 w-24 shrink-0">
                        {label}
                      </span>
                      <input
                        type="range"
                        min={bounds[0]}
                        max={bounds[1]}
                        step={Math.max(
                          0.1,
                          Number(((bounds[1] - bounds[0]) / 200).toFixed(2))
                        )}
                        value={Math.min(bounds[1], Math.max(bounds[0], state.position))}
                        onChange={(e) =>
                          onChangeSectionPosition(axis, parseFloat(e.target.value))
                        }
                        className="flex-1 min-w-[140px] accent-sky-500 cursor-pointer"
                      />
                      <span className="text-xs font-mono tabular-nums text-slate-200 w-24 text-right shrink-0">
                        {formatDistance(state.position, unitSystem)}
                      </span>
                      <button
                        onClick={() => onToggleSectionFlip(axis)}
                        className={`px-2 py-1 rounded-md text-[11px] font-medium flex items-center gap-1 border transition-colors whitespace-nowrap shrink-0 ${
                          state.flip
                            ? 'bg-sky-500/20 border-sky-400/50 text-sky-300'
                            : 'bg-[#0E1116] border-white/10 text-slate-300 hover:text-white'
                        }`}
                      >
                        <ArrowLeftRight className="w-3 h-3" />
                        <span>{t.viewport.sectionFlip}</span>
                      </button>
                    </div>
                  );
                })}
            </div>
          )}

          {/* Main Dock */}
          <div className="relative max-w-full min-w-0">
          <div
            ref={dockRef}
            onScroll={updateEdges}
            data-testid="main-dock"
            className="px-2.5 py-2 rounded-xl bg-[#141922]/96 border border-white/10 shadow-xl flex items-center gap-1 @[700px]:gap-2 overflow-x-auto max-w-full"
          >
            {/* Navigation Mode */}
            <div className="flex items-center gap-1 p-0.5 bg-[#0E1116] rounded-lg border border-white/[0.07] shrink-0">
              <button
                onClick={() => onChangeNavMode('orbit')}
                aria-label={t.viewport.orbit}
                title={t.viewport.orbit}
                className={`px-2.5 py-1.5 pointer-coarse:px-3.5 pointer-coarse:py-3 rounded-md text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                  navMode === 'orbit'
                    ? 'bg-sky-500 text-slate-950 font-semibold'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <Orbit className="w-3.5 h-3.5" />
                <span className="hidden @[1080px]:inline">{t.viewport.orbit}</span>
              </button>
              <button
                onClick={() => onChangeNavMode('walk')}
                aria-label={t.viewport.walk}
                title={t.viewport.walk}
                className={`px-2.5 py-1.5 pointer-coarse:px-3.5 pointer-coarse:py-3 rounded-md text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                  navMode === 'walk'
                    ? 'bg-sky-500 text-slate-950 font-semibold'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <Footprints className="w-3.5 h-3.5" />
                <span className="hidden @[1080px]:inline">{t.viewport.walk}</span>
              </button>
            </div>

            {/* Walk Speed Control */}
            <div className={`items-center gap-1.5 px-2 border-r border-white/10 shrink-0 ${navMode === 'walk' ? 'flex' : 'hidden @[800px]:flex'}`}>
              <span className="text-[11px] text-slate-400 whitespace-nowrap hidden @[1080px]:inline">{t.viewport.speed}</span>
              <input
                type="range"
                aria-label={t.viewport.speed}
                min={0.5}
                max={150}
                step={0.5}
                value={walkSpeed}
                onChange={(e) => onChangeWalkSpeed(parseFloat(e.target.value))}
                className="w-16 accent-sky-500 cursor-pointer"
              />
              <span className="text-[11px] font-mono tabular-nums text-slate-300 w-12">
                {walkSpeed}m/s
              </span>
            </div>

            {/* Active Tool: Select / Measure */}
            <div className="flex items-center gap-1 p-0.5 bg-[#0E1116] rounded-lg border border-white/[0.07] shrink-0">
              <button
                onClick={() => onChangeTool('select')}
                aria-label={t.viewport.select}
                title={t.viewport.select}
                className={`px-2.5 py-1.5 pointer-coarse:px-3.5 pointer-coarse:py-3 rounded-md text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                  activeTool === 'select'
                    ? 'bg-white/15 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <MousePointer className="w-3.5 h-3.5" />
                <span className="hidden @[1080px]:inline">{t.viewport.select}</span>
              </button>
              <button
                onClick={() => onChangeTool(activeTool === 'measure' ? 'select' : 'measure')}
                aria-label={t.viewport.measure}
                title={t.viewport.measure}
                className={`px-2.5 py-1.5 pointer-coarse:px-3.5 pointer-coarse:py-3 rounded-md text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                  activeTool === 'measure'
                    ? 'bg-sky-500 text-slate-950 font-semibold'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <Ruler className="w-3.5 h-3.5" />
                <span className="hidden @[1080px]:inline">{t.viewport.measure}</span>
              </button>
              {activeTool === 'measure' &&
                (['distance', 'angle', 'area'] as const).map((k) => (
                  <button
                    key={k}
                    data-testid={`measure-kind-${k}`}
                    aria-pressed={measureKind === k}
                    onClick={() => onChangeMeasureKind(k)}
                    title={k === 'angle' ? t.viewport.measureAngleHint : k === 'area' ? t.viewport.measureAreaHint : undefined}
                    className={`px-2 py-1.5 pointer-coarse:px-3 pointer-coarse:py-3 rounded-md text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                      measureKind === k ? 'bg-sky-500/25 text-sky-200' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {k === 'distance' ? t.viewport.measureDistance : k === 'angle' ? t.viewport.measureAngle : t.viewport.measureArea}
                  </button>
                ))}
            </div>

            {/* Display Modes */}
            <div className="flex items-center gap-1 px-1.5 border-l border-r border-white/10 shrink-0">
              <button
                onClick={onToggleEdges}
                aria-label={t.viewport.edges}
                aria-pressed={showEdges}
                title={edgeProgress != null ? t.viewport.edgesBuilding : undefined}
                className={`px-2.5 py-1.5 pointer-coarse:px-3.5 pointer-coarse:py-3 rounded-md text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                  showEdges
                    ? 'bg-sky-500/20 text-sky-300'
                    : 'text-slate-300 hover:text-white hover:bg-white/[0.06]'
                }`}
              >
                {edgeProgress != null ? (
                  <LoaderCircle className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Box className="w-3.5 h-3.5" />
                )}
                <span className={`tabular-nums ${edgeProgress != null ? 'inline-block min-w-[3.25rem]' : 'hidden @[1360px]:inline-block'}`}>
                  {edgeProgress != null ? `${edgeProgress}%` : t.viewport.edges}
                </span>
              </button>
              <button
                onClick={onToggleXray}
                aria-label={t.viewport.xray}
                title={t.viewport.xray}
                className={`px-2.5 py-1.5 pointer-coarse:px-3.5 pointer-coarse:py-3 rounded-md text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                  xrayMode
                    ? 'bg-sky-500/20 text-sky-300'
                    : 'text-slate-300 hover:text-white hover:bg-white/[0.06]'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                <span className="hidden @[1360px]:inline">{t.viewport.xray}</span>
              </button>
              <button
                onClick={onToggleColorByCategory}
                title={t.inspector.colorByCategoryTitle}
                aria-label={t.viewport.colorByCategory}
                className={`px-2.5 py-1.5 pointer-coarse:px-3.5 pointer-coarse:py-3 rounded-md text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                  colorByCategory
                    ? 'bg-sky-500/20 text-sky-300'
                    : 'text-slate-300 hover:text-white hover:bg-white/[0.06]'
                }`}
              >
                <Paintbrush className="w-3.5 h-3.5" />
                <span className="hidden @[1360px]:inline">{t.viewport.colorByCategory}</span>
              </button>
              <button
                onClick={onToggleSection}
                aria-label={t.viewport.section}
                title={t.viewport.section}
                aria-pressed={sectionEnabled}
                className={`px-2.5 py-1.5 pointer-coarse:px-3.5 pointer-coarse:py-3 rounded-md text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                  sectionEnabled
                    ? 'bg-sky-500/20 text-sky-300'
                    : 'text-slate-300 hover:text-white hover:bg-white/[0.06]'
                }`}
              >
                <Scissors className="w-3.5 h-3.5" />
                <span className="hidden @[1360px]:inline">{t.viewport.section}</span>
              </button>
              <button
                onClick={onToggleGrid}
                aria-label={t.viewport.grid}
                aria-pressed={showGrid}
                title={t.viewport.grid}
                className={`p-1.5 rounded-md text-xs transition-colors shrink-0 ${
                  showGrid
                    ? 'bg-white/10 text-slate-100'
                    : 'text-slate-400 hover:text-white hover:bg-white/[0.06]'
                }`}
              >
                <Grid3x3 className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => setBgPickerOpen((v) => !v)}
                aria-label={t.viewport.background}
                title={t.viewport.background}
                className={`px-2 py-1.5 rounded-md text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                  bgPickerOpen
                    ? 'bg-sky-500/20 text-sky-300'
                    : 'text-slate-300 hover:text-white hover:bg-white/[0.06]'
                }`}
              >
                <Palette className="w-3.5 h-3.5" />
                <span className="hidden @[1360px]:inline">{t.viewport.background}</span>
                <span
                  className="w-2.5 h-2.5 rounded-sm border border-white/30 shrink-0"
                  style={{ backgroundColor: bgColor }}
                />
              </button>
            </div>

            {/* Camera Views */}
            <div className="flex items-center gap-1 shrink-0">
              {(
                [
                  { id: 'iso', label: t.viewport.camIso },
                  { id: 'top', label: t.viewport.camTop },
                  { id: 'front', label: t.viewport.camFront },
                  { id: 'right', label: t.viewport.camRight },
                ] as { id: CameraPreset; label: string }[]
              ).map((cam) => (
                <button
                  key={cam.id}
                  onClick={() => onCameraPreset(cam.id)}
                  className="px-2 py-1.5 rounded-md text-xs text-slate-300 hover:text-white hover:bg-white/[0.06] transition-colors whitespace-nowrap shrink-0"
                >
                  {cam.label}
                </button>
              ))}
              <button
                onClick={() => onCameraPreset('fit')}
                title={t.viewport.fit}
                className="p-1.5 rounded-md text-slate-300 hover:text-white hover:bg-white/[0.06] transition-colors shrink-0"
              >
                <Maximize2 className="w-3.5 h-3.5" />
              </button>
              {axisAligned && onToggleRotateLock && (
                <button
                  onClick={onToggleRotateLock}
                  title={rotateLock ? t.viewport.rotateUnlock : t.viewport.rotateLock}
                  aria-label={rotateLock ? t.viewport.rotateUnlock : t.viewport.rotateLock}
                  aria-pressed={rotateLock}
                  data-testid="rotate-lock"
                  className={`p-1.5 rounded-md transition-colors shrink-0 ${
                    rotateLock ? 'text-sky-300 bg-sky-500/20' : 'text-slate-300 hover:text-white hover:bg-white/[0.06]'
                  }`}
                >
                  {rotateLock ? <Lock className="w-3.5 h-3.5" /> : <LockOpen className="w-3.5 h-3.5" />}
                </button>
              )}
            </div>
          </div>
          {edge.l && (
            <button
              type="button"
              onClick={() => dockRef.current?.scrollBy({ left: -240, behavior: 'smooth' })}
              aria-label={t.viewport.scrollLeft}
              data-testid="dock-scroll-left"
              className="absolute left-0 inset-y-0 w-9 rounded-l-xl bg-gradient-to-r from-[#141922] via-[#141922]/90 to-transparent flex items-center pl-1 text-sky-300"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
          )}
          {edge.r && (
            <button
              type="button"
              onClick={() => dockRef.current?.scrollBy({ left: 240, behavior: 'smooth' })}
              aria-label={t.viewport.scrollRight}
              data-testid="dock-scroll-right"
              className="absolute right-0 inset-y-0 w-9 rounded-r-xl bg-gradient-to-l from-[#141922] via-[#141922]/90 to-transparent flex items-center justify-end pr-1 text-sky-300"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          )}
          </div>
        </div>
      )}
    </div>
  );
};
