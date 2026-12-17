import { useState } from "react";
import { useTranslation } from "../i18n/useTranslation";

/** Screen-space direction of the IFC/CAD world axes (x right, y down, z toward the viewer). */
export interface CompassAxis {
  k: string;
  x: number;
  y: number;
  z: number;
}

export type CompassStyle = "axes" | "cube" | "north" | "combo";
export const COMPASS_STYLES: CompassStyle[] = [
  "axes",
  "cube",
  "north",
  "combo",
];
const STORAGE_KEY = "kubiro_compass_style_v1";

export function readCompassStyle(): CompassStyle {
  try {
    const v = localStorage.getItem(STORAGE_KEY) as CompassStyle | null;
    return v && COMPASS_STYLES.includes(v) ? v : "axes";
  } catch {
    return "axes";
  }
}
function writeCompassStyle(s: CompassStyle) {
  try {
    localStorage.setItem(STORAGE_KEY, s);
  } catch {
    // not remembered
  }
}

type V3 = [number, number, number]; // IFC/CAD coordinates: x east, y north, z up

interface Face {
  key: "right" | "left" | "back" | "front" | "top" | "bottom";
  n: V3;
  a: V3;
  b: V3;
}
const FACES: Face[] = [
  { key: "right", n: [1, 0, 0], a: [0, 1, 0], b: [0, 0, 1] },
  { key: "left", n: [-1, 0, 0], a: [0, 1, 0], b: [0, 0, 1] },
  { key: "back", n: [0, 1, 0], a: [1, 0, 0], b: [0, 0, 1] },
  { key: "front", n: [0, -1, 0], a: [1, 0, 0], b: [0, 0, 1] },
  { key: "top", n: [0, 0, 1], a: [1, 0, 0], b: [0, 1, 0] },
  { key: "bottom", n: [0, 0, -1], a: [1, 0, 0], b: [0, 1, 0] },
];

const COL = { X: "#f87171", Y: "#4ade80", Z: "#60a5fa" } as Record<
  string,
  string
>;

interface Props {
  axes: CompassAxis[];
  /** True / map north in the model's XY plane; the north arrow follows it (default: the model's +Y). */
  north?: [number, number];
  /** Move below the reopen-sidebar button when the sidebar is folded. */
  lowered?: boolean;
  /** Direction from the target towards the camera, in three.js world coordinates. */
  onView: (dir: V3) => void;
}

