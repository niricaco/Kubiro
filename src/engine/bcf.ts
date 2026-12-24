import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import type { SectionAxis } from '../types/bim';
import { child, childrenOf, escapeXml, parseXml, textOf, type XmlNode } from './xmlLite';

/**
 * BCF 2.1 / 3.0 issues, independent of the model format: a viewpoint is a camera, section planes and the selected
 * components. Coordinates in a .bcfzip are Z-up (IFC convention); inside Kubiro they are three.js Y-up.
 */
export type V3 = [number, number, number];
export type BcfVersion = '2.1' | '3.0';

export interface BcfComponent {
  /** IFC GlobalId (IFC models). */
  ifcGuid?: string;
  /** Other formats: `file name|element id`, written as AuthoringToolId. */
  authoringToolId?: string;
  originatingSystem?: string;
}

export interface BcfClip {
  axis: SectionAxis;
  /** Coordinate of the plane along its axis (three.js world). */
  position: number;
  /** Same meaning as the section plane `flip` flag of the viewer. */
  flip: boolean;
}

export interface BcfViewpointData {
  guid: string;
  camera: { position: V3; target: V3 };
  fov: number;
  /** Viewport width / height (BCF 3.0 requires it). */
  aspect?: number;
  clips: BcfClip[];
  components: BcfComponent[];
  /** Components hidden in the view (BCF Visibility exceptions with DefaultVisibility=true). */
  hidden?: BcfComponent[];
  /** JPEG/PNG data URL */
  snapshot?: string;
}

export interface BcfComment {
  guid: string;
  author: string;
  date: string;
  text: string;
  viewpointGuid?: string;
}

export interface BcfTopic {
  guid: string;
  title: string;
  description: string;
  status: string;
  priority: string;
  author: string;
  createdAt: string;
  modifiedAt: string;
  assignedTo?: string;
  comments: BcfComment[];
  viewpoints: BcfViewpointData[];
}

export const BCF_STATUSES = ['Open', 'In Progress', 'Resolved', 'Closed'];
export const BCF_PRIORITIES = ['Low', 'Normal', 'High', 'Critical'];

export const newGuid = (): string => {
  const c = globalThis.crypto as Crypto | undefined;
  if (c?.randomUUID) return c.randomUUID();
  const h = () => Math.floor(Math.random() * 0x10000).toString(16).padStart(4, '0');
  return `${h()}${h()}-${h()}-${h()}-${h()}-${h()}${h()}${h()}`;
};

// three.js (x, y up, z) <-> BCF/IFC (x, y north, z up)
export const toBcf = (v: V3): V3 => [v[0], -v[2], v[1]];
export const fromBcf = (v: V3): V3 => [v[0], v[2], -v[1]];

/** A GUID read from a file: only plain identifier characters are kept as they are, anything else gets a new GUID. */
const cleanGuid = (g: string | undefined): string | undefined => (g && /^[A-Za-z0-9_${}.-]{1,64}$/.test(g) && !/^\.+$/.test(g) ? g : undefined);
export const safeGuid = (g: string | undefined): string => cleanGuid(g) ?? newGuid();

const num = (n: number) => String(Math.round(n * 1e6) / 1e6);
const vec = (tag: string, v: V3) => `<${tag}><X>${num(v[0])}</X><Y>${num(v[1])}</Y><Z>${num(v[2])}</Z></${tag}>`;
const normalise = (v: V3): V3 => {
  const l = Math.hypot(...v) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};

/** Camera direction and up vector (BCF axes) from a camera position and target. */
export function cameraBasis(position: V3, target: V3): { dir: V3; up: V3 } {
  const p = toBcf(position);
  const t = toBcf(target);
  let dir = normalise([t[0] - p[0], t[1] - p[1], t[2] - p[2]]);
  if (!Number.isFinite(dir[0] + dir[1] + dir[2])) dir = [0, 0, -1];
  // up: world Z projected perpendicular to dir; looking straight down/up use north
  const ref: V3 = Math.abs(dir[2]) > 0.999 ? [0, 1, 0] : [0, 0, 1];
  const d = ref[0] * dir[0] + ref[1] * dir[1] + ref[2] * dir[2];
  const up = normalise([ref[0] - d * dir[0], ref[1] - d * dir[1], ref[2] - d * dir[2]]);
  return { dir, up };
}

