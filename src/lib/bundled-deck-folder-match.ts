import { StorageAccessFramework } from 'expo-file-system/legacy';

import { safeFileBaseName } from '@/lib/zip-export';

export function zipStemFromChildUri(fileUri: string): string | null {
  try {
    const decoded = decodeURIComponent(fileUri);
    const lower = decoded.toLowerCase();
    if (!lower.endsWith('.zip')) {
      return null;
    }
    const withoutExt = decoded.slice(0, -4);
    const slash = Math.max(withoutExt.lastIndexOf('/'), withoutExt.lastIndexOf('\\'));
    const name = slash >= 0 ? withoutExt.slice(slash + 1) : withoutExt;
    return name.trim();
  } catch {
    return null;
  }
}

/** Same deck name, or SAF-style duplicate `Name (2)`. */
export function zipStemMatchesBundledDeck(stemOnDisk: string, expectedBaseName: string): boolean {
  const a = stemOnDisk.trim().toLowerCase();
  const b = expectedBaseName.trim().toLowerCase();
  return a === b || a.startsWith(`${b} (`);
}

export function isZipChildUri(uri: string): boolean {
  try {
    return decodeURIComponent(uri).toLowerCase().endsWith('.zip');
  } catch {
    return uri.toLowerCase().endsWith('.zip');
  }
}

/**
 * True if the folder already has a .zip whose stem matches `expectedBaseName` (deck title / file stem).
 */
export async function folderHasZipMatchingStem(
  parentDirectoryUri: string,
  expectedBaseName: string,
): Promise<boolean> {
  const base = safeFileBaseName(expectedBaseName);
  const entries = await StorageAccessFramework.readDirectoryAsync(parentDirectoryUri);
  for (const uri of entries) {
    if (!isZipChildUri(uri)) {
      continue;
    }
    const stem = zipStemFromChildUri(uri);
    if (stem && zipStemMatchesBundledDeck(stem, base)) {
      return true;
    }
  }
  return false;
}

/** Stem used for name comparison (no `.zip`), from a target file name like `My deck.zip`. */
export function zipStemForAssetFileName(fileName: string): string {
  const t = fileName.trim();
  const lower = t.toLowerCase();
  const without = lower.endsWith('.zip') ? t.slice(0, -4) : t;
  return safeFileBaseName(without);
}

export function safeBundledZipDisplayName(fileName: string): string {
  return `${zipStemForAssetFileName(fileName)}.zip`;
}
