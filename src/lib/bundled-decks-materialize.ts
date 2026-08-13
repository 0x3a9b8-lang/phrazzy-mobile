import { StorageAccessFramework } from 'expo-file-system/legacy';
import { Platform } from 'react-native';

import { BUNDLED_DECK_PAYLOADS, BUNDLED_DECKS_VERSION } from '@/constants/bundled-decks';
import {
  getBundledDecksMaterializedVersion,
  setBundledDecksMaterializedVersion,
} from '@/data/db';
import { folderHasZipMatchingStem } from '@/lib/bundled-deck-folder-match';
import { buildDeckZipBase64, safeFileBaseName } from '@/lib/zip-export';
import { parseDeckZip } from '@/lib/zip-import';
import type { DeckZipJson } from '@/types/deck-zip';

const MAX_ZIP_NAME_ATTEMPTS = 40;

async function writeBundledDeckZipToSaf(parentDirectoryUri: string, payload: DeckZipJson): Promise<void> {
  const base64 = await buildDeckZipBase64(payload);
  const baseName = safeFileBaseName(payload.name);
  let lastError: unknown;

  for (let n = 0; n < MAX_ZIP_NAME_ATTEMPTS; n += 1) {
    const stem = n === 0 ? baseName : `${baseName} (${n + 1})`;
    const displayName = `${stem}.zip`;
    let newFileUri: string | undefined;
    try {
      newFileUri = await StorageAccessFramework.createFileAsync(
        parentDirectoryUri,
        displayName,
        'application/zip',
      );
      await StorageAccessFramework.writeAsStringAsync(newFileUri, base64, { encoding: 'base64' });
      await parseDeckZip(newFileUri);
      return;
    } catch (error) {
      lastError = error;
      if (newFileUri) {
        await StorageAccessFramework.deleteAsync(newFileUri, { idempotent: true });
      }
    }
  }

  throw lastError instanceof Error ? lastError : new Error('Could not write bundled deck ZIP');
}

/**
 * Writes JSON-defined bundled deck ZIPs into the linked SAF folder once per {@link BUNDLED_DECKS_VERSION}.
 * Does not import into SQLite — callers should run `autoImportDeckZipsFromDirectory` after this.
 */
export async function maybeMaterializeBundledDeckZips(linkedFolderUri: string): Promise<void> {
  if (Platform.OS !== 'android') {
    return;
  }

  const stored = await getBundledDecksMaterializedVersion();
  if (stored >= BUNDLED_DECKS_VERSION) {
    return;
  }

  if (BUNDLED_DECK_PAYLOADS.length === 0) {
    try {
      await setBundledDecksMaterializedVersion(BUNDLED_DECKS_VERSION);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      console.warn('[BundledDecks] Could not persist materialized version:', message);
    }
    return;
  }

  try {
    for (const payload of BUNDLED_DECK_PAYLOADS) {
      if (await folderHasZipMatchingStem(linkedFolderUri, payload.name)) {
        continue;
      }
      await writeBundledDeckZipToSaf(linkedFolderUri, payload);
    }
    await setBundledDecksMaterializedVersion(BUNDLED_DECKS_VERSION);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.warn('[BundledDecks] Materialize failed (import will continue):', message);
  }
}