function viewpointXml(vp: BcfViewpointData, version: BcfVersion): string {
  const { dir, up } = cameraBasis(vp.camera.position, vp.camera.target);
  const comps = vp.components
    .map((c) => {
      const a = c.ifcGuid ? ` IfcGuid="${escapeXml(c.ifcGuid)}"` : '';
      const sys = `<OriginatingSystem>${escapeXml(c.originatingSystem ?? 'Kubiro')}</OriginatingSystem>`;
      const tool = c.authoringToolId ? `<AuthoringToolId>${escapeXml(c.authoringToolId)}</AuthoringToolId>` : '';
      return `<Component${a}>${sys}${tool}</Component>`;
    })
    .join('');
  const hiddenXml = (vp.hidden ?? [])
    .map((c) => {
      const a = c.ifcGuid ? ` IfcGuid="${escapeXml(c.ifcGuid)}"` : '';
      const sys = `<OriginatingSystem>${escapeXml(c.originatingSystem ?? 'Kubiro')}</OriginatingSystem>`;
      const tool = c.authoringToolId ? `<AuthoringToolId>${escapeXml(c.authoringToolId)}</AuthoringToolId>` : '';
      return `<Component${a}>${sys}${tool}</Component>`;
    })
    .join('');
  const clips = vp.clips
    .map((c) => {
      const loc: V3 = [0, 0, 0];
      loc[c.axis === 'x' ? 0 : c.axis === 'y' ? 1 : 2] = c.position;
      // the visible side is where the viewer's plane normal points; BCF's direction points to the clipped side
      const vis: V3 = [0, 0, 0];
      vis[c.axis === 'x' ? 0 : c.axis === 'y' ? 1 : 2] = c.flip ? 1 : -1;
      const cut = toBcf([-vis[0], -vis[1], -vis[2]]);
      return `<ClippingPlane>${vec('Location', toBcf(loc))}${vec('Direction', cut)}</ClippingPlane>`;
    })
    .join('');
  const root = version === '3.0' ? `<VisualizationInfo Guid="${vp.guid}">` : `<VisualizationInfo Guid="${vp.guid}">`;
  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n${root}` +
    `<Components>${comps ? `<Selection>${comps}</Selection>` : ''}${hiddenXml ? `<Visibility DefaultVisibility="true"><Exceptions>${hiddenXml}</Exceptions></Visibility>` : '<Visibility DefaultVisibility="true"/>'}</Components>` +
    `<PerspectiveCamera>${vec('CameraViewPoint', toBcf(vp.camera.position))}${vec('CameraDirection', dir)}${vec('CameraUpVector', up)}<FieldOfView>${num(vp.fov)}</FieldOfView>${version === '3.0' ? `<AspectRatio>${num(vp.aspect && Number.isFinite(vp.aspect) && vp.aspect > 0 ? vp.aspect : 16 / 9)}</AspectRatio>` : ''}</PerspectiveCamera>` +
    (clips ? `<ClippingPlanes>${clips}</ClippingPlanes>` : '') +
    `</VisualizationInfo>`
  );
}

function markupXml(t: BcfTopic, version: BcfVersion, files: Map<string, { vp: string; snap?: string }>): string {
  const e = escapeXml;
  const v3 = version === '3.0';
  // required texts may not be empty in the schema (a topic read from a file can have none): a stand-in is written
  const req = (v: string, standIn: string) => (v.trim() ? v : standIn);
  const topicAttrs = `Guid="${t.guid}" TopicType="Issue" TopicStatus="${e(req(t.status, 'Open'))}"`;
  const comments = t.comments
    .map(
      (c) =>
        `<Comment Guid="${c.guid}"><Date>${e(c.date)}</Date><Author>${e(req(c.author, 'unknown'))}</Author><Comment>${e(req(c.text, '-'))}</Comment>` +
        (c.viewpointGuid ? `<Viewpoint Guid="${c.viewpointGuid}"/>` : '') +
        `</Comment>`
    )
    .join('');
  const vps = t.viewpoints
    .map((v) => {
      const f = files.get(v.guid)!;
      return v3
        ? `<ViewPoint Guid="${v.guid}"><Viewpoint>${f.vp}</Viewpoint>${f.snap ? `<Snapshot>${f.snap}</Snapshot>` : ''}</ViewPoint>`
        : `<Viewpoints Guid="${v.guid}"><Viewpoint>${f.vp}</Viewpoint>${f.snap ? `<Snapshot>${f.snap}</Snapshot>` : ''}</Viewpoints>`;
    })
    .join('');
  // the schemas allow no empty Priority / Description (BCF 3.0): a value that was never given is left out
  const head =
    `<Title>${e(req(t.title, '(untitled)'))}</Title>${t.priority ? `<Priority>${e(t.priority)}</Priority>` : ''}<CreationDate>${e(t.createdAt)}</CreationDate>` +
    `<CreationAuthor>${e(req(t.author, 'unknown'))}</CreationAuthor><ModifiedDate>${e(t.modifiedAt)}</ModifiedDate>` +
    (t.assignedTo ? `<AssignedTo>${e(t.assignedTo)}</AssignedTo>` : '') +
    (t.description ? `<Description>${e(t.description)}</Description>` : '');
  const body = v3
    ? `<Topic ${topicAttrs}>${head}<Comments>${comments}</Comments><Viewpoints>${vps}</Viewpoints></Topic>`
    : `<Topic ${topicAttrs}>${head}</Topic>${comments}${vps}`;
  return `<?xml version="1.0" encoding="UTF-8"?>\n<Markup>${body}</Markup>`;
}

const dataUrlToBytes = (url: string): { bytes: Uint8Array; ext: string } | null => {
  const m = /^data:image\/(png|jpeg|jpg);base64,(.*)$/s.exec(url);
  if (!m) return null;
  const bin = atob(m[2]);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return { bytes, ext: m[1] === 'png' ? 'png' : 'jpg' };
};

const bytesToDataUrl = (bytes: Uint8Array, ext: string): string => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:image/${ext === 'png' ? 'png' : 'jpeg'};base64,${btoa(s)}`;
};

