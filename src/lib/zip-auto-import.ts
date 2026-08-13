import { StorageAccessFramework } from 'expo-file-system/legacy';
import { Platform } from 'react-native';

import {
  getImportedZipFingerprint,
  getSuppressedZipUris,
  importDeckFromJsonPayload,
  setImportedZipFingerprint,
} from '@/data/db';
import { maybeMaterializeBundledDeckZips } from '@/lib/bundled-decks-materialize';
import { copyBundledAssetDecksToSaf } from '@/lib/copy-bundled-asset-decks';
import type { ImportedDeck } from '@/lib/zip-import';
import { parseDeckZip } from '@/lib/zip-import';

export type ZipAutoImportSummary = {
  imported: number;
  skipped: number;
  failed: number;
};

export const ANDROID_MY_FILES_ROOT_URI = 'content://com.android.externalstorage.documents/tree/primary%3A';
export const ANDROID_DOWNLOADS_URI =
  'content://com.android.externalstorage.documents/tree/primary%3ADownloads';

function hashString(input: string): string {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16);
}

/** Same fingerprint as used when skipping unchanged ZIPs during folder sync. */
export function fingerprintForImportedDeck(deck: ImportedDeck): string {
  return hashString(JSON.stringify(deck));
}

export function isZipUri(uri: string): boolean {
  try {
    const decoded = decodeURIComponent(uri).toLowerCase();
    return decoded.endsWith('.zip');
  } catch {
    return uri.toLowerCase().endsWith('.zip');
  }
}

export async function requestZipImportDirectoryPermission(initialUri?: string): Promise<string | null> {
  if (Platform.OS !== 'android') {
    return null;
  }

  // console.log('[ZipAutoImport] Requesting directory permission:', {
  //   initialUri: initialUri ?? ANDROID_DOWNLOADS_URI,
  // });
  const permission = await StorageAccessFramework.requestDirectoryPermissionsAsync(
    initialUri ?? ANDROID_DOWNLOADS_URI,
  );
  // console.log('[ZipAutoImport] Directory permission response:', permission);
  if (!permission.granted) {
    return null;
  }
  return permission.directoryUri;
}

export async function resolveZipDirectoryUri(linkedDirectoryUri: string | null): Promise<string | null> {
  if (Platform.OS !== 'android') {
    return null;
  }

  const candidateUri = linkedDirectoryUri ?? ANDROID_DOWNLOADS_URI;
  try {
    await StorageAccessFramework.readDirectoryAsync(candidateUri);
    // console.log('[ZipAutoImport] Using readable directory without prompt:', { candidateUri });
    return candidateUri;
  } catch {
    // Directory not readable without SAF grant — fall through to permission request.
  }

  return requestZipImportDirectoryPermission(candidateUri);
}

export async function autoImportDeckZipsFromDirectory(directoryUri: string): Promise<ZipAutoImportSummary> {
  if (Platform.OS !== 'android') {
    return { imported: 0, skipped: 0, failed: 0 };
  }

  await maybeMaterializeBundledDeckZips(directoryUri);
  await copyBundledAssetDecksToSaf(directoryUri);

  // console.log('[ZipAutoImport] Scan started:', { directoryUri });
  const files = await StorageAccessFramework.readDirectoryAsync(directoryUri);
  const zipUris = files.filter(isZipUri);
  // console.log('[ZipAutoImport] Directory entries:', {
  //   directoryUri,
  //   totalEntries: files.length,
  //   zipEntries: zipUris.length,
  //   files,
  // });
  let imported = 0;
  let skipped = 0;
  let failed = 0;

  const suppressed = new Set(await getSuppressedZipUris());

  for (const fileUri of zipUris) {
    try {
      if (suppressed.has(fileUri)) {
        // console.log('[ZipAutoImport] Skipped suppressed (removed from app, file kept):', { fileUri });
        skipped += 1;
        continue;
      }

      const deck = await parseDeckZip(fileUri);
      const fingerprint = fingerprintForImportedDeck(deck);
      const previousFingerprint = await getImportedZipFingerprint(fileUri);

      if (previousFingerprint === fingerprint) {
        // console.log('[ZipAutoImport] Skipped unchanged ZIP:', { fileUri });
        skipped += 1;
        continue;
      }

      const newDeckId = await importDeckFromJsonPayload(deck, { sourceZipUri: fileUri });
      if (newDeckId == null) {
        failed += 1;
        continue;
      }
      await setImportedZipFingerprint(fileUri, fingerprint);
      // console.log('[ZipAutoImport] Imported ZIP:', {
      //   fileUri,
      //   deckName: deck.name ?? 'Imported deck',
      //   cards: deck.cards.length,
      // });
      imported += 1;
    } catch {
      failed += 1;
    }
  }

  // console.log('[ZipAutoImport] Scan finished:', { directoryUri, imported, skipped, failed });
  return { imported, skipped, failed };
}
