import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import JSZip from 'jszip';
import { Platform } from 'react-native';

import type { DeckZipJson } from '@/types/deck-zip';

export function safeFileBaseName(title: string): string {
  const trimmed = title.trim() || 'deck';
  return trimmed
    .replace(/[/\\?%*:|"<>]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
}

export async function buildDeckZipBase64(payload: DeckZipJson): Promise<string> {
  const baseName = safeFileBaseName(payload.name);
  const jsonEntryName = `${baseName}.json`;
  const zip = new JSZip();
  zip.file(jsonEntryName, JSON.stringify(payload, null, 2));
  return zip.generateAsync({ type: 'base64' });
}

export async function createDeckZipAndShare(payload: DeckZipJson): Promise<void> {
  const baseName = safeFileBaseName(payload.name);
  const zipDisplayName = `${baseName} copy.zip`;

  if (Platform.OS === 'web') {
    const zip = new JSZip();
    zip.file(`${baseName}.json`, JSON.stringify(payload, null, 2));
    const blob = await zip.generateAsync({ type: 'blob' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = zipDisplayName;
    link.click();
    URL.revokeObjectURL(url);
    return;
  }

  const base64 = await buildDeckZipBase64(payload);
  if (!FileSystem.cacheDirectory) {
    throw new Error('Cache directory is not available');
  }
  const cacheName = zipDisplayName.replace(/[/\\?%*:|"<>]/g, '_');
  const targetUri = `${FileSystem.cacheDirectory}${cacheName}`;

  await FileSystem.writeAsStringAsync(targetUri, base64, { encoding: 'base64' });

  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(targetUri, {
      mimeType: 'application/zip',
      dialogTitle: 'Export deck',
    });
  }
}
