import { Asset } from 'expo-asset';
import * as FileSystem from 'expo-file-system/legacy';
import { StorageAccessFramework } from 'expo-file-system/legacy';
import { Platform } from 'react-native';

import { BUNDLED_DECK_ZIP_ASSETS } from '@/constants/bundled-deck-zip-assets';
import {
  folderHasZipMatchingStem,
  safeBundledZipDisplayName,
  zipStemForAssetFileName,
} from '@/lib/bundled-deck-folder-match';
import { parseDeckZip } from '@/lib/zip-import';

/**
 * Copy bundled `assets/decks` ZIPs into the linked SAF folder. Skips when a ZIP with the same deck name
 * already exists (same rules as {@link folderHasZipMatchingStem}).
 */
export async function copyBundledAssetDecksToSaf(linkedFolderUri: string): Promise<void> {
  if (Platform.OS !== 'android' || BUNDLED_DECK_ZIP_ASSETS.length === 0) {
    return;
  }

  for (const entry of BUNDLED_DECK_ZIP_ASSETS) {
    const stem = zipStemForAssetFileName(entry.fileName);
    const displayName = safeBundledZipDisplayName(entry.fileName);

    try {
      if (await folderHasZipMatchingStem(linkedFolderUri, stem)) {
        continue;
      }

      const asset = Asset.fromModule(entry.module);
      await asset.downloadAsync();
      const localUri = asset.localUri;
      if (!localUri) {
        continue;
      }

      const base64 = await FileSystem.readAsStringAsync(localUri, { encoding: 'base64' });

      const newFileUri = await StorageAccessFramework.createFileAsync(
        linkedFolderUri,
        displayName,
        'application/zip',
      );
      try {
        await StorageAccessFramework.writeAsStringAsync(newFileUri, base64, { encoding: 'base64' });
        await parseDeckZip(newFileUri);
      } catch {
        await StorageAccessFramework.deleteAsync(newFileUri, { idempotent: true });
        console.warn('[BundledDecks] Bundled asset ZIP failed validation after copy:', entry.fileName);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      console.warn('[BundledDecks] Asset copy skipped or failed:', entry.fileName, message);
    }
  }
}
