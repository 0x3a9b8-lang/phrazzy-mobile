import { create } from 'zustand';

import type { Card } from '@/types/models';

export type DeckPlaybackPhase = 'first' | 'second';

export type DeckPlaybackSessionSnapshot = {
  deckId: number;
  facesSwapped: boolean;
  orderedCards: Card[];
  skippedIds: number[];
  cardIndex: number;
  phase: DeckPlaybackPhase;
  isPlaying: boolean;
  secondsPerPhase: number;
  speechEnabled: boolean;
  /** When false, Latin script runs are not spoken (English glosses in mixed cards). */
  speechIncludeEnglish: boolean;
  playbackHydrated: boolean;
  cardPickerVisible: boolean;
  editModalVisible: boolean;
};

type DeckPlaybackSessionState = DeckPlaybackSessionSnapshot & {
  /** When true, orchestrator runs (foreground or detached). */
  active: boolean;
  /** Screen was dismissed (e.g. Android back) while playback continues. */
  detached: boolean;
};

const initialSnapshot: DeckPlaybackSessionSnapshot = {
  deckId: 0,
  facesSwapped: false,
  orderedCards: [],
  skippedIds: [],
  cardIndex: 0,
  phase: 'first',
  isPlaying: true,
  secondsPerPhase: 5,
  speechEnabled: false,
  speechIncludeEnglish: true,
  playbackHydrated: false,
  cardPickerVisible: false,
  editModalVisible: false,
};

const emptyState: DeckPlaybackSessionState = {
  ...initialSnapshot,
  active: false,
  detached: false,
};

function playableCardsFrom(s: Pick<DeckPlaybackSessionSnapshot, 'orderedCards' | 'skippedIds'>): Card[] {
  const skip = new Set(s.skippedIds);
  return s.orderedCards.filter((c) => !skip.has(c.id));
}

export const useDeckPlaybackSessionStore = create<
  DeckPlaybackSessionState & {
    reset: () => void;
    /** Replace session (new deck or fresh open). */
    replaceSession: (next: DeckPlaybackSessionSnapshot) => void;
    patch: (partial: Partial<DeckPlaybackSessionSnapshot>) => void;
    setDetached: (detached: boolean) => void;
    setIsPlaying: (updater: boolean | ((prev: boolean) => boolean)) => void;
    setSpeechEnabled: (updater: boolean | ((prev: boolean) => boolean)) => void;
    setSpeechIncludeEnglish: (updater: boolean | ((prev: boolean) => boolean)) => void;
    setCardIndex: (updater: number | ((prev: number) => number)) => void;
    setPhase: (phase: DeckPlaybackPhase) => void;
    setSecondsPerPhase: (seconds: number) => void;
    setPlaybackHydrated: (v: boolean) => void;
    setCardPickerVisible: (v: boolean) => void;
    setEditModalVisible: (v: boolean) => void;
    /** Sync order/cards from Review store while the playback screen is mounted. */
    setOrderedCards: (orderedCards: Card[]) => void;
    togglePlaybackSkipForCardId: (cardId: number) => void;
    jumpToPlayableIndex: (index: number) => void;
    goPrevCard: () => void;
    goNextCard: () => void;
    revealAnswer: () => void;
  }