/** Builds a .bcfzip (BCF 2.1 or 3.0). */
export function buildBcfZip(topics: BcfTopic[], version: BcfVersion = '2.1'): Uint8Array {
  const files: Record<string, Uint8Array> = {};
  files['bcf.version'] = strToU8(
    `<?xml version="1.0" encoding="UTF-8"?>\n<Version VersionId="${version}"${version === '2.1' ? ' xsi:noNamespaceSchemaLocation="version.xsd" xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"' : ''}>${
      version === '2.1' ? '<DetailedVersion>2.1</DetailedVersion>' : ''
    }</Version>`
  );
  if (version === '3.0') {
    // BCF 3.0 lists the allowed values in extensions.xml
    const list = (tag: string, item: string, vals: string[]) => `<${tag}>${vals.map((v) => `<${item}>${escapeXml(v)}</${item}>`).join('')}</${tag}>`;
    const statuses = [...new Set([...BCF_STATUSES, ...topics.map((t) => t.status)])].filter(Boolean);
    const priorities = [...new Set([...BCF_PRIORITIES, ...topics.map((t) => t.priority)])].filter(Boolean);
    files['extensions.xml'] = strToU8(
      `<?xml version="1.0" encoding="UTF-8"?>\n<Extensions>${list('TopicTypes', 'TopicType', ['Issue'])}${list('TopicStatuses', 'TopicStatus', statuses)}${list('Priorities', 'Priority', priorities)}</Extensions>`
    );
  }
  for (const t of topics) {
    const names = new Map<string, { vp: string; snap?: string }>();
    for (const v of t.viewpoints) {
      const vpName = `${v.guid}.bcfv`;
      files[`${t.guid}/${vpName}`] = strToU8(viewpointXml(v, version));
      const snap = v.snapshot ? dataUrlToBytes(v.snapshot) : null;
      let snapName: string | undefined;
      if (snap) {
        snapName = `${v.guid}.${snap.ext}`;
        files[`${t.guid}/${snapName}`] = snap.bytes;
      }
      names.set(v.guid, { vp: vpName, snap: snapName });
    }
    files[`${t.guid}/markup.bcf`] = strToU8(markupXml(t, version, names));
  }
  return zipSync(files, { level: 6 });
}

