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

export function saveIssues(issues: BcfTopic[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(issues));
  } catch {
    try {
      localStorage.setItem(
        KEY,
        JSON.stringify(issues.map((i) => ({ ...i, viewpoints: i.viewpoints.map((v) => ({ ...v, snapshot: undefined })) })))
      );
    } catch {
      // not stored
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
