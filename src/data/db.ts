import * as SQLite from 'expo-sqlite';
import type { SQLiteDatabase } from 'expo-sqlite';
import { Platform } from 'react-native';

import type { DeckZipJson } from '@/types/deck-zip';
import type { Card, Deck, ReviewGrade } from '@/types/models';

const DB_FILE_NAME = 'flashcards.db';

/** Web: `openDatabaseSync` times out during early module load; async open avoids worker deadlock. */
let nativeDb: SQLiteDatabase | null = null;
let webDbPromise: Promise<SQLiteDatabase> | null = null;

async function getDb(): Promise<SQLiteDatabase> {
  if (Platform.OS === 'web') {
    if (!webDbPromise) {
      webDbPromise = SQLite.openDatabaseAsync(DB_FILE_NAME);
    }
    return webDbPromise;
  }
  if (!nativeDb) {
    nativeDb = SQLite.openDatabaseSync(DB_FILE_NAME);
  }
  return nativeDb;
}
const HIDE_PREVIOUS_CARD_ON_EXPAND_KEY = 'review.hidePreviousCardOnExpand';
const REVIEW_FACES_SWAPPED_KEY = 'review.facesSwapped';
const ZIP_AUTO_IMPORT_DIRECTORY_URI_KEY = 'zipAutoImport.directoryUri';
const DELETE_ALSO_REMOVE_LINKED_ZIP_KEY = 'deck.deleteAlsoRemoveLinkedZip';
const SUPPRESSED_ZIP_URIS_KEY = 'zipImport.suppressedUris';
const BUNDLED_DECKS_MATERIALIZED_VERSION_KEY = 'bundledDecks.materializedVersion';
const DECK_DEDUPE_APP_FINGERPRINT_KEY = 'maintenance.deckDedupeAppFingerprint';

const PLAYBACK_ALLOWED_SECONDS = [1, 3, 5, 10, 20, 30] as const;

export type DeckPlaybackCheckpoint = {
  cardIndex: number;
  phase: 'first' | 'second';
  secondsPerPhase: number;
};

function deckPlaybackStorageKey(deckId: number, facesSwapped: boolean): string {
  return `playback.deck.${deckId}.${facesSwapped ? 'swapped' : 'normal'}`;
}

function mapDeck(row: {
  id: number;
  title: string;
  created_at: string;
  source_zip_uri: string | null;
  card_count: number;
}): Deck {
  return {
    id: row.id,
    title: row.title,
    createdAt: row.created_at,
    sourceZipUri: row.source_zip_uri ?? null,
    cardCount: row.card_count,
  };
}

async function ensureDecksSortOrderColumn(): Promise<void> {
  const cols = await (await getDb()).getAllAsync<{ name: string }>('PRAGMA table_info(decks)');
  if (!cols.some((c) => c.name === 'sort_order')) {
    await (await getDb()).execAsync('ALTER TABLE decks ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0');
  }
  const dup = await (await getDb()).getFirstAsync<{ one: number }>(
    `SELECT 1 AS one FROM decks GROUP BY sort_order HAVING COUNT(*) > 1 LIMIT 1`,
  );
  if (!dup) {
    return;
  }
  const ids = await (await getDb()).getAllAsync<{ id: number }>(
    'SELECT id FROM decks ORDER BY created_at DESC, id DESC',
  );
  for (let i = 0; i < ids.length; i += 1) {
    await (await getDb()).runAsync('UPDATE decks SET sort_order = ? WHERE id = ?', i, ids[i]!.id);
  }
}

async function ensureDecksSourceZipColumn(): Promise<void> {
  const cols = await (await getDb()).getAllAsync<{ name: string }>('PRAGMA table_info(decks)');
  if (!cols.some((c) => c.name === 'source_zip_uri')) {
    await (await getDb()).execAsync('ALTER TABLE decks ADD COLUMN source_zip_uri TEXT');
  }
}

function mapCard(
  row: {
    id: number;
    deck_id: number;
    front: string;
    back: string;
    ease_factor: number;
    interval_days: number;
    due_at: string;
    created_at: string;
  },
): Card {
  return {
    id: row.id,
    deckId: row.deck_id,
    front: row.front,
    back: row.back,
    easeFactor: row.ease_factor,
    intervalDays: row.interval_days,
    dueAt: row.due_at,
    createdAt: row.created_at,
  };
}

