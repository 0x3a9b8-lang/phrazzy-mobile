import { StorageAccessFramework } from 'expo-file-system/legacy';

import { isZipUri } from '@/lib/zip-auto-import';
import { parseDeckZip } from '@/lib/zip-import';

export type FolderZipOption = { uri: string; label: string };

/** Normalizes SAF/content URIs so the same file compares equal despite encoding differences. */
export function normalizeSafUriForCompare(uri: string): string {
  const trimmed = uri.trim();
  try {
    return decodeURIComponent(trimmed).replace(/\/+$/, '').toLowerCase();
  } catch {
    return trimmed.replace(/\/+$/, '').toLowerCase();
  }
}

function buildLinkedUriKeySet(linkedUris: Iterable<string>): Set<string> {
  const keys = new Set<string>();
  for (const u of linkedUris) {
    if (!u) {
      continue;
    }
    keys.add(u);
    keys.add(u.trim());
    keys.add(normalizeSafUriForCompare(u));
    try {
      keys.add(decodeURIComponent(u.trim()).replace(/\/+$/, '').toLowerCase());
    } catch {
      // ignore
    }
  }
  return keys;
}

function uriMatchesLinked(uri: string, linkedKeys: Set<string>): boolean {
  if (linkedKeys.has(uri)) {
    return true;
  }
  if (linkedKeys.has(uri.trim())) {
    return true;
  }
  if (linkedKeys.has(normalizeSafUriForCompare(uri))) {
    return true;
  }
  try {
    if (linkedKeys.has(decodeURIComponent(uri.trim()).replace(/\/+$/, '').toLowerCase())) {
      return true;
    }
  } catch {
    // ignore
  }
  return false;
}

/** ZIPs in the linked folder that are not linked to any deck on the main list (URI match is normalized). */
export async function listFolderZipsNotInApp(
  directoryUri: string,
  linkedUris: Iterable<string>,
): Promise<FolderZipOption[]> {
  const linkedKeys = buildLinkedUriKeySet(linkedUris);
  const files = await StorageAccessFramework.readDirectoryAsync(directoryUri);
  const out: FolderZipOption[] = [];

  for (const uri of files) {
    if (!isZipUri(uri) || uriMatchesLinked(uri, linkedKeys)) {
      continue;
    }
    try {
      const deck = await parseDeckZip(uri);
      const name = deck.name?.trim() || 'Imported deck';
      const hasCards = deck.cards.some((c) => c.frontText?.trim() && c.backText?.trim());
      if (!hasCards) {
        continue;
      }
      out.push({ uri, label: name });
    } catch {
      // invalid zip — skip
    }
  }

  return out.sort((a, b) => a.label.localeCompare(b.label));
}
