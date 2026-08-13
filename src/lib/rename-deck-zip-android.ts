import { StorageAccessFramework } from 'expo-file-system/legacy';

import { fingerprintForImportedDeck } from '@/lib/zip-auto-import';
import { buildDeckZipBase64, safeFileBaseName } from '@/lib/zip-export';
import { parseDeckZip } from '@/lib/zip-import';
import type { DeckZipJson } from '@/types/deck-zip';

const MAX_ZIP_NAME_ATTEMPTS = 40;

/**
 * Creates a new ZIP in the linked folder (empty deck or full payload). Tries unique display names on conflict.
 */
export async function createDeckZipInLinkedFolder(options: {
  parentDirectoryUri: string;
  payload: DeckZipJson;
}): Promise<{ newFileUri: string; fingerprint: string }> {
  const { parentDirectoryUri, payload } = options;
  const base64 = await buildDeckZipBase64(payload);
  const baseName = safeFileBaseName(payload.name);
  let lastError: unknown;

  for (let n = 0; n < MAX_ZIP_NAME_ATTEMPTS; n += 1) {
    const displayName = n === 0 ? baseName : `${baseName} (${n + 1})`;
    let newFileUri: string | undefined;
    try {
      newFileUri = await StorageAccessFramework.createFileAsync(
        parentDirectoryUri,
        displayName,
        'application/zip',
      );
      await StorageAccessFramework.writeAsStringAsync(newFileUri, base64, { encoding: 'base64' });
      const parsed = await parseDeckZip(newFileUri);
      return { newFileUri, fingerprint: fingerprintForImportedDeck(parsed) };
    } catch (error) {
      lastError = error;
      if (newFileUri) {
        await StorageAccessFramework.deleteAsync(newFileUri, { idempotent: true });
      }
    }
  }

  throw lastError instanceof Error ? lastError : new Error('Could not create ZIP in the linked folder');
}

/** Overwrites an existing linked ZIP with a new payload (e.g. after adding cards). */
export async function rewriteLinkedDeckZip(options: {
  fileUri: string;
  payload: DeckZipJson;
}): Promise<{ fingerprint: string }> {
  const { fileUri, payload } = options;
  const base64 = await buildDeckZipBase64(payload);
  await StorageAccessFramework.writeAsStringAsync(fileUri, base64, { encoding: 'base64' });
  const parsed = await parseDeckZip(fileUri);
  return { fingerprint: fingerprintForImportedDeck(parsed) };
}

/**
 * Writes a new ZIP (Phrazzy JSON inside), deletes the old SAF file, returns the new URI and fingerprint for `imported_zip_files`.
 */
export async function renameDeckZipInLinkedFolder(options: {
  oldFileUri: string;
  parentDirectoryUri: string;
  payload: DeckZipJson;
}): Promise<{ newFileUri: string; fingerprint: string }> {
  const { oldFileUri, parentDirectoryUri, payload } = options;
  const base64 = await buildDeckZipBase64(payload);
  const displayName = safeFileBaseName(payload.name);

  const newFileUri = await StorageAccessFramework.createFileAsync(
    parentDirectoryUri,
    displayName,
    'application/zip',
  );

  try {
    await StorageAccessFramework.writeAsStringAsync(newFileUri, base64, { encoding: 'base64' });
    await StorageAccessFramework.deleteAsync(oldFileUri, { idempotent: true });
    const parsed = await parseDeckZip(newFileUri);
    return { newFileUri, fingerprint: fingerprintForImportedDeck(parsed) };
  } catch (error) {
    await StorageAccessFramework.deleteAsync(newFileUri, { idempotent: true });
    throw error;
  }
}
