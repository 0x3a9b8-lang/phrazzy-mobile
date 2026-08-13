import { create } from 'zustand';
import { Platform } from 'react-native';

import { StorageAccessFramework } from 'expo-file-system/legacy';

import {
  addSuppressedZipUri,
  anyDeckMissingSourceZipUri,
  attachDeckSourceZip,
  completeDeckRenameWithZipFile,
  createCard,
  createDeck,
  deleteCardById,
  deleteDeckById,
  deleteImportedZipRow,
  getCardsByDeck,
  getDeckById,
  getDeckZipJson,
  getDecks,
  getDeleteAlsoRemoveLinkedZip,
  getDueCards,
  getHidePreviousCardOnExpandPreference,
  getReviewFacesSwappedPreference,
  getZipAutoImportDirectoryUri,
  importDeckFromJsonPayload,
  initDb,
  isDeckTitleTaken,
  removeSuppressedZipUri,
  reviewCard,
  setHidePreviousCardOnExpandPreference,
  setReviewFacesSwappedPreference,
  setDeleteAlsoRemoveLinkedZip as setDeleteAlsoRemoveLinkedZipInDb,
  setImportedZipFingerprint,
  setZipAutoImportDirectoryUri as setZipAutoImportDirectoryUriInDb,
  setDecksManualSortOrder,
  updateCardText,
  updateDeckTitle,
  updateImportedZipFingerprint,
} from '@/data/db';
import { backfillMissingDeckSourceZipUris } from '@/lib/backfill-deck-source-zip-uri';
import {
  tryResolveZipDirectoryWithoutPrompt,
} from '@/lib/phrazzy-imports-folder';
import { autoImportDeckZipsFromDirectory, fingerprintForImportedDeck } from '@/lib/zip-auto-import';
import { parseDeckZip } from '@/lib/zip-import';
import {
  createDeckZipInLinkedFolder,
  renameDeckZipInLinkedFolder,
  rewriteLinkedDeckZip,
} from '@/lib/rename-deck-zip-android';
import { importBundledAssetDecksIntoDb, isBundledSyntheticImportUri } from '@/lib/import-bundled-asset-decks-to-db';
import { maybeDedupeDecksOnNewNativeBuild } from '@/lib/maybe-dedupe-decks-on-native-build';
import type { Card, Deck, ReviewGrade } from '@/types/models';

type FlashcardsState = {
  isInitialized: boolean;
  isLoading: boolean;
  error: string | null;
  decks: Deck[];
  selectedDeck: Deck | null;
  selectedDeckCards: Card[];
  dueCards: Card[];
  activeReviewDeckId: number | null;
  zipAutoImportDirectoryUri: string | null;
  hidePreviousCardOnExpand: boolean;
  /** Swap prompt/answer sides in Review (and new Playback) until toggled; persisted in SQLite. */
  reviewFacesSwapped: boolean;
  /** Remembered "also delete ZIP file" choice for deck removal (SQLite). */
  deleteAlsoRemoveLinkedZip: boolean;
  /** After closing folder-zips modal: scroll deck list to this id once (consumed on read). */
  pendingDeckListScrollToDeckId: number | null;
  /** In-memory only: Review list order per deck (shuffle). Cleared when the app process ends. */
  reviewCardOrderByDeckId: Record<number, number[]>;
  setPendingDeckListScrollToDeckId: (deckId: number | null) => void;
  shuffleReviewDeck: (deckId: number, cards: Card[]) => void;
  initialize: () => Promise<void>;
  loadDecks: () => Promise<void>;
  addDeck: (title: string) => Promise<void>;
  renameDeck: (deckId: number, title: string) => Promise<void>;
  loadDeck: (deckId: number) => Promise<void>;
  addCard: (deckId: number, front: string, back: string) => Promise<void>;
  updateCard: (cardId: number, deckId: number, front: string, back: string) => Promise<void>;
  loadDueCards: () => Promise<void>;
  submitReview: (card: Card, grade: ReviewGrade) => Promise<void>;
  importDeck: (payload: {
    name?: string;
    cards: {
      frontText: string;
      backText: string;
      level?: number;
      completed?: boolean;
    }[];
  }) => Promise<void>;
  setActiveReviewDeckId: (deckId: number | null) => void;
  setZipAutoImportDirectoryUri: (uri: string | null) => Promise<void>;
  syncZipAutoImportNow: () => Promise<{ imported: number; skipped: number; failed: number }>;
  hydrateReviewPreferences: () => Promise<void>;
  setHidePreviousCardOnExpand: (value: boolean) => Promise<void>;
  setReviewFacesSwapped: (value: boolean) => Promise<void>;
  deleteDeck: (deckId: number, alsoRemoveLinkedZip: boolean) => Promise<void>;
  deleteCard: (cardId: number, deckId: number, alsoRemoveFromLinkedZip: boolean) => Promise<void>;
  importDeckFromLinkedFolderZip: (zipUri: string) => Promise<number | null>;
  clearError: () => void;
  /** Persist manual deck list order after drag-and-drop on the Decks screen. */
  reorderDecksFromDrag: (orderedDecks: Deck[]) => Promise<void>;
};

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return 'Unexpected error';
}