export function ViewCompass({ axes, onView, north, lowered = false }: Props) {
  const { t } = useTranslation();
  const [style, setStyle] = useState<CompassStyle>(() => readCompassStyle());
  const ax = axes.find((a) => a.k === "X")!;
  const ay = axes.find((a) => a.k === "Y")!;
  const az = axes.find((a) => a.k === "Z")!;
  const proj = (v: V3) => ({
    x: v[0] * ax.x + v[1] * ay.x + v[2] * az.x,
    y: v[0] * ax.y + v[1] * ay.y + v[2] * az.y,
    z: v[0] * ax.z + v[1] * ay.z + v[2] * az.z,
  });
  const cycle = () => {
    const next =
      COMPASS_STYLES[
        (COMPASS_STYLES.indexOf(style) + 1) % COMPASS_STYLES.length
      ];
    setStyle(next);
    writeCompassStyle(next);
  };
  const label = t.compass[style];
  const withCube = style === "cube" || style === "combo";
  const size = withCube ? 96 : 84;
  const half = size / 2;

  // three.js direction (x, z, -y of IFC) from an IFC direction
  const emit = (d: V3) => onView([d[0], d[2], -d[1]]);

  const renderAxesClean = () => (
    <g>
      {[...axes]
        .sort((a, b) => a.z - b.z)
        .map((a) => {
          const ex = a.x * 30;
          const ey = a.y * 30;
          return (
            <g key={a.k} opacity={a.z < -0.1 ? 0.45 : 0.95}>
              <line
                x1="0"
                y1="0"
                x2={ex}
                y2={ey}
                stroke={COL[a.k]}
                strokeWidth="1.3"
                strokeLinecap="round"
              />
              <text
                x={ex * 1.18}
                y={ey * 1.18 + 3}
                textAnchor="middle"
                fontSize="9"
                fill={COL[a.k]}
                style={{ fontFamily: "ui-monospace, monospace" }}
              >
                {a.k}
              </text>
            </g>
          );
        })}
      <circle r="1.8" fill="rgba(255,255,255,0.6)" />
    </g>
  );

  const renderNorth = () => {
    const nv = north ?? [0, 1];
    const ex = (nv[0] * ax.x + nv[1] * ay.x) * 28;
    const ey = (nv[0] * ax.y + nv[1] * ay.y) * 28;
    const len = Math.hypot(ex, ey);
    const ux = len > 0.5 ? ex / len : 0;
    const uy = len > 0.5 ? ey / len : -1;
    // arrow head
    const hx = ex;
    const hy = ey;
    const px = -uy;
    const py = ux;
    const head = `${hx},${hy} ${hx - ux * 8 + px * 4},${hy - uy * 8 + py * 4} ${hx - ux * 8 - px * 4},${hy - uy * 8 - py * 4}`;
    const xe = { x: ax.x * 16, y: ax.y * 16 };
    return (
      <g>
        <circle
          r="30"
          fill="none"
          stroke="rgba(255,255,255,0.14)"
          strokeWidth="0.8"
        />
        <line
          x1={-xe.x}
          y1={-xe.y}
          x2={xe.x}
          y2={xe.y}
          stroke="rgba(255,255,255,0.35)"
          strokeWidth="0.9"
        />
        <text
          x={xe.x * 1.3}
          y={xe.y * 1.3 + 3}
          textAnchor="middle"
          fontSize="8"
          fill="rgba(255,255,255,0.55)"
        >
          {t.compass.east}
        </text>
        <line
          x1="0"
          y1="0"
          x2={ex}
          y2={ey}
          stroke="#e2e8f0"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
        <polygon points={head} fill="#e2e8f0" />
        <text
          x={ex + ux * 8}
          y={ey + uy * 8 + 3}
          textAnchor="middle"
          fontSize="10"
          fontWeight="700"
          fill="#e2e8f0"
        >
          {t.compass.northLetter}
        </text>
        <text
          x="0"
          y="40"
          textAnchor="middle"
          fontSize="8"
          fill={COL.Z}
          opacity={Math.abs(az.z) > 0.9 ? 0.9 : 0.5}
        >
          {az.z > 0.9 ? "⊙ Z" : az.z < -0.9 ? "⊗ Z" : "Z"}
        </text>
      </g>
    );
  };

  const renderCube = () => {
    const s = 20;
    const faces = FACES.map((f) => {
      const c = proj(f.n);
      const pa = proj(f.a);
      const pb = proj(f.b);
      const pts = (
        [
          [-1, -1],
          [1, -1],
          [1, 1],
          [-1, 1],
        ] as [number, number][]
      ).map(([u, v]) => ({
        x: (c.x + u * pa.x + v * pb.x) * s,
        y: (c.y + u * pa.y + v * pb.y) * s,
      }));
      return { f, c, pa, pb, pts };
    })
      .filter((o) => o.c.z > 0.001)
      .sort((p, q) => p.c.z - q.c.z);
    const onFaceClick = (
      e: React.MouseEvent<SVGPolygonElement>,
      o: (typeof faces)[number],
    ) => {
      e.stopPropagation();
      const svg = (
        e.currentTarget.ownerSVGElement as SVGSVGElement
      ).getBoundingClientRect();
      const scale = svg.width / size;
      const mx = (e.clientX - svg.left) / scale - half;
      const my = (e.clientY - svg.top) / scale - half;
      // solve (mx,my) = c*s + u*pa*s + v*pb*s for the local face coordinates
      const rx = mx / s - o.c.x;
      const ry = my / s - o.c.y;
      const det = o.pa.x * o.pb.y - o.pa.y * o.pb.x;
      let u = 0;
      let v = 0;
      if (Math.abs(det) > 1e-3) {
        u = (rx * o.pb.y - ry * o.pb.x) / det;
        v = (o.pa.x * ry - o.pa.y * rx) / det;
      }
      const d: V3 = [...o.f.n];
      const add = (vec: V3, k: number) => {
        if (Math.abs(k) > 0.55)
          for (let i = 0; i < 3; i++) d[i] += vec[i] * Math.sign(k);
      };
      add(o.f.a, u);
      add(o.f.b, v);
      emit(d);
    };
    return (
      <g>
        {faces.map((o) => {
          const shade = 0.16 + 0.22 * o.c.z;
          const top = o.f.key === "top";
          return (
            <g key={o.f.key}>
              <polygon
                points={o.pts.map((p) => `${p.x},${p.y}`).join(" ")}
                fill={
                  top
                    ? `rgba(120,170,230,${shade + 0.1})`
                    : `rgba(180,195,215,${shade})`
                }
                stroke="rgba(255,255,255,0.45)"
                strokeWidth="0.8"
                strokeLinejoin="round"
                className="pointer-events-auto cursor-pointer hover:fill-sky-400/50"
                onClick={(e) => onFaceClick(e, o)}
                data-testid={`viewcube-${o.f.key}`}
              />
              {o.c.z > 0.35 && (
                <text
                  x={o.pts.reduce((a, p) => a + p.x, 0) / 4}
                  y={o.pts.reduce((a, p) => a + p.y, 0) / 4 + 3}
                  textAnchor="middle"
                  fontSize={7.5}
                  fill="rgba(255,255,255,0.9)"
                  className="pointer-events-none"
                  style={{ fontFamily: "ui-sans-serif, system-ui" }}
                >
                  {t.compass[o.f.key]}
                </text>
              )}
            </g>
          );
        })}
      </g>
    );
  };

  const renderComboAxes = () => {
    // axes from the cube's south-west-bottom corner, drawn over the cube
    const o = proj([-1, -1, -1]);
    return (
      <g className="pointer-events-none">
        {axes.map((a) => {
          const e = proj(
            a.k === "X"
              ? [1.9, -1, -1]
              : a.k === "Y"
                ? [-1, 1.9, -1]
                : [-1, -1, 1.9],
          );
          const sx = 20;
          return (
            <g key={a.k}>
              <line
                x1={o.x * sx}
                y1={o.y * sx}
                x2={e.x * sx}
                y2={e.y * sx}
                stroke={COL[a.k]}
                strokeWidth="1.4"
                strokeLinecap="round"
              />
              <text
                x={e.x * sx + (e.x - o.x) * 3}
                y={e.y * sx + (e.y - o.y) * 3 + 3}
                textAnchor="middle"
                fontSize="8"
                fill={COL[a.k]}
              >
                {a.k}
              </text>
            </g>
          );
        })}
      </g>
    );
  };

  return (
    <div
      style={{ left: 'calc(0.75rem + var(--ws-left, 0px))' }}
      className={`absolute ${lowered ? 'top-16' : 'top-3'} z-10 pointer-events-none`}
      data-testid="view-compass"
      data-style={style}
    >
      <svg
        width={size}
        height={size}
        viewBox={`${-half} ${-half} ${size} ${size}`}
        className="drop-shadow"
        aria-label={t.compass.title}
      >
        {style === "axes" && renderAxesClean()}
        {style === "north" && renderNorth()}
        {withCube && renderCube()}
        {style === "combo" && renderComboAxes()}
      </svg>
      <button
        onClick={cycle}
        title={t.compass.switchTitle}
        aria-label={t.compass.switchTitle}
        data-testid="compass-style-switch"
        className="pointer-events-auto mt-0.5 ml-1 px-1.5 py-px rounded bg-white/[0.07] hover:bg-white/[0.16] text-[10px] text-slate-300"
      >
        {label}
      </button>
    </div>
  );
}
