import { StorageAccessFramework } from 'expo-file-system/legacy';
import { Platform } from 'react-native';

import { ANDROID_DOWNLOADS_URI } from '@/lib/zip-auto-import';

export const PHRAZZY_IMPORTS_FOLDER_NAME = 'PhrazzyImports';

export function isLikelyPhrazzyImportsUri(uri: string): boolean {
  try {
    const d = decodeURIComponent(uri).toLowerCase();
    if (d.endsWith('.zip')) {
      return false;
    }
    return d.includes('phrazzyimports');
  } catch {
    return uri.toLowerCase().includes('phrazzyimports');
  }
}

/** Readable parent tree URI → URI of PhrazzyImports inside it (find or create). */
export async function findOrCreatePhrazzyImportsInTree(parentTreeUri: string): Promise<{
  folderUri: string;
  created: boolean;
}> {
  // SAF often returns the folder the user actually selected. If they opened Downloads/PhrazzyImports
  // in the picker, `directoryUri` is already PhrazzyImports — do not nest another folder inside it.
  if (isLikelyPhrazzyImportsUri(parentTreeUri)) {
    return { folderUri: parentTreeUri, created: false };
  }

  const children = await StorageAccessFramework.readDirectoryAsync(parentTreeUri);
  const found = children.find(isLikelyPhrazzyImportsUri);
  if (found) {
    return { folderUri: found, created: false };
  }

  try {
    const createdUri = await StorageAccessFramework.makeDirectoryAsync(
      parentTreeUri,
      PHRAZZY_IMPORTS_FOLDER_NAME,
    );
    return { folderUri: createdUri, created: true };
  } catch {
    const children2 = await StorageAccessFramework.readDirectoryAsync(parentTreeUri);
    const found2 = children2.find(isLikelyPhrazzyImportsUri);
    if (found2) {
      return { folderUri: found2, created: false };
    }
    throw new Error('Could not create PhrazzyImports folder');
  }
}

/**
 * Try Downloads / saved URI without opening the system picker.
 * Returns first URI we can list, or null.
 */
export async function tryResolveZipDirectoryWithoutPrompt(
  linkedDirectoryUri: string | null,
): Promise<string | null> {
  if (Platform.OS !== 'android') {
    return null;
  }
  const candidates: string[] = [];
  if (linkedDirectoryUri) {
    candidates.push(linkedDirectoryUri);
  }
  if (!candidates.includes(ANDROID_DOWNLOADS_URI)) {
    candidates.push(ANDROID_DOWNLOADS_URI);
  }
  for (const uri of candidates) {
    try {
      await StorageAccessFramework.readDirectoryAsync(uri);
      return uri;
    } catch {
      // try next candidate
    }
  }
  return null;
}

export type EnsurePhrazzyResult =
  | { status: 'ok'; folderUri: string; created: boolean }
  | { status: 'need_permission' }
  | { status: 'skip'; reason: 'not_android' };

/**
 * Ensure we use …/PhrazzyImports when possible. No permission prompt here.
 */
export async function ensurePhrazzyImportsFolderLinked(
  currentLinkedUri: string | null,
): Promise<EnsurePhrazzyResult> {
  if (Platform.OS !== 'android') {
    return { status: 'skip', reason: 'not_android' };
  }

  if (currentLinkedUri) {
    try {
      await StorageAccessFramework.readDirectoryAsync(currentLinkedUri);
      if (isLikelyPhrazzyImportsUri(currentLinkedUri)) {
        return { status: 'ok', folderUri: currentLinkedUri, created: false };
      }
    } catch {
      // fall through to try parents
    }
  }

  const tryParents: string[] = [];
  if (currentLinkedUri) {
    tryParents.push(currentLinkedUri);
  }
  if (!currentLinkedUri || !tryParents.includes(ANDROID_DOWNLOADS_URI)) {
    tryParents.push(ANDROID_DOWNLOADS_URI);
  }

  const uniqueParents = [...new Set(tryParents)];

  for (const parentUri of uniqueParents) {
    try {
      const { folderUri, created } = await findOrCreatePhrazzyImportsInTree(parentUri);
      return { status: 'ok', folderUri, created };
    } catch {
      // try next parent
    }
  }

  return { status: 'need_permission' };
}
