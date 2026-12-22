import type { BcfTopic } from '../engine/bcf';

const KEY = 'kubiro_bcf_issues_v1';
const AUTHOR_KEY = 'kubiro_bcf_author';

/** Issues are kept in this browser (shared by tabs); snapshots are dropped if the storage quota is hit. */
export function loadIssues(): BcfTopic[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? (v as BcfTopic[]) : [];
  } catch {
    return [];
  }
}

/** Returns false when the browser would not keep the issues (storage full): the caller tells the user. */
export function saveIssues(issues: BcfTopic[]): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(issues));
    return true;
  } catch {
    try {
      localStorage.setItem(
        KEY,
        JSON.stringify(issues.map((i) => ({ ...i, viewpoints: i.viewpoints.map((v) => ({ ...v, snapshot: undefined })) })))
      );
      return true;
    } catch {
      return false;
    }
  }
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