/** Applies session shuffle order; cards missing from the saved order append in source order. */
function mergeReviewDisplayOrder(cards: Card[], orderedIds: number[] | undefined): Card[] {
  if (!cards.length || !orderedIds?.length) {
    return cards;
  }
  const byId = new Map(cards.map((c) => [c.id, c]));
  const seen = new Set<number>();
  const out: Card[] = [];
  for (const id of orderedIds) {
    const c = byId.get(id);
    if (c) {
      out.push(c);
      seen.add(id);
    }
  }
  for (const c of cards) {
    if (!seen.has(c.id)) {
      out.push(c);
    }
  }
  return out;
}

export function applySessionReviewOrder(
  deckId: number | null,
  isSelectedDeckReady: boolean,
  selectedDeckCards: Card[],
  dueCards: Card[],
  reviewCardOrderByDeckId: Record<number, number[]>,
): Card[] {
  if (!deckId) {
    return dueCards;
  }
  if (!isSelectedDeckReady) {
    return [];
  }
  return mergeReviewDisplayOrder(selectedDeckCards, reviewCardOrderByDeckId[deckId]);
}

async function maybeBackfillDeckSourceZipUris(): Promise<void> {
  if (Platform.OS !== 'android') {
    return;
  }
  if (!(await anyDeckMissingSourceZipUri())) {
    return;
  }
  const n = await backfillMissingDeckSourceZipUris();
  if (n > 0) {
    console.log('[DeckSourceZip] Backfilled source_zip_uri for decks:', n);
  }
}