const readVec = (n: XmlNode | undefined): V3 | null => {
  if (!n) return null;
  const v: V3 = [parseFloat(textOf(n, 'X')), parseFloat(textOf(n, 'Y')), parseFloat(textOf(n, 'Z'))];
  return v.every(Number.isFinite) ? v : null;
};

function parseViewpoint(xml: string, guid: string, fallbackDist: number, snapshot?: string): BcfViewpointData | null {
  const root = parseXml(xml);
  if (root.name !== 'VisualizationInfo') return null;
  const persp = child(root, 'PerspectiveCamera');
  const ortho = child(root, 'OrthogonalCamera');
  const cam = persp ?? ortho;
  const pos = readVec(child(cam, 'CameraViewPoint'));
  const dir = readVec(child(cam, 'CameraDirection'));
  let camera: BcfViewpointData['camera'] | null = null;
  if (pos && dir) {
    const d = normalise(dir);
    const dist = ortho ? Math.max(fallbackDist, parseFloat(textOf(ortho, 'ViewToWorldScale')) || fallbackDist) : fallbackDist;
    camera = {
      position: fromBcf(pos),
      target: fromBcf([pos[0] + d[0] * dist, pos[1] + d[1] * dist, pos[2] + d[2] * dist]),
    };
  }
  if (!camera) return null;
  const components: BcfComponent[] = [];
  for (const c of childrenOf(child(child(root, 'Components'), 'Selection'), 'Component')) {
    components.push({
      ifcGuid: c.attrs.IfcGuid || undefined,
      authoringToolId: textOf(c, 'AuthoringToolId') || undefined,
      originatingSystem: textOf(c, 'OriginatingSystem') || undefined,
    });
  }
  // Visibility exceptions are the hidden components when everything else is visible (DefaultVisibility true / absent).
  const hidden: BcfComponent[] = [];
  const vis = child(child(root, 'Components'), 'Visibility');
  if (vis && (vis.attrs.DefaultVisibility ?? 'true').toLowerCase() !== 'false') {
    for (const c of childrenOf(child(vis, 'Exceptions'), 'Component')) {
      hidden.push({
        ifcGuid: c.attrs.IfcGuid || undefined,
        authoringToolId: textOf(c, 'AuthoringToolId') || undefined,
        originatingSystem: textOf(c, 'OriginatingSystem') || undefined,
      });
    }
  }
  const clips: BcfClip[] = [];
  for (const cp of childrenOf(child(root, 'ClippingPlanes'), 'ClippingPlane')) {
    const loc = readVec(child(cp, 'Location'));
    const dirv = readVec(child(cp, 'Direction'));
    if (!loc || !dirv) continue;
    const l = fromBcf(loc);
    const cut = fromBcf(normalise(dirv));
    const ax = [Math.abs(cut[0]), Math.abs(cut[1]), Math.abs(cut[2])];
    const k = ax.indexOf(Math.max(...ax));
    if (ax[k] < 0.98) continue; // only axis-aligned planes can be shown
    const axis: SectionAxis = k === 0 ? 'x' : k === 1 ? 'y' : 'z';
    clips.push({ axis, position: l[k], flip: cut[k] < 0 });
  }
  return {
    guid,
    camera,
    fov: parseFloat(textOf(persp, 'FieldOfView')) || 50,
    aspect: parseFloat(textOf(cam, 'AspectRatio')) || undefined,
    clips,
    components,
    hidden: hidden.length > 0 ? hidden : undefined,
    snapshot,
  };
}

