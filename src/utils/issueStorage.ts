import type { BcfTopic } from '../engine/bcf';
import { mergeLists } from './mergeLists';

export const ISSUES_KEY = 'kubiro_bcf_issues_v1';
const AUTHOR_KEY = 'kubiro_bcf_author';

const text = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v : fallback);
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isVec3 = (v: unknown): v is [number, number, number] => Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === 'number' && Number.isFinite(n));

/** A stored issue of the right shape, or null: what another tab, an older version or a damaged store left must not stop the app. */
export function cleanTopic(raw: unknown): BcfTopic | null {
  if (!isObject(raw) || typeof raw.guid !== 'string' || !raw.guid) return null;
  const comments = (Array.isArray(raw.comments) ? raw.comments : []).filter(isObject).map((c) => ({
    guid: text(c.guid),
    author: text(c.author),
    date: text(c.date),
    text: text(c.text),
    viewpointGuid: typeof c.viewpointGuid === 'string' ? c.viewpointGuid : undefined,
  }));
  const viewpoints = (Array.isArray(raw.viewpoints) ? raw.viewpoints : [])
    .filter((v): v is Record<string, unknown> => isObject(v) && isObject(v.camera) && isVec3(v.camera.position) && isVec3(v.camera.target))
    .map((v) => ({
      ...(v as unknown as BcfTopic['viewpoints'][number]),
      guid: text(v.guid),
      clips: Array.isArray(v.clips) ? (v.clips as BcfTopic['viewpoints'][number]['clips']) : [],
      components: Array.isArray(v.components) ? (v.components as BcfTopic['viewpoints'][number]['components']) : [],
      fov: typeof v.fov === 'number' && Number.isFinite(v.fov) ? v.fov : 50,
    }));
  return {
    guid: raw.guid,
    title: text(raw.title, '(untitled)'),
    description: text(raw.description),
    status: text(raw.status, 'Open'),
    priority: text(raw.priority, 'Normal'),
    author: text(raw.author),
    createdAt: text(raw.createdAt),
    modifiedAt: text(raw.modifiedAt),
    assignedTo: typeof raw.assignedTo === 'string' ? raw.assignedTo : undefined,
    comments,
    viewpoints,
  };
}

/** Issues are kept in this browser (shared by tabs); snapshots are dropped if the storage quota is hit. */
export function loadIssues(): BcfTopic[] {
  try {
    const v = JSON.parse(localStorage.getItem(ISSUES_KEY) ?? '[]');
    return Array.isArray(v) ? v.map(cleanTopic).filter((t): t is BcfTopic => t !== null) : [];
  } catch {
    return [];
  }
}

/** Returns false when the browser would not keep the issues (storage full): the caller tells the user. */
export function saveIssues(issues: BcfTopic[]): boolean {
  try {
    localStorage.setItem(ISSUES_KEY, JSON.stringify(issues));
    return true;
  } catch {
    try {
      localStorage.setItem(
        ISSUES_KEY,
        JSON.stringify(issues.map((i) => ({ ...i, viewpoints: i.viewpoints.map((v) => ({ ...v, snapshot: undefined })) })))
      );
      return true;
    } catch {
      return false;
    }
  }
}

const storedText = (): string | null => {
  try {
    return localStorage.getItem(ISSUES_KEY);
  } catch {
    return null;
  }
};

const guidOf = (x: { guid: string }) => x.guid;

/** One issue changed in two tabs: the comments and views of both stay, and of the other fields the ones changed here. */
function joinTopics(base: BcfTopic, mine: BcfTopic, theirs: BcfTopic): BcfTopic {
  const changedHere = Object.fromEntries(Object.entries(mine).filter(([k, v]) => v !== base[k as keyof BcfTopic]));
  return {
    ...theirs,
    ...changedHere,
    comments: mergeLists(base.comments, mine.comments, theirs.comments, guidOf),
    viewpoints: mergeLists(base.viewpoints, mine.viewpoints, theirs.viewpoints, guidOf),
  };
}

/** Three-way merge of issue lists, see mergeLists. */
export const mergeIssues = (base: readonly BcfTopic[], mine: readonly BcfTopic[], theirs: readonly BcfTopic[]): BcfTopic[] =>
  mergeLists(base, mine, theirs, guidOf, joinTopics);

/**
 * Keeps the issues of this tab and the stored ones together. Several tabs write the same store: writing this tab's list
 * as it is would delete what another tab added since this one started.
 */
export function createIssueSync() {
  let seen = storedText();
  let base = loadIssues();
  const initial = base;
  return {
    initial,
    /** Takes in what other tabs stored, stores what changed here. `issues` is the same array when nothing came in. */
    sync(mine: BcfTopic[]): { issues: BcfTopic[]; saved: boolean } {
      const stored = storedText();
      const issues = stored === seen ? mine : mergeIssues(base, mine, loadIssues());
      const changedHere = mine !== base;
      if (changedHere && !saveIssues(issues)) return { issues: mine, saved: false };
      seen = changedHere ? storedText() : stored;
      base = issues;
      return { issues, saved: true };
    },
  };
}

export const loadAuthor = (): string => {
  try {
    return localStorage.getItem(AUTHOR_KEY) ?? '';
  } catch {
    return '';
  }
};

export const saveAuthor = (a: string): void => {
  try {
    localStorage.setItem(AUTHOR_KEY, a);
  } catch {
    // not remembered
  }
};
