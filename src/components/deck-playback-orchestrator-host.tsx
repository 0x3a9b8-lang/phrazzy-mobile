import { useEffect, useRef } from 'react';

import { setDeckPlaybackCheckpoint } from '@/data/db';
import {
  isPlaybackSpeechAvailable,
  playbackSpeechMaxInputLength,
  playbackSpeechSpeak,
  playbackSpeechStop,
} from '@/lib/playback-speech';
import {
  selectPlayableCards,
  useDeckPlaybackSessionStore,
} from '@/store/deck-playback-session-store';

const AFTER_ANSWER_HOLD_MS = 5000;

function clipForSpeech(text: string): string {
  const max = playbackSpeechMaxInputLength();
  if (text.length <= max) {
    return text;
  }
  return text.slice(0, max);
}

function speechLikeCharCount(text: string): number {
  return text.replace(/\s+/g, '').length;
}

const SILENT_SIDE_CHARS_PER_SECOND = 11.5;
const MIN_SIDE_DWELL_MS = 450;
const MAX_SIDE_DWELL_MS = 25 * 60 * 1000;

function estimatedSideDwellMs(phrase: string): number {
  const clipped = clipForSpeech(phrase.trim());
  const n = speechLikeCharCount(clipped);
  if (n === 0) {
    return MIN_SIDE_DWELL_MS;
  }
  const ms = (n / SILENT_SIDE_CHARS_PER_SECOND) * 1000;
  return Math.min(MAX_SIDE_DWELL_MS, Math.max(MIN_SIDE_DWELL_MS, Math.round(ms)));
}

/**
 * Runs deck playback timers + TTS while a session is active (including after the playback screen is dismissed on Android).
 */
export function DeckPlaybackOrchestratorHost() {
  const active = useDeckPlaybackSessionStore((s) => s.active);
  const deckId = useDeckPlaybackSessionStore((s) => s.deckId);
  const facesSwapped = useDeckPlaybackSessionStore((s) => s.facesSwapped);
  const orderedCards = useDeckPlaybackSessionStore((s) => s.orderedCards);
  const skippedIds = useDeckPlaybackSessionStore((s) => s.skippedIds);
  const cardIndex = useDeckPlaybackSessionStore((s) => s.cardIndex);
  const phase = useDeckPlaybackSessionStore((s) => s.phase);
  const isPlaying = useDeckPlaybackSessionStore((s) => s.isPlaying);
  const secondsPerPhase = useDeckPlaybackSessionStore((s) => s.secondsPerPhase);
  const speechEnabled = useDeckPlaybackSessionStore((s) => s.speechEnabled);
  const speechIncludeEnglish = useDeckPlaybackSessionStore((s) => s.speechIncludeEnglish);
  const playbackHydrated = useDeckPlaybackSessionStore((s) => s.playbackHydrated);
  const cardPickerVisible = useDeckPlaybackSessionStore((s) => s.cardPickerVisible);
  const editModalVisible = useDeckPlaybackSessionStore((s) => s.editModalVisible);
  const setCardIndex = useDeckPlaybackSessionStore((s) => s.setCardIndex);
  const setPhase = useDeckPlaybackSessionStore((s) => s.setPhase);

  const interPhrasePauseMsRef = useRef(secondsPerPhase * 1000);
  interPhrasePauseMsRef.current = secondsPerPhase * 1000;

  const playable = selectPlayableCards({ orderedCards, skippedIds });
  const current = playable[cardIndex];
  const prompt = current ? (facesSwapped ? current.back : current.front) : '';
  const answer = current ? (facesSwapped ? current.front : current.back) : '';
  const speechUsable = isPlaybackSpeechAvailable();

  useEffect(() => {
    if (!active) {
      return;
    }
    let cancelled = false;
    const timeouts: ReturnType<typeof setTimeout>[] = [];

    const clearOrchestration = () => {
      cancelled = true;
      for (const t of timeouts) {
        clearTimeout(t);
      }
      timeouts.length = 0;
      playbackSpeechStop();
    };

    const afterDelay = (cb: () => void, ms: number) => {
      const id = setTimeout(() => {
        if (!cancelled) {
          cb();
        }
      }, ms);
      timeouts.push(id);
    };

    if (
      !playbackHydrated ||
      playable.length === 0 ||
      cardPickerVisible ||
      editModalVisible ||
      !isPlaying
    ) {
      playbackSpeechStop();
      return clearOrchestration;
    }

    const useSpeech = speechUsable && speechEnabled;

    const advanceToNextCard = () => {
      setCardIndex((i) => (i + 1) % playable.length);
      setPhase('first');
    };

    if (phase === 'first') {
      const raw = prompt.trim();
      if (useSpeech && raw) {
        playbackSpeechSpeak(clipForSpeech(raw), {
          includeEnglish: speechIncludeEnglish,
          onFinished: () => {
            if (cancelled) {
              return;
            }
            const pauseMs = interPhrasePauseMsRef.current;
            afterDelay(() => setPhase('second'), pauseMs);
          },
        });
      } else {
        const dwellMs = estimatedSideDwellMs(raw);
        afterDelay(() => {
          const pauseMs = interPhrasePauseMsRef.current;
          afterDelay(() => setPhase('second'), pauseMs);
        }, dwellMs);
      }
    } else {
      const raw = answer.trim();
      if (useSpeech && raw) {
        playbackSpeechSpeak(clipForSpeech(raw), {
          includeEnglish: speechIncludeEnglish,
          onFinished: () => {
            if (cancelled) {
              return;
            }
            afterDelay(advanceToNextCard, AFTER_ANSWER_HOLD_MS);
          },
        });
      } else {
        const dwellMs = estimatedSideDwellMs(raw);
        afterDelay(() => {
          afterDelay(advanceToNextCard, AFTER_ANSWER_HOLD_MS);
        }, dwellMs);
      }
    }

    return clearOrchestration;
  }, [
    active,
    isPlaying,
    playbackHydrated,
    playable.length,
    cardPickerVisible,
    editModalVisible,
    phase,
    cardIndex,
    prompt,
    answer,
    speechUsable,
    speechEnabled,
    speechIncludeEnglish,
    setCardIndex,
    setPhase,
  ]);

  useEffect(() => {
    if (!active || !playbackHydrated || deckId <= 0 || playable.length === 0) {
      return;
    }
    const id = setTimeout(() => {
      void setDeckPlaybackCheckpoint(deckId, facesSwapped, {
        cardIndex,
        phase,
        secondsPerPhase,
      });
    }, 450);
    return () => clearTimeout(id);
  }, [
    active,
    playbackHydrated,
    deckId,
    facesSwapped,
    cardIndex,
    phase,
    secondsPerPhase,
    playable.length,
  ]);

  return null;
}
