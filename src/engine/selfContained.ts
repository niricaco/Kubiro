// A model file is opened from its own bytes only. Several formats can name other files or web addresses (textures,
// extra buffers); the loaders would go and fetch them. This loading manager lets through only what is inside the
// file (data: and blob: addresses the loader makes from embedded bytes) and records everything else, so the model
// opens without those parts and the user is told.
import * as THREE from 'three';

/** What a refused address is replaced with: it holds nothing and is answered without leaving the app. */
export const EMPTY_RESOURCE_URL = 'data:,';

export function isEmbeddedUrl(url: string): boolean {
  return /^(data|blob):/i.test(url);
}

export interface SelfContainedLoading {
  manager: THREE.LoadingManager;
  /** Addresses outside the file that the loader asked for and did not get. */
  refused: string[];
}

export function selfContainedLoading(): SelfContainedLoading {
  const refused: string[] = [];
  const manager = new THREE.LoadingManager();
  manager.setURLModifier((url) => {
    if (isEmbeddedUrl(url)) return url;
    refused.push(url);
    return EMPTY_RESOURCE_URL;
  });
  return { manager, refused };
}