export const useFlashcardsStore = create<FlashcardsState>((set, get) => ({
  isInitialized: false,
  isLoading: false,
  error: null,
  decks: [],
  selectedDeck: null,
  selectedDeckCards: [],
  dueCards: [],
  activeReviewDeckId: null,
  zipAutoImportDirectoryUri: null,
  hidePreviousCardOnExpand: false,
  reviewFacesSwapped: false,
  deleteAlsoRemoveLinkedZip: false,
  pendingDeckListScrollToDeckId: null,
  reviewCardOrderByDeckId: {},
  setPendingDeckListScrollToDeckId: (deckId) => set({ pendingDeckListScrollToDeckId: deckId }),
  setActiveReviewDeckId: (deckId) => set({ activeReviewDeckId: deckId }),
  shuffleReviewDeck: (deckId, cards) => {
    if (cards.length < 2) {
      return;
    }
    const ids = cards.map((c) => c.id);
    for (let i = ids.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const t = ids[i];
      ids[i] = ids[j]!;
      ids[j] = t!;
    }
    set((s) => ({
      reviewCardOrderByDeckId: { ...s.reviewCardOrderByDeckId, [deckId]: ids },
    }));
  },
  setZipAutoImportDirectoryUri: async (uri) => {
    await setZipAutoImportDirectoryUriInDb(uri);
    set({ zipAutoImportDirectoryUri: uri });
  },
  syncZipAutoImportNow: async () => {
    const directoryUri = get().zipAutoImportDirectoryUri;
    // console.log('[ZipAutoImport] Manual sync requested:', { directoryUri });
    if (!directoryUri) {
      // console.log('[ZipAutoImport] Manual sync skipped: no linked directory');
      return { imported: 0, skipped: 0, failed: 0 };
    }

    const summary = await autoImportDeckZipsFromDirectory(directoryUri);
    await maybeBackfillDeckSourceZipUris();
    const [decks, dueCards] = await Promise.all([getDecks(), getDueCards()]);
    set({ decks, dueCards });
    return summary;
  },
  hydrateReviewPreferences: async () => {
    const [hidePrevious, facesSwapped] = await Promise.all([
      getHidePreviousCardOnExpandPreference(),
      getReviewFacesSwappedPreference(),
    ]);
    set({ hidePreviousCardOnExpand: hidePrevious, reviewFacesSwapped: facesSwapped });
  },
  setHidePreviousCardOnExpand: async (value) => {
    set({ hidePreviousCardOnExpand: value });
    await setHidePreviousCardOnExpandPreference(value);
  },
  setReviewFacesSwapped: async (value) => {
    set({ reviewFacesSwapped: value });
    await setReviewFacesSwappedPreference(value);
  },
  clearError: () => set({ error: null }),

  initialize: async () => {
    if (get().isInitialized) {
      return;
    }

    set({ isLoading: true, error: null });
    try {
      await initDb();
      const [hidePrevious, facesSwapped, zipDirectoryUri, deleteAlsoZip] = await Promise.all([
        getHidePreviousCardOnExpandPreference(),
        getReviewFacesSwappedPreference(),
        getZipAutoImportDirectoryUri(),
        getDeleteAlsoRemoveLinkedZip(),
      ]);
      const resolvedZipDirectoryUri = await tryResolveZipDirectoryWithoutPrompt(zipDirectoryUri);
      if (resolvedZipDirectoryUri && resolvedZipDirectoryUri !== zipDirectoryUri) {
        await setZipAutoImportDirectoryUriInDb(resolvedZipDirectoryUri);
        // console.log('[ZipAutoImport] Auto-linked Downloads directory on mount:', {
        //   directoryUri: resolvedZipDirectoryUri,
        // });
      }
      if (resolvedZipDirectoryUri) {
        await autoImportDeckZipsFromDirectory(resolvedZipDirectoryUri);
      }
      await importBundledAssetDecksIntoDb({
        androidHasLinkedZipDirectory: Boolean(resolvedZipDirectoryUri),
      });
      await maybeBackfillDeckSourceZipUris();
      await maybeDedupeDecksOnNewNativeBuild();
      const [decks, dueCards] = await Promise.all([getDecks(), getDueCards()]);
      set({
        decks,
        dueCards,
        zipAutoImportDirectoryUri: resolvedZipDirectoryUri,
        hidePreviousCardOnExpand: hidePrevious,
        reviewFacesSwapped: facesSwapped,
        deleteAlsoRemoveLinkedZip: deleteAlsoZip,
        isInitialized: true,
        isLoading: false,
      });
    } catch (error) {
      set({
        error: getErrorMessage(error),
        isLoading: false,
      });
    }
  },

  loadDecks: async () => {
    set({ isLoading: true, error: null });
    try {
      await maybeBackfillDeckSourceZipUris();
      const decks = await getDecks();
      set({ decks, isLoading: false });
    } catch (error) {
      set({ error: getErrorMessage(error), isLoading: false });
    }
  },

  reorderDecksFromDrag: async (orderedDecks) => {
    try {
      await setDecksManualSortOrder(orderedDecks.map((d) => d.id));
      set({ decks: orderedDecks });
    } catch (error) {
      set({ error: getErrorMessage(error) });
      await get().loadDecks();
    }
  },

  addDeck: async (title) => {
    if (!title.trim()) {
      return;
    }
    set({ isLoading: true, error: null });
    let deckId: number | null = null;
    try {
      const trimmed = title.trim();
      if (await isDeckTitleTaken(trimmed)) {
        set({ error: 'A deck with this name already exists.', isLoading: false });
        return;
      }
      deckId = await createDeck(trimmed);
      const parentUri = get().zipAutoImportDirectoryUri;
      if (Platform.OS === 'android' && parentUri) {
        const payload = await getDeckZipJson(deckId);
        if (!payload) {
          await deleteDeckById(deckId);
          set({ error: 'Deck not found', isLoading: false });
          return;
        }
        try {
          const { newFileUri, fingerprint } = await createDeckZipInLinkedFolder({
            parentDirectoryUri: parentUri,
            payload,
          });
          await attachDeckSourceZip(deckId, newFileUri, fingerprint);
        } catch (zipError) {
          await deleteDeckById(deckId);
          set({ error: getErrorMessage(zipError), isLoading: false });
          return;
        }
      }
      const decks = await getDecks();
      set({ decks, isLoading: false });
    } catch (error) {
      set({ error: getErrorMessage(error), isLoading: false });
    }
  },

  renameDeck: async (deckId, title) => {
    if (!title.trim()) {
      return;
    }
    set({ isLoading: true, error: null });
    const trimmed = title.trim();
    try {
      const deck = await getDeckById(deckId);
      if (!deck) {
        set({ error: 'Deck not found', isLoading: false });
        return;
      }
      if (trimmed === deck.title) {
        set({ isLoading: false });
        return;
      }

      if (await isDeckTitleTaken(trimmed, deckId)) {
        set({ error: 'A deck with this name already exists.', isLoading: false });
        return;
      }

      if (Platform.OS === 'android' && deck.sourceZipUri) {
        const parentUri = get().zipAutoImportDirectoryUri;
        if (parentUri) {
          const payload = await getDeckZipJson(deckId);
          if (!payload) {
            set({ error: 'Deck not found', isLoading: false });
            return;
          }
          payload.name = trimmed;
          const { newFileUri, fingerprint } = await renameDeckZipInLinkedFolder({
            oldFileUri: deck.sourceZipUri,
            parentDirectoryUri: parentUri,
            payload,
          });
          await completeDeckRenameWithZipFile(deckId, trimmed, newFileUri, deck.sourceZipUri, fingerprint);
        } else {
          await updateDeckTitle(deckId, trimmed);
        }
      } else {
        await updateDeckTitle(deckId, trimmed);
      }

      const decks = await getDecks();
      const refreshed = decks.find((d) => d.id === deckId);
      const selected = get().selectedDeck;
      set({
        decks,
        isLoading: false,
        selectedDeck: selected?.id === deckId && refreshed ? refreshed : selected,
      });
    } catch (error) {
      set({ error: getErrorMessage(error), isLoading: false });
    }
  },

  loadDeck: async (deckId) => {
    set({ isLoading: true, error: null, selectedDeck: null, selectedDeckCards: [] });
    try {
      const [deck, cards] = await Promise.all([getDeckById(deckId), getCardsByDeck(deckId)]);
      set({ selectedDeck: deck, selectedDeckCards: cards, isLoading: false });
    } catch (error) {
      set({ error: getErrorMessage(error), isLoading: false });
    }
  },

  addCard: async (deckId, front, back) => {
    if (!front.trim() || !back.trim()) {
      return;
    }
    set({ isLoading: true, error: null });
    try {
      await createCard(deckId, front, back);
      if (Platform.OS === 'android') {
        const deck = await getDeckById(deckId);
        if (deck?.sourceZipUri) {
          const payload = await getDeckZipJson(deckId);
          if (payload) {
            try {
              const { fingerprint } = await rewriteLinkedDeckZip({
                fileUri: deck.sourceZipUri,
                payload,
              });
              await updateImportedZipFingerprint(deck.sourceZipUri, fingerprint);
            } catch {
              // Card is saved locally; folder sync failed (e.g. permission revoked).
            }
          }
        }
      }
      const [cards, dueCards] = await Promise.all([getCardsByDeck(deckId), getDueCards()]);
      set({ selectedDeckCards: cards, dueCards, isLoading: false });
    } catch (error) {
      set({ error: getErrorMessage(error), isLoading: false });
    }
  },

  updateCard: async (cardId, deckId, front, back) => {
    if (!front.trim() || !back.trim()) {
      return;
    }
    set({ error: null });
    try {
      const changed = await updateCardText(cardId, deckId, front, back);
      if (changed === 0) {
        set({ error: 'Card not found.' });
        return;
      }
      if (Platform.OS === 'android') {
        const deck = await getDeckById(deckId);
        if (deck?.sourceZipUri) {
          const payload = await getDeckZipJson(deckId);
          if (payload) {
            try {
              const { fingerprint } = await rewriteLinkedDeckZip({
                fileUri: deck.sourceZipUri,
                payload,
              });
              await updateImportedZipFingerprint(deck.sourceZipUri, fingerprint);
            } catch {
              // Card is saved locally; folder ZIP sync failed (e.g. permission revoked).
            }
          }
        }
      }
      const [cards, dueCards] = await Promise.all([getCardsByDeck(deckId), getDueCards()]);
      const selected = get().selectedDeck;
      set({
        selectedDeckCards: selected?.id === deckId ? cards : get().selectedDeckCards,
        dueCards,
      });
    } catch (error) {
      set({ error: getErrorMessage(error) });
    }
  },

  loadDueCards: async () => {
    set({ isLoading: true, error: null });
    try {
      const dueCards = await getDueCards();
      set({ dueCards, isLoading: false });
    } catch (error) {
      set({ error: getErrorMessage(error), isLoading: false });
    }
  },

  submitReview: async (card, grade) => {
    set({ isLoading: true, error: null });
    try {
      await reviewCard(card, grade);
      const [dueCards, cards] = await Promise.all([getDueCards(), getCardsByDeck(card.deckId)]);
      set({ dueCards, selectedDeckCards: cards, isLoading: false });
    } catch (error) {
      set({ error: getErrorMessage(error), isLoading: false });
    }
  },

  importDeck: async (payload) => {
    set({ isLoading: true, error: null });
    try {
      const id = await importDeckFromJsonPayload(payload);
      if (id == null) {
        set({ error: 'No valid cards to import.', isLoading: false });
        return;
      }
      const [decks, dueCards] = await Promise.all([getDecks(), getDueCards()]);
      set({ decks, dueCards, isLoading: false });
    } catch (error) {
      set({ error: getErrorMessage(error), isLoading: false });
    }
  },

  deleteCard: async (cardId, deckId, alsoRemoveFromLinkedZip) => {
    set({ isLoading: true, error: null });
    try {
      await setDeleteAlsoRemoveLinkedZipInDb(alsoRemoveFromLinkedZip);
      set({ deleteAlsoRemoveLinkedZip: alsoRemoveFromLinkedZip });

      const deck = await getDeckById(deckId);
      if (!deck) {
        set({ error: 'Deck not found', isLoading: false });
        return;
      }

      const changed = await deleteCardById(cardId, deckId);
      if (changed === 0) {
        set({ error: 'Card not found.', isLoading: false });
        return;
      }

      if (Platform.OS === 'android' && deck.sourceZipUri && alsoRemoveFromLinkedZip) {
        const payload = await getDeckZipJson(deckId);
        if (payload) {
          try {
            const { fingerprint } = await rewriteLinkedDeckZip({
              fileUri: deck.sourceZipUri,
              payload,
            });
            await updateImportedZipFingerprint(deck.sourceZipUri, fingerprint);
          } catch {
            // Card removed in app; ZIP update failed (e.g. permission revoked).
          }
        }
      }

      const nextOrder = { ...get().reviewCardOrderByDeckId };
      const ord = nextOrder[deckId];
      if (ord?.length) {
        nextOrder[deckId] = ord.filter((id) => id !== cardId);
      }

      const [cards, dueCards] = await Promise.all([getCardsByDeck(deckId), getDueCards()]);
      const selected = get().selectedDeck;
      set({
        selectedDeckCards: selected?.id === deckId ? cards : get().selectedDeckCards,
        dueCards,
        reviewCardOrderByDeckId: nextOrder,
        isLoading: false,
      });
    } catch (error) {
      set({ error: getErrorMessage(error), isLoading: false });
    }
  },

  deleteDeck: async (deckId, alsoRemoveLinkedZip) => {
    set({ isLoading: true, error: null });
    try {
      await setDeleteAlsoRemoveLinkedZipInDb(alsoRemoveLinkedZip);
      set({ deleteAlsoRemoveLinkedZip: alsoRemoveLinkedZip });

      const deck = await getDeckById(deckId);
      if (!deck) {
        set({ error: 'Deck not found', isLoading: false });
        return;
      }

      if (deck.sourceZipUri) {
        if (isBundledSyntheticImportUri(deck.sourceZipUri)) {
          await deleteImportedZipRow(deck.sourceZipUri);
        } else if (Platform.OS === 'android') {
          await deleteImportedZipRow(deck.sourceZipUri);
          if (alsoRemoveLinkedZip) {
            await removeSuppressedZipUri(deck.sourceZipUri);
            await StorageAccessFramework.deleteAsync(deck.sourceZipUri, { idempotent: true });
          } else {
            await addSuppressedZipUri(deck.sourceZipUri);
          }
        }
      }

      await deleteDeckById(deckId);

      const active = get().activeReviewDeckId;
      const selected = get().selectedDeck;
      const nextActive = active === deckId ? null : active;
      let nextSelected = selected;
      let nextCards = get().selectedDeckCards;
      if (selected?.id === deckId) {
        nextSelected = null;
        nextCards = [];
      }

      const [decks, dueCards] = await Promise.all([getDecks(), getDueCards()]);
      const nextOrder = { ...get().reviewCardOrderByDeckId };
      delete nextOrder[deckId];
      set({
        activeReviewDeckId: nextActive,
        selectedDeck: nextSelected,
        selectedDeckCards: nextCards,
        decks,
        dueCards,
        reviewCardOrderByDeckId: nextOrder,
        isLoading: false,
      });
    } catch (error) {
      set({ error: getErrorMessage(error), isLoading: false });
    }
  },

  importDeckFromLinkedFolderZip: async (zipUri) => {
    set({ isLoading: true, error: null });
    try {
      const parsed = await parseDeckZip(zipUri);
      const proposedName = parsed.name?.trim() || 'Imported deck';
      if (await isDeckTitleTaken(proposedName)) {
        set({ error: 'A deck with this name already exists.', isLoading: false });
        return null;
      }
      const newDeckId = await importDeckFromJsonPayload(parsed, { sourceZipUri: zipUri });
      if (newDeckId == null) {
        set({ error: 'ZIP has no importable cards.', isLoading: false });
        return null;
      }
      await setImportedZipFingerprint(zipUri, fingerprintForImportedDeck(parsed));
      await removeSuppressedZipUri(zipUri);
      const [decks, dueCards] = await Promise.all([getDecks(), getDueCards()]);
      set({ decks, dueCards, isLoading: false });
      get().setActiveReviewDeckId(newDeckId);
      return newDeckId;
    } catch (error) {
      set({ error: getErrorMessage(error), isLoading: false });
      return null;
    }
  },
}));