>((set, _) => ({
  ...emptyState,

  reset: () => {
    set({ ...emptyState });
  },

  replaceSession: (next) => {
    set({
      ...next,
      active: true,
      detached: false,
    });
  },

  patch: (partial) => {
    set((s) => (s.active ? { ...s, ...partial } : s));
  },

  setDetached: (detached) => {
    set((s) =>
      s.active
        ? {
            ...s,
            detached,
            ...(detached ? { cardPickerVisible: false, editModalVisible: false } : {}),
          }
        : s,
    );
  },

  setIsPlaying: (updater) => {
    set((s) => {
      if (!s.active) {
        return s;
      }
      const next = typeof updater === 'function' ? updater(s.isPlaying) : updater;
      return { ...s, isPlaying: next };
    });
  },

  setSpeechEnabled: (updater) => {
    set((s) => {
      if (!s.active) {
        return s;
      }
      const next = typeof updater === 'function' ? updater(s.speechEnabled) : updater;
      return { ...s, speechEnabled: next };
    });
  },

  setSpeechIncludeEnglish: (updater) => {
    set((s) => {
      if (!s.active) {
        return s;
      }
      const next =
        typeof updater === 'function' ? updater(s.speechIncludeEnglish) : updater;
      return { ...s, speechIncludeEnglish: next };
    });
  },

  setCardIndex: (updater) => {
    set((s) => {
      if (!s.active) {
        return s;
      }
      const next = typeof updater === 'function' ? updater(s.cardIndex) : updater;
      return { ...s, cardIndex: next };
    });
  },

  setPhase: (phase) => {
    set((s) => (s.active ? { ...s, phase } : s));
  },

  setSecondsPerPhase: (secondsPerPhase) => {
    set((s) => (s.active ? { ...s, secondsPerPhase } : s));
  },

  setPlaybackHydrated: (playbackHydrated) => {
    set((s) => (s.active ? { ...s, playbackHydrated } : s));
  },

  setCardPickerVisible: (cardPickerVisible) => {
    set((s) => (s.active ? { ...s, cardPickerVisible } : s));
  },

  setEditModalVisible: (editModalVisible) => {
    set((s) => (s.active ? { ...s, editModalVisible } : s));
  },

  setOrderedCards: (orderedCards) => {
    set((s) => {
      if (!s.active) {
        return s;
      }
      const skip = new Set(s.skippedIds);
      const playableLen = orderedCards.filter((c) => !skip.has(c.id)).length;
      const cardIndex = playableLen > 0 ? Math.min(s.cardIndex, playableLen - 1) : 0;
      return { ...s, orderedCards, cardIndex };
    });
  },

  togglePlaybackSkipForCardId: (cardId) => {
    set((s) => {
      if (!s.active) {
        return s;
      }
      const prevSkip = new Set(s.skippedIds);
      const nextSkip = new Set(prevSkip);
      if (nextSkip.has(cardId)) {
        nextSkip.delete(cardId);
      } else {
        nextSkip.add(cardId);
      }
      const skippedIds = [...nextSkip];
      const prevPlay = s.orderedCards.filter((c) => !prevSkip.has(c.id));
      const newPlay = s.orderedCards.filter((c) => !nextSkip.has(c.id));
      const prevI = s.cardIndex;
      const currentId = prevPlay[prevI]?.id ?? null;
      let newI = 0;
      if (newPlay.length > 0) {
        if (currentId != null) {
          const found = newPlay.findIndex((c) => c.id === currentId);
          newI = found >= 0 ? found : Math.min(prevI, newPlay.length - 1);
        } else {
          newI = Math.min(prevI, newPlay.length - 1);
        }
      }
      const newVisibleId = newPlay[newI]?.id ?? null;
      /** New card on screen: show prompt first (e.g. trash-skip while answer was visible). */
      const phase = currentId !== newVisibleId ? 'first' : s.phase;
      return { ...s, skippedIds, cardIndex: newI, phase };
    });
  },

  jumpToPlayableIndex: (index) => {
    set((s) => {
      if (!s.active) {
        return s;
      }
      const playable = playableCardsFrom(s);
      if (index < 0 || index >= playable.length) {
        return s;
      }
      return {
        ...s,
        cardIndex: index,
        phase: 'first',
        cardPickerVisible: false,
      };
    });
  },

  goPrevCard: () => {
    set((s) => {
      if (!s.active) {
        return s;
      }
      const playable = playableCardsFrom(s);
      if (playable.length === 0) {
        return s;
      }
      return {
        ...s,
        cardIndex: (s.cardIndex - 1 + playable.length) % playable.length,
        phase: 'first',
      };
    });
  },

  goNextCard: () => {
    set((s) => {
      if (!s.active) {
        return s;
      }
      const playable = playableCardsFrom(s);
      if (playable.length === 0) {
        return s;
      }
      return {
        ...s,
        cardIndex: (s.cardIndex + 1) % playable.length,
        phase: 'first',
      };
    });
  },

  revealAnswer: () => {
    set((s) => {
      if (!s.active || s.phase !== 'first' || !s.playbackHydrated || s.cardPickerVisible || s.editModalVisible) {
        return s;
      }
      return { ...s, phase: 'second' };
    });
  },
}));

export function selectPlayableCards(
  s: Pick<DeckPlaybackSessionSnapshot, 'orderedCards' | 'skippedIds'>,
): Card[] {
  return playableCardsFrom(s);
}

export function selectSkippedIdSet(skippedIds: number[]): Set<number> {
  return new Set(skippedIds);
}