function computeNextInterval(previousInterval: number, grade: ReviewGrade): number {
  if (grade <= 2) {
    return 1;
  }
  if (grade === 3) {
    return Math.max(2, Math.round(previousInterval * 1.6));
  }
  if (grade === 4) {
    return Math.max(3, Math.round(previousInterval * 2));
  }
  return Math.max(4, Math.round(previousInterval * 2.5));
}

/** Single-flight schema setup so parallel callers (tabs mounting before `initDb` finishes) never race SQLite. */
let schemaInitialized: Promise<void> | null = null;

async function ensureSchemaInitialized(): Promise<void> {
  if (schemaInitialized === null) {
    schemaInitialized = (async () => {
      await (await getDb()).execAsync(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS decks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      sort_order INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS cards (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      deck_id INTEGER NOT NULL,
      front TEXT NOT NULL,
      back TEXT NOT NULL,
      ease_factor REAL NOT NULL DEFAULT 2.5,
      interval_days INTEGER NOT NULL DEFAULT 0,
      due_at TEXT NOT NULL DEFAULT (datetime('now')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY(deck_id) REFERENCES decks(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS review_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      card_id INTEGER NOT NULL,
      grade INTEGER NOT NULL,
      reviewed_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY(card_id) REFERENCES cards(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY NOT NULL,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS imported_zip_files (
      file_uri TEXT PRIMARY KEY NOT NULL,
      fingerprint TEXT NOT NULL,
      imported_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_cards_deck_id ON cards(deck_id);
    CREATE INDEX IF NOT EXISTS idx_cards_due_at ON cards(due_at);
  `);
      await ensureDecksSourceZipColumn();
      await ensureDecksSortOrderColumn();
    })();
  }
  await schemaInitialized;
}

export async function initDb(): Promise<void> {
  await ensureSchemaInitialized();
}

export async function getDeckPlaybackCheckpoint(
  deckId: number,
  facesSwapped: boolean,
  cardCount: number,
): Promise<DeckPlaybackCheckpoint | null> {
  await ensureSchemaInitialized();
  if (cardCount <= 0) {
    return null;
  }
  const row = await (await getDb()).getFirstAsync<{ value: string }>('SELECT value FROM app_settings WHERE key = ?', [
    deckPlaybackStorageKey(deckId, facesSwapped),
  ]);
  if (!row?.value?.trim()) {
    return null;
  }
  try {
    const raw = JSON.parse(row.value) as Record<string, unknown>;
    const cardIndexRaw = typeof raw.cardIndex === 'number' ? raw.cardIndex : Number(raw.cardIndex);
    const phase = raw.phase === 'first' || raw.phase === 'second' ? raw.phase : null;
    const secRaw =
      typeof raw.secondsPerPhase === 'number' ? raw.secondsPerPhase : Number(raw.secondsPerPhase);
    if (!Number.isFinite(cardIndexRaw) || phase == null || !Number.isFinite(secRaw)) {
      return null;
    }
    const clamped = Math.max(0, Math.min(Math.floor(cardIndexRaw), cardCount - 1));
    const secondsPerPhase = PLAYBACK_ALLOWED_SECONDS.includes(secRaw as (typeof PLAYBACK_ALLOWED_SECONDS)[number])
      ? secRaw
      : 5;
    return { cardIndex: clamped, phase, secondsPerPhase };
  } catch {
    return null;
  }
}

export async function setDeckPlaybackCheckpoint(
  deckId: number,
  facesSwapped: boolean,
  checkpoint: DeckPlaybackCheckpoint,
): Promise<void> {
  await ensureSchemaInitialized();
  await (await getDb()).runAsync(
    `INSERT INTO app_settings (key, value)
     VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    deckPlaybackStorageKey(deckId, facesSwapped),
    JSON.stringify(checkpoint),
  );
}

export async function clearDeckPlaybackCheckpoint(deckId: number, facesSwapped: boolean): Promise<void> {
  await ensureSchemaInitialized();
  await (await getDb()).runAsync('DELETE FROM app_settings WHERE key = ?', deckPlaybackStorageKey(deckId, facesSwapped));
}

export async function getHidePreviousCardOnExpandPreference(): Promise<boolean> {
  await ensureSchemaInitialized();
  const row = await (await getDb()).getFirstAsync<{ value: string }>('SELECT value FROM app_settings WHERE key = ?', [
    HIDE_PREVIOUS_CARD_ON_EXPAND_KEY,
  ]);
  if (!row) {
    return false;
  }
  return row.value === 'true';
}

export async function setHidePreviousCardOnExpandPreference(value: boolean): Promise<void> {
  await ensureSchemaInitialized();
  await (await getDb()).runAsync(
    `INSERT INTO app_settings (key, value)
     VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    HIDE_PREVIOUS_CARD_ON_EXPAND_KEY,
    value ? 'true' : 'false',
  );
}

export async function getReviewFacesSwappedPreference(): Promise<boolean> {
  await ensureSchemaInitialized();
  const row = await (await getDb()).getFirstAsync<{ value: string }>('SELECT value FROM app_settings WHERE key = ?', [
    REVIEW_FACES_SWAPPED_KEY,
  ]);
  if (!row) {
    return false;
  }
  return row.value === 'true';
}

export async function setReviewFacesSwappedPreference(value: boolean): Promise<void> {
  await ensureSchemaInitialized();
  await (await getDb()).runAsync(
    `INSERT INTO app_settings (key, value)
     VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    REVIEW_FACES_SWAPPED_KEY,
    value ? 'true' : 'false',
  );
}

export async function getZipAutoImportDirectoryUri(): Promise<string | null> {
  await ensureSchemaInitialized();
  const row = await (await getDb()).getFirstAsync<{ value: string }>('SELECT value FROM app_settings WHERE key = ?', [
    ZIP_AUTO_IMPORT_DIRECTORY_URI_KEY,
  ]);
  return row?.value ?? null;
}

export async function setZipAutoImportDirectoryUri(uri: string | null): Promise<void> {
  await ensureSchemaInitialized();
  if (!uri) {
    await (await getDb()).runAsync('DELETE FROM app_settings WHERE key = ?', ZIP_AUTO_IMPORT_DIRECTORY_URI_KEY);
    return;
  }

  await (await getDb()).runAsync(
    `INSERT INTO app_settings (key, value)
     VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    ZIP_AUTO_IMPORT_DIRECTORY_URI_KEY,
    uri,
  );
}

export async function getDeleteAlsoRemoveLinkedZip(): Promise<boolean> {
  await ensureSchemaInitialized();
  const row = await (await getDb()).getFirstAsync<{ value: string }>('SELECT value FROM app_settings WHERE key = ?', [
    DELETE_ALSO_REMOVE_LINKED_ZIP_KEY,
  ]);
  return row?.value === 'true';
}

export async function setDeleteAlsoRemoveLinkedZip(value: boolean): Promise<void> {
  await ensureSchemaInitialized();
  await (await getDb()).runAsync(
    `INSERT INTO app_settings (key, value)
     VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    DELETE_ALSO_REMOVE_LINKED_ZIP_KEY,
    value ? 'true' : 'false',
  );
}

export async function getBundledDecksMaterializedVersion(): Promise<number> {
  await ensureSchemaInitialized();
  const row = await (await getDb()).getFirstAsync<{ value: string }>(
    'SELECT value FROM app_settings WHERE key = ?',
    BUNDLED_DECKS_MATERIALIZED_VERSION_KEY,
  );
  if (!row?.value) {
    return 0;
  }
  const n = Number.parseInt(row.value, 10);
  return Number.isFinite(n) ? n : 0;
}

export async function setBundledDecksMaterializedVersion(version: number): Promise<void> {
  await ensureSchemaInitialized();
  await (await getDb()).runAsync(
    `INSERT INTO app_settings (key, value)
     VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    BUNDLED_DECKS_MATERIALIZED_VERSION_KEY,
    String(version),
  );
}

export async function getSuppressedZipUris(): Promise<string[]> {
  await ensureSchemaInitialized();
  const row = await (await getDb()).getFirstAsync<{ value: string }>('SELECT value FROM app_settings WHERE key = ?', [
    SUPPRESSED_ZIP_URIS_KEY,
  ]);
  if (!row?.value) {
    return [];
  }
  try {
    const parsed = JSON.parse(row.value) as unknown;
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export async function setSuppressedZipUris(uris: string[]): Promise<void> {
  await ensureSchemaInitialized();
  await (await getDb()).runAsync(
    `INSERT INTO app_settings (key, value)
     VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    SUPPRESSED_ZIP_URIS_KEY,
    JSON.stringify(uris),
  );
}

export async function addSuppressedZipUri(uri: string): Promise<void> {
  await ensureSchemaInitialized();
  const cur = await getSuppressedZipUris();
  if (!cur.includes(uri)) {
    cur.push(uri);
    await setSuppressedZipUris(cur);
  }
}

export async function removeSuppressedZipUri(uri: string): Promise<void> {
  await ensureSchemaInitialized();
  const cur = await getSuppressedZipUris();
  await setSuppressedZipUris(cur.filter((u) => u !== uri));
}

export async function deleteImportedZipRow(fileUri: string): Promise<void> {
  await ensureSchemaInitialized();
  await (await getDb()).runAsync('DELETE FROM imported_zip_files WHERE file_uri = ?', fileUri);
}

export async function getImportedZipFingerprint(fileUri: string): Promise<string | null> {
  await ensureSchemaInitialized();
  const row = await (await getDb()).getFirstAsync<{ fingerprint: string }>(
    'SELECT fingerprint FROM imported_zip_files WHERE file_uri = ?',
    [fileUri],
  );
  return row?.fingerprint ?? null;
}

export async function setImportedZipFingerprint(fileUri: string, fingerprint: string): Promise<void> {
  await ensureSchemaInitialized();
  await (await getDb()).runAsync(
    `INSERT INTO imported_zip_files (file_uri, fingerprint)
     VALUES (?, ?)
     ON CONFLICT(file_uri) DO UPDATE SET
       fingerprint = excluded.fingerprint,
       imported_at = datetime('now')`,
    fileUri,
    fingerprint,
  );
}

export async function updateImportedZipFingerprint(fileUri: string, fingerprint: string): Promise<void> {
  await ensureSchemaInitialized();
  await (await getDb()).runAsync(
    `UPDATE imported_zip_files SET fingerprint = ?, imported_at = datetime('now') WHERE file_uri = ?`,
    fingerprint,
    fileUri,
  );
}

export async function getDecks(): Promise<Deck[]> {
  await ensureSchemaInitialized();
  const rows = await (await getDb()).getAllAsync<{
    id: number;
    title: string;
    created_at: string;
    source_zip_uri: string | null;
    card_count: number;
  }>(
    `SELECT d.id, d.title, d.created_at, d.source_zip_uri,
            (SELECT COUNT(*) FROM cards c WHERE c.deck_id = d.id) AS card_count
     FROM decks d
     ORDER BY d.sort_order ASC, d.id ASC`,
  );
  return rows.map(mapDeck);
}

export async function anyDeckMissingSourceZipUri(): Promise<boolean> {
  await ensureSchemaInitialized();
  const row = await (await getDb()).getFirstAsync<{ one: number }>(
    `SELECT 1 AS one FROM decks
     WHERE source_zip_uri IS NULL OR TRIM(COALESCE(source_zip_uri, '')) = ''
     LIMIT 1`,
  );
  return row != null;
}

export async function listImportedZipFileRows(): Promise<
  { fileUri: string; fingerprint: string; importedAt: string }[]
> {
  await ensureSchemaInitialized();
  const rows = await (await getDb()).getAllAsync<{
    file_uri: string;
    fingerprint: string;
    imported_at: string;
  }>('SELECT file_uri, fingerprint, imported_at FROM imported_zip_files ORDER BY imported_at ASC');
  return rows.map((r) => ({
    fileUri: r.file_uri,
    fingerprint: r.fingerprint,
    importedAt: r.imported_at,
  }));
}

export async function findDeckIdsWithNullSourceZip(title: string, cardCount: number): Promise<number[]> {
  await ensureSchemaInitialized();
  const t = title.trim();
  const rows = await (await getDb()).getAllAsync<{ id: number }>(
    `SELECT d.id FROM decks d
     WHERE (d.source_zip_uri IS NULL OR TRIM(COALESCE(d.source_zip_uri, '')) = '')
     AND LOWER(TRIM(d.title)) = LOWER(?)
     AND (SELECT COUNT(*) FROM cards c WHERE c.deck_id = d.id) = ?
     ORDER BY d.created_at ASC`,
    t,
    cardCount,
  );
  return rows.map((r) => r.id);
}

/** Returns number of rows updated (0 if deck already had a URI). */
export async function trySetDeckSourceZipUriIfUnset(deckId: number, zipUri: string): Promise<number> {
  await ensureSchemaInitialized();
  const result = await (await getDb()).runAsync(
    `UPDATE decks SET source_zip_uri = ?
     WHERE id = ?
     AND (source_zip_uri IS NULL OR TRIM(COALESCE(source_zip_uri, '')) = '')`,
    zipUri,
    deckId,
  );
  return result.changes;
}

/** True if another deck already uses this title (trimmed, case-insensitive). */
export async function isDeckTitleTaken(title: string, excludeDeckId?: number): Promise<boolean> {
  await ensureSchemaInitialized();
  const t = title.trim();
  if (!t) {
    return false;
  }
  const key = t.toLowerCase();
  if (excludeDeckId != null) {
    const row = await (await getDb()).getFirstAsync<{ id: number }>(
      'SELECT id FROM decks WHERE LOWER(TRIM(title)) = ? AND id != ?',
      key,
      excludeDeckId,
    );
    return row != null;
  }
  const row = await (await getDb()).getFirstAsync<{ id: number }>(
    'SELECT id FROM decks WHERE LOWER(TRIM(title)) = ? LIMIT 1',
    key,
  );
  return row != null;
}

export async function setDecksManualSortOrder(deckIdsInOrder: number[]): Promise<void> {
  await ensureSchemaInitialized();
  await (await getDb()).withTransactionAsync(async () => {
    for (let i = 0; i < deckIdsInOrder.length; i += 1) {
      await (await getDb()).runAsync('UPDATE decks SET sort_order = ? WHERE id = ?', i, deckIdsInOrder[i]!);
    }
  });
}

export async function createDeck(title: string): Promise<number> {
  await ensureSchemaInitialized();
  const result = await (await getDb()).runAsync(
    `INSERT INTO decks (title, sort_order) VALUES (?, COALESCE((SELECT MAX(sort_order) FROM decks), -1) + 1)`,
    title.trim(),
  );
  return Number(result.lastInsertRowId);
}

export async function deleteDeckById(deckId: number): Promise<void> {
  await ensureSchemaInitialized();
  await (await getDb()).withTransactionAsync(async () => {
    await (await getDb()).runAsync('DELETE FROM cards WHERE deck_id = ?', deckId);
    await (await getDb()).runAsync('DELETE FROM decks WHERE id = ?', deckId);
  });
}

/** Link a deck row to a ZIP written into the linked import folder (new deck flow). */
export async function attachDeckSourceZip(deckId: number, zipUri: string, fingerprint: string): Promise<void> {
  await ensureSchemaInitialized();
  await (await getDb()).withTransactionAsync(async () => {
    await (await getDb()).runAsync('UPDATE decks SET source_zip_uri = ? WHERE id = ?', zipUri, deckId);
    await (await getDb()).runAsync(
      `INSERT INTO imported_zip_files (file_uri, fingerprint)
       VALUES (?, ?)
       ON CONFLICT(file_uri) DO UPDATE SET
         fingerprint = excluded.fingerprint,
         imported_at = datetime('now')`,
      zipUri,
      fingerprint,
    );
  });
}

export async function updateDeckTitle(deckId: number, title: string): Promise<void> {
  await ensureSchemaInitialized();
  await (await getDb()).runAsync('UPDATE decks SET title = ? WHERE id = ?', title.trim(), deckId);
}

/** After creating a new ZIP in the linked folder and deleting the old one. */
export async function completeDeckRenameWithZipFile(
  deckId: number,
  title: string,
  newZipUri: string,
  oldZipUri: string,
  newFingerprint: string,
): Promise<void> {
  await ensureSchemaInitialized();
  await (await getDb()).withTransactionAsync(async () => {
    await (await getDb()).runAsync('UPDATE decks SET title = ?, source_zip_uri = ? WHERE id = ?', title.trim(), newZipUri, deckId);
    await (await getDb()).runAsync('DELETE FROM imported_zip_files WHERE file_uri = ?', oldZipUri);
    await (await getDb()).runAsync(
      `INSERT INTO imported_zip_files (file_uri, fingerprint)
       VALUES (?, ?)
       ON CONFLICT(file_uri) DO UPDATE SET
         fingerprint = excluded.fingerprint,
         imported_at = datetime('now')`,
      newZipUri,
      newFingerprint,
    );
  });
}

export async function getDeckById(deckId: number): Promise<Deck | null> {
  await ensureSchemaInitialized();
  const row = await (await getDb()).getFirstAsync<{
    id: number;
    title: string;
    created_at: string;
    source_zip_uri: string | null;
    card_count: number;
  }>(
    `SELECT d.id, d.title, d.created_at, d.source_zip_uri,
            (SELECT COUNT(*) FROM cards c WHERE c.deck_id = d.id) AS card_count
     FROM decks d
     WHERE d.id = ?`,
    deckId,
  );
  return row ? mapDeck(row) : null;
}

export async function getCardsByDeck(deckId: number): Promise<Card[]> {
  await ensureSchemaInitialized();
  const rows = await (await getDb()).getAllAsync<{
    id: number;
    deck_id: number;
    front: string;
    back: string;
    ease_factor: number;
    interval_days: number;
    due_at: string;
    created_at: string;
  }>(
    `SELECT id, deck_id, front, back, ease_factor, interval_days, due_at, created_at
     FROM cards
     WHERE deck_id = ?
     ORDER BY created_at DESC`,
    deckId,
  );
  return rows.map(mapCard);
}

export async function createCard(deckId: number, front: string, back: string): Promise<void> {
  await ensureSchemaInitialized();
  await (await getDb()).runAsync(
    `INSERT INTO cards (deck_id, front, back, ease_factor, interval_days, due_at)
     VALUES (?, ?, ?, 2.5, 0, datetime('now'))`,
    deckId,
    front.trim(),
    back.trim(),
  );
}

/** Returns SQLite rows changed (0 if no matching card). */
export async function updateCardText(
  cardId: number,
  deckId: number,
  front: string,
  back: string,
): Promise<number> {
  await ensureSchemaInitialized();
  const result = await (await getDb()).runAsync(
    `UPDATE cards SET front = ?, back = ? WHERE id = ? AND deck_id = ?`,
    front.trim(),
    back.trim(),
    cardId,
    deckId,
  );
  return result.changes;
}

/** Deletes one card and its review log rows. */
export async function deleteCardById(cardId: number, deckId: number): Promise<number> {
  await ensureSchemaInitialized();
  let changes = 0;
  await (await getDb()).withTransactionAsync(async () => {
    await (await getDb()).runAsync('DELETE FROM review_logs WHERE card_id = ?', cardId);
    const result = await (await getDb()).runAsync('DELETE FROM cards WHERE id = ? AND deck_id = ?', cardId, deckId);
    changes = result.changes ?? 0;
  });
  return changes;
}

export async function getDueCards(): Promise<Card[]> {
  await ensureSchemaInitialized();
  const rows = await (await getDb()).getAllAsync<{
    id: number;
    deck_id: number;
    front: string;
    back: string;
    ease_factor: number;
    interval_days: number;
    due_at: string;
    created_at: string;
  }>(
    `SELECT id, deck_id, front, back, ease_factor, interval_days, due_at, created_at
     FROM cards
     WHERE due_at <= datetime('now')
     ORDER BY due_at ASC`,
  );
  return rows.map(mapCard);
}

export async function reviewCard(card: Card, grade: ReviewGrade): Promise<void> {
  await ensureSchemaInitialized();
  const nextInterval = computeNextInterval(card.intervalDays, grade);
  const nextEaseFactor = Math.max(1.3, card.easeFactor + (grade - 3) * 0.1);

  await (await getDb()).runAsync(
    `UPDATE cards
     SET interval_days = ?,
         ease_factor = ?,
         due_at = datetime('now', '+' || ? || ' days')
     WHERE id = ?`,
    nextInterval,
    nextEaseFactor,
    nextInterval,
    card.id,
  );

  await (await getDb()).runAsync('INSERT INTO review_logs (card_id, grade) VALUES (?, ?)', card.id, grade);
}

export type ImportedDeckPayload = {
  name?: string;
  cards: {
    frontText: string;
    backText: string;
    level?: number;
    completed?: boolean;
  }[];
};

export async function getDeckZipJson(deckId: number): Promise<DeckZipJson | null> {
  await ensureSchemaInitialized();
  const deck = await getDeckById(deckId);
  if (!deck) {
    return null;
  }
  const cards = await getCardsByDeck(deckId);
  return {
    name: deck.title,
    isSpacedRepetition: true,
    isTranslationEnabled: true,
    isTutorial: false,
    cards: cards.map((card) => ({
      level: 0,
      completed: false,
      frontText: card.front,
      backText: card.back,
    })),
  };
}

export async function importDeckFromJsonPayload(
  payload: ImportedDeckPayload,
  options?: { sourceZipUri?: string | null },
): Promise<number | null> {
  await ensureSchemaInitialized();
  const deckName = payload.name?.trim() || 'Imported deck';
  const cards = payload.cards.filter((item) => item.frontText?.trim() && item.backText?.trim());

  if (cards.length === 0) {
    return null;
  }

  let newDeckId: number | null = null;
  await (await getDb()).withTransactionAsync(async () => {
    const deckResult = await (await getDb()).runAsync(
      `INSERT INTO decks (title, sort_order) VALUES (?, COALESCE((SELECT MAX(sort_order) FROM decks), -1) + 1)`,
      deckName,
    );
    const deckId = Number(deckResult.lastInsertRowId);
    newDeckId = deckId;

    if (options?.sourceZipUri) {
      await (await getDb()).runAsync('UPDATE decks SET source_zip_uri = ? WHERE id = ?', options.sourceZipUri, deckId);
    }

    for (const item of cards) {
      await (await getDb()).runAsync(
        `INSERT INTO cards (deck_id, front, back, ease_factor, interval_days, due_at)
         VALUES (?, ?, ?, 2.5, 0, datetime('now'))`,
        deckId,
        item.frontText.trim(),
        item.backText.trim(),
      );
    }
  });
  return newDeckId;
}

export async function getDeckDedupeAppFingerprint(): Promise<string | null> {
  await ensureSchemaInitialized();
  const row = await (await getDb()).getFirstAsync<{ value: string }>(
    'SELECT value FROM app_settings WHERE key = ?',
    DECK_DEDUPE_APP_FINGERPRINT_KEY,
  );
  return row?.value ?? null;
}

export async function setDeckDedupeAppFingerprint(fingerprint: string): Promise<void> {
  await ensureSchemaInitialized();
  await (await getDb()).runAsync(
    `INSERT INTO app_settings (key, value)
     VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    DECK_DEDUPE_APP_FINGERPRINT_KEY,
    fingerprint,
  );
}

/**
 * Removes duplicate deck rows: same `source_zip_uri` first, then same title (trimmed, case-insensitive).
 * Keeps the lowest `id` within each zip-uri group; for title groups prefers a row with a non-empty zip URI, then lowest id.
 */
export async function removeDuplicateDecksInDb(): Promise<{
  removedZipUriDupes: number;
  removedTitleDupes: number;
}> {
  await ensureSchemaInitialized();
  let removedZipUriDupes = 0;
  let removedTitleDupes = 0;

  await (await getDb()).withTransactionAsync(async () => {
    const zipGroups = await (await getDb()).getAllAsync<{ source_zip_uri: string }>(
      `SELECT source_zip_uri FROM decks
       WHERE source_zip_uri IS NOT NULL AND TRIM(COALESCE(source_zip_uri, '')) != ''
       GROUP BY source_zip_uri HAVING COUNT(*) > 1`,
    );
    for (const { source_zip_uri } of zipGroups) {
      const rows = await (await getDb()).getAllAsync<{ id: number }>(
        `SELECT id FROM decks WHERE source_zip_uri = ? ORDER BY id ASC`,
        source_zip_uri,
      );
      for (let i = 1; i < rows.length; i += 1) {
        const id = rows[i]!.id;
        await (await getDb()).runAsync('DELETE FROM cards WHERE deck_id = ?', id);
        await (await getDb()).runAsync('DELETE FROM decks WHERE id = ?', id);
        removedZipUriDupes += 1;
      }
    }

    const titleKeys = await (await getDb()).getAllAsync<{ k: string }>(
      `SELECT LOWER(TRIM(title)) AS k FROM decks GROUP BY LOWER(TRIM(title)) HAVING COUNT(*) > 1`,
    );
    for (const { k } of titleKeys) {
      const rows = await (await getDb()).getAllAsync<{ id: number }>(
        `SELECT id FROM decks WHERE LOWER(TRIM(title)) = ?
         ORDER BY (CASE WHEN source_zip_uri IS NOT NULL AND TRIM(COALESCE(source_zip_uri, '')) != '' THEN 0 ELSE 1 END), id ASC`,
        k,
      );
      for (let i = 1; i < rows.length; i += 1) {
        const id = rows[i]!.id;
        await (await getDb()).runAsync('DELETE FROM cards WHERE deck_id = ?', id);
        await (await getDb()).runAsync('DELETE FROM decks WHERE id = ?', id);
        removedTitleDupes += 1;
      }
    }
  });

  return { removedZipUriDupes, removedTitleDupes };
}
