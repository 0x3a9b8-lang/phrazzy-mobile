import * as FileSystem from 'expo-file-system/legacy';
import JSZip from 'jszip';
import { Platform } from 'react-native';
import { z } from 'zod';

const importedCardSchema = z.object({
  frontText: z.string().min(1),
  backText: z.string().min(1),
  level: z.number().optional(),
  completed: z.boolean().optional(),
});

const importedDeckSchema = z.object({
  name: z.string().optional(),
  isSpacedRepetition: z.boolean().optional(),
  isTranslationEnabled: z.boolean().optional(),
  isTutorial: z.boolean().optional(),
  cards: z.array(importedCardSchema),
});

export type ImportedDeck = z.infer<typeof importedDeckSchema>;

async function loadZipFromUri(uri: string): Promise<JSZip> {
  if (Platform.OS === 'web') {
    const res = await fetch(uri);
    if (!res.ok) {
      throw new Error(`Failed to load ZIP (${res.status})`);
    }
    const buf = await res.arrayBuffer();
    return JSZip.loadAsync(buf);
  }

  const base64 = await FileSystem.readAsStringAsync(uri, {
    encoding: 'base64',
  });
  return JSZip.loadAsync(base64, { base64: true });
}

export async function parseDeckZip(uri: string): Promise<ImportedDeck> {
  const zip = await loadZipFromUri(uri);
  const jsonEntry = Object.values(zip.files).find(
    (file) => !file.dir && file.name.toLowerCase().endsWith('.json'),
  );

  if (!jsonEntry) {
    throw new Error('ZIP does not contain JSON file');
  }

  const jsonContent = await jsonEntry.async('string');
  const parsed = JSON.parse(jsonContent) as unknown;
  const result = importedDeckSchema.safeParse(parsed);

  if (!result.success) {
    throw new Error('Unsupported JSON structure in ZIP');
  }

  return result.data;
}