/** The most a BCF file may unpack to: far above any real issue list with snapshots, far below what stops the app. */
const MAX_UNPACKED_BYTES = 256 * 1024 * 1024;

/** Unpacks a zip, or throws before unpacking when its contents would be larger than the limit. */
function unzipLimited(data: Uint8Array): Record<string, Uint8Array> {
  let total = 0;
  unzipSync(data, { filter: (f) => ((total += f.originalSize), false) });
  if (total > MAX_UNPACKED_BYTES) throw new Error('This BCF file is too large to open.');
  return unzipSync(data);
}

/** Reads a .bcfzip (any 2.x / 3.0 layout). Viewpoints without a usable camera are skipped. */
export function parseBcfZip(data: Uint8Array, fallbackDist = 10): BcfTopic[] {
  const files = unzipLimited(data);
  const topics: BcfTopic[] = [];
  for (const path of Object.keys(files)) {
    if (!/(^|\/)markup\.bcf$/i.test(path)) continue;
    const dir = path.slice(0, path.length - 'markup.bcf'.length);
    const root = parseXml(strFromU8(files[path]));
    const tn = child(root, 'Topic');
    if (!tn) continue;
    const viewpoints: BcfViewpointData[] = [];
    const vpNodes = [...childrenOf(root, 'Viewpoints'), ...childrenOf(child(tn, 'Viewpoints'), 'ViewPoint'), ...childrenOf(child(tn, 'Viewpoints'), 'Viewpoints')];
    for (const v of vpNodes) {
      const vpFile = textOf(v, 'Viewpoint') || 'viewpoint.bcfv';
      const bytes = files[dir + vpFile];
      if (!bytes) continue;
      const snapFile = textOf(v, 'Snapshot');
      const sb = snapFile ? files[dir + snapFile] : undefined;
      const parsed = parseViewpoint(strFromU8(bytes), safeGuid(v.attrs.Guid), fallbackDist, sb ? bytesToDataUrl(sb, /\.png$/i.test(snapFile) ? 'png' : 'jpg') : undefined);
      if (parsed) viewpoints.push(parsed);
    }
    const commentNodes = [...childrenOf(root, 'Comment'), ...childrenOf(child(tn, 'Comments'), 'Comment')];
    const comments: BcfComment[] = commentNodes.map((c) => ({
      guid: safeGuid(c.attrs.Guid),
      author: textOf(c, 'Author'),
      date: textOf(c, 'Date'),
      text: child(c, 'Comment')?.text.trim() ?? '',
      viewpointGuid: cleanGuid(child(c, 'Viewpoint')?.attrs.Guid),
    }));
    topics.push({
      guid: safeGuid(tn.attrs.Guid),
      title: textOf(tn, 'Title') || '(untitled)',
      description: textOf(tn, 'Description'),
      status: tn.attrs.TopicStatus || tn.attrs.Status || 'Open', // 'Status' was written by Kubiro 1.19.0
      priority: textOf(tn, 'Priority') || 'Normal',
      author: textOf(tn, 'CreationAuthor'),
      createdAt: textOf(tn, 'CreationDate'),
      modifiedAt: textOf(tn, 'ModifiedDate') || textOf(tn, 'CreationDate'),
      assignedTo: textOf(tn, 'AssignedTo') || undefined,
      comments,
      viewpoints,
    });
  }
  return topics;
}
