import { Asset } from 'expo-asset';
import { Platform } from 'react-native';

import { BUNDLED_DECK_ZIP_ASSETS } from '@/constants/bundled-deck-zip-assets';
import {
  getImportedZipFingerprint,
  importDeckFromJsonPayload,
  setImportedZipFingerprint,
} from '@/data/db';
import { fingerprintForImportedDeck } from '@/lib/zip-auto-import';
import { parseDeckZip } from '@/lib/zip-import';

/** Stored on `decks.source_zip_uri` and `imported_zip_files.file_uri` for bundled ZIP imports when SAF is unavailable. */
export const BUNDLED_DECK_IMPORT_URI_PREFIX = 'phrazzy:bundled:';

export function bundledDeckSyntheticImportUri(fileName: string): string {
  return `${BUNDLED_DECK_IMPORT_URI_PREFIX}${fileName}`;
}

export function isBundledSyntheticImportUri(uri: string | null | undefined): boolean {
  return Boolean(uri?.startsWith(BUNDLED_DECK_IMPORT_URI_PREFIX));
}

/**
 * Android: when the linked SAF folder is readable, bundled ZIPs are copied there and imported via folder scan.
 * When there is **no** linked folder, import bundled `assets/decks` ZIPs straight into SQLite (once per synthetic URI + fingerprint).
 * Web: there is no SAF folder — always import bundled assets the same way as Android without a linked directory.
 */
export async function importBundledAssetDecksIntoDb(options: {
  /** When true, Android already scans the linked folder for ZIPs (including bundled copies). */
  androidHasLinkedZipDirectory: boolean;
}): Promise<{ imported: number; skipped: number; failed: number }> {
  const importBundledFromAssets =
    Platform.OS === 'web' ||
    (Platform.OS === 'android' && !options.androidHasLinkedZipDirectory);

  if (!importBundledFromAssets) {
    return { imported: 0, skipped: 0, failed: 0 };
  }

  if (BUNDLED_DECK_ZIP_ASSETS.length === 0) {
    return { imported: 0, skipped: 0, failed: 0 };
  }

  let imported = 0;
  let skipped = 0;
  let failed = 0;

  for (const entry of BUNDLED_DECK_ZIP_ASSETS) {
    const syntheticUri = bundledDeckSyntheticImportUri(entry.fileName);
    try {
      const asset = Asset.fromModule(entry.module);
      await asset.downloadAsync();
      const localUri = asset.localUri;
      if (!localUri) {
        failed += 1;
        continue;
      }

      const parsed = await parseDeckZip(localUri);
      const fp = fingerprintForImportedDeck(parsed);
      const previous = await getImportedZipFingerprint(syntheticUri);
      if (previous === fp) {
        skipped += 1;
        continue;
      }

      const newDeckId = await importDeckFromJsonPayload(parsed, { sourceZipUri: syntheticUri });
      if (newDeckId == null) {
        failed += 1;
        continue;
      }
      await setImportedZipFingerprint(syntheticUri, fp);
      imported += 1;
    } catch {
      failed += 1;
    }
  }

  return { imported, skipped, failed };
}
