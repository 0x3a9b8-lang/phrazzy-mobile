import {
  findDeckIdsWithNullSourceZip,
  listImportedZipFileRows,
  trySetDeckSourceZipUriIfUnset,
} from '@/data/db';
import { fingerprintForImportedDeck } from '@/lib/zip-auto-import';
import type { ImportedDeck } from '@/lib/zip-import';
import { parseDeckZip } from '@/lib/zip-import';

function importableCardCount(deck: ImportedDeck): number {
  return deck.cards.filter((item) => item.frontText?.trim() && item.backText?.trim()).length;
}

/**
 * Restores `decks.source_zip_uri` using `imported_zip_files` when the column was empty
 * (e.g. decks created before the column existed). Matches ZIP → deck by fingerprint, title, and card count.
 */
export async function backfillMissingDeckSourceZipUris(): Promise<number> {
  const rows = await listImportedZipFileRows();
  let updated = 0;

  for (const row of rows) {
    try {
      const parsed = await parseDeckZip(row.fileUri);
      if (fingerprintForImportedDeck(parsed) !== row.fingerprint) {
        continue;
      }
      const deckTitle = parsed.name?.trim() || 'Imported deck';
      const nCards = importableCardCount(parsed);
      const candidateIds = await findDeckIdsWithNullSourceZip(deckTitle, nCards);
      if (candidateIds.length === 0) {
        continue;
      }
      const changes = await trySetDeckSourceZipUriIfUnset(candidateIds[0], row.fileUri);
      if (changes > 0) {
        updated += 1;
      }
    } catch {
      // Missing permission, moved file, or invalid ZIP — skip
    }
  }

  return updated;
}
