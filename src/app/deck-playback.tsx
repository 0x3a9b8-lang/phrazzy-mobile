import { Feather } from '@expo/vector-icons';
import { useKeepAwake } from 'expo-keep-awake';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, type ComponentRef } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  FlatList,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Pressable as GHPressable, ScrollView as GestureScrollView } from 'react-native-gesture-handler';

import { EditCardModal } from '@/components/edit-card-modal';
import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import {
  isPlaybackSpeechAvailable,
  playbackSpeechStop,
} from '@/lib/playback-speech';
import { applySessionReviewOrder, useFlashcardsStore } from '@/store/flashcards-store';
import {
  selectPlayableCards,
  selectSkippedIdSet,
  useDeckPlaybackSessionStore,
} from '@/store/deck-playback-session-store';
import type { Card } from '@/types/models';

const SECONDS_OPTIONS = [1, 3, 5, 10, 20, 30] as const;
/**
 * Vertical space on the card between the first phrase (prompt) and the second (answer) when both are visible.
 * Must stay in sync with {@link SCROLL_PAST_PROMPT_OFFSET_PX} (scroll-to-answer).
 */
const CARD_BETWEEN_PHRASES_GAP_PX = 22;
/** Extra inset above the answer text so the “pause” reads clearly inside the card frame. */
const CARD_ANSWER_SECTION_PADDING_TOP_PX = 20;
/** Distance from top of scroll content to top of answer text = gap + answer section padding. */
const SCROLL_PAST_PROMPT_OFFSET_PX = CARD_BETWEEN_PHRASES_GAP_PX + CARD_ANSWER_SECTION_PADDING_TOP_PX;

function parseDeckId(raw: string | string[] | undefined): number | null {
  const v = Array.isArray(raw) ? raw[0] : raw;
  if (!v) {
    return null;
  }
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function parseParamInt(raw: string | string[] | undefined): number | null {
  const v = Array.isArray(raw) ? raw[0] : raw;
  if (v == null || v === '') {
    return null;
  }
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : null;
}

function parsePhaseParam(raw: string | string[] | undefined): 'first' | 'second' | null {
  const v = Array.isArray(raw) ? raw[0] : raw;
  if (v === 'first' || v === 'second') {
    return v;
  }
  return null;
}

export default function DeckPlaybackModal() {
  /** Prevent display sleep from system timeout while this screen is open (released on unmount). */
  useKeepAwake('phrazzy-deck-playback');

  const theme = useTheme();
  const router = useRouter();
  const params = useLocalSearchParams<{
    deckId?: string;
    facesSwapped?: string;
    cardIdx?: string;
    phase?: string;
    secs?: string;
  }>();
  const deckId = parseDeckId(params.deckId);
  const facesSwapped = params.facesSwapped === '1';

  const loadDeck = useFlashcardsStore((s) => s.loadDeck);
  const updateCard = useFlashcardsStore((s) => s.updateCard);
  const selectedDeck = useFlashcardsStore((s) => s.selectedDeck);
  const selectedDeckCards = useFlashcardsStore((s) => s.selectedDeckCards);
  const reviewCardOrderByDeckId = useFlashcardsStore((s) => s.reviewCardOrderByDeckId);
  const isLoading = useFlashcardsStore((s) => s.isLoading);

  const replaceSession = useDeckPlaybackSessionStore((s) => s.replaceSession);
  const setIsPlaying = useDeckPlaybackSessionStore((s) => s.setIsPlaying);
  const setSpeechEnabled = useDeckPlaybackSessionStore((s) => s.setSpeechEnabled);
  const setSpeechIncludeEnglish = useDeckPlaybackSessionStore((s) => s.setSpeechIncludeEnglish);
  const setSecondsPerPhase = useDeckPlaybackSessionStore((s) => s.setSecondsPerPhase);
  const setCardPickerVisible = useDeckPlaybackSessionStore((s) => s.setCardPickerVisible);
  const setEditModalVisible = useDeckPlaybackSessionStore((s) => s.setEditModalVisible);
  const togglePlaybackSkipForCardIdStore = useDeckPlaybackSessionStore((s) => s.togglePlaybackSkipForCardId);
  const jumpToPlayableIndex = useDeckPlaybackSessionStore((s) => s.jumpToPlayableIndex);
  const goPrevCard = useDeckPlaybackSessionStore((s) => s.goPrevCard);
  const goNextCard = useDeckPlaybackSessionStore((s) => s.goNextCard);
  const revealAnswerStore = useDeckPlaybackSessionStore((s) => s.revealAnswer);
  const resetPlaybackSession = useDeckPlaybackSessionStore((s) => s.reset);

  const skippedIds = useDeckPlaybackSessionStore((s) => s.skippedIds);
  const cardIndex = useDeckPlaybackSessionStore((s) => s.cardIndex);
  const phase = useDeckPlaybackSessionStore((s) => s.phase);
  const isPlaying = useDeckPlaybackSessionStore((s) => s.isPlaying);
  const secondsPerPhase = useDeckPlaybackSessionStore((s) => s.secondsPerPhase);
  const cardPickerVisible = useDeckPlaybackSessionStore((s) => s.cardPickerVisible);
  const editModalVisible = useDeckPlaybackSessionStore((s) => s.editModalVisible);
  const speechEnabled = useDeckPlaybackSessionStore((s) => s.speechEnabled);
  const speechIncludeEnglish = useDeckPlaybackSessionStore((s) => s.speechIncludeEnglish);

  const bootstrapRef = useRef(false);
  const prevDeckIdForBootstrapRef = useRef<number | null>(null);
  const detachOnHardwareBackRef = useRef(false);
  const cardScrollRef = useRef<ComponentRef<typeof GestureScrollView>>(null);
  const promptBlockHeightRef = useRef(0);
  /** While card list or edit modal is open we pause; restore this when overlay closes. */
  const isPlayingBeforeOverlayRef = useRef<boolean | null>(null);
  const startCardIdx = parseParamInt(params.cardIdx);
  const startPhase = parsePhaseParam(params.phase);
  const startSecs = parseParamInt(params.secs);

  useEffect(() => {
    if (deckId != null) {
      void loadDeck(deckId);
    }
  }, [deckId, loadDeck]);

  useEffect(() => {
    if (deckId == null) {
      return;
    }
    const prev = prevDeckIdForBootstrapRef.current;
    if (prev != null && prev !== deckId) {
      bootstrapRef.current = false;
      resetPlaybackSession();
    }
    prevDeckIdForBootstrapRef.current = deckId;
  }, [deckId, resetPlaybackSession]);

  useEffect(() => {
    return () => {
      if (detachOnHardwareBackRef.current) {
        detachOnHardwareBackRef.current = false;
        return;
      }
      useDeckPlaybackSessionStore.getState().reset();
    };
  }, []);

  useEffect(() => {
    if (Platform.OS !== 'android' || deckId == null) {
      return;
    }
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      const st = useDeckPlaybackSessionStore.getState();
      if (st.cardPickerVisible || st.editModalVisible) {
        return false;
      }
      if (!st.active || st.deckId !== deckId) {
        return false;
      }
      detachOnHardwareBackRef.current = true;
      st.setDetached(true);
      router.back();
      return true;
    });
    return () => sub.remove();
  }, [deckId, router]);

  const orderedDeckCards: Card[] = useMemo(() => {
    if (deckId == null || selectedDeck?.id !== deckId || isLoading) {
      return [];
    }
    return applySessionReviewOrder(deckId, true, selectedDeckCards, [], reviewCardOrderByDeckId);
  }, [deckId, selectedDeck?.id, isLoading, selectedDeckCards, reviewCardOrderByDeckId]);

  const deckTitle = selectedDeck?.id === deckId ? selectedDeck.title : 'Deck';
  const ready = deckId != null && !isLoading && selectedDeck?.id === deckId;

  const skippedPlaybackCardIds = useMemo(() => selectSkippedIdSet(skippedIds), [skippedIds]);

  const playableCards: Card[] = useMemo(
    () => selectPlayableCards({ orderedCards: orderedDeckCards, skippedIds }),
    [orderedDeckCards, skippedIds],
  );

  useEffect(() => {
    if (!ready || deckId == null) {
      return;
    }
    const st = useDeckPlaybackSessionStore.getState();
    if (!st.active || st.deckId !== deckId) {
      return;
    }
    st.setOrderedCards(orderedDeckCards);
  }, [ready, deckId, orderedDeckCards]);

  const current = playableCards[cardIndex];
  const prompt = current ? (facesSwapped ? current.back : current.front) : '';
  const answer = current ? (facesSwapped ? current.front : current.back) : '';
  const speechUsable = isPlaybackSpeechAvailable();

  useEffect(() => {
    if (deckId == null) {
      router.back();
    }
  }, [deckId, router]);

  const sessionDetached = useDeckPlaybackSessionStore((s) => s.detached);

  useLayoutEffect(() => {
    if (!ready || orderedDeckCards.length === 0 || deckId == null) {
      return;
    }
    const st = useDeckPlaybackSessionStore.getState();
    if (st.active && st.deckId === deckId && st.detached) {
      st.setDetached(false);
      st.setOrderedCards(orderedDeckCards);
      bootstrapRef.current = true;
      return;
    }
    if (bootstrapRef.current) {
      return;
    }
    bootstrapRef.current = true;

    let nextCardIndex = 0;
    let nextPhase: 'first' | 'second' = 'first';
    let nextSeconds = 5;
    if (startCardIdx != null && startPhase != null) {
      nextCardIndex = Math.max(0, Math.min(startCardIdx, orderedDeckCards.length - 1));
      nextPhase = startPhase;
      if (startSecs != null && (SECONDS_OPTIONS as readonly number[]).includes(startSecs)) {
        nextSeconds = startSecs;
      }
    }
    const prevSpeech = st.active && st.deckId === deckId ? st.speechEnabled : false;
    const prevIncludeEnglish = st.active && st.deckId === deckId ? st.speechIncludeEnglish : true;
    replaceSession({
      deckId,
      facesSwapped,
      orderedCards: orderedDeckCards,
      skippedIds: [],
      cardIndex: nextCardIndex,
      phase: nextPhase,
      isPlaying: true,
      secondsPerPhase: nextSeconds,
      speechEnabled: prevSpeech,
      speechIncludeEnglish: prevIncludeEnglish,
      playbackHydrated: true,
      cardPickerVisible: false,
      editModalVisible: false,
    });
  }, [
    ready,
    orderedDeckCards,
    deckId,
    facesSwapped,
    startCardIdx,
    startPhase,
    startSecs,
    replaceSession,
    sessionDetached,
  ]);

  const pausePlaybackForOverlay = useCallback(() => {
    playbackSpeechStop();
    setIsPlaying((was) => {
      isPlayingBeforeOverlayRef.current = was;
      return false;
    });
  }, [setIsPlaying]);

  const resumePlaybackAfterOverlay = useCallback(() => {
    const saved = isPlayingBeforeOverlayRef.current;
    if (saved === null) {
      return;
    }
    isPlayingBeforeOverlayRef.current = null;
    setIsPlaying(saved);
  }, [setIsPlaying]);

  const openCardPicker = useCallback(() => {
    pausePlaybackForOverlay();
    setCardPickerVisible(true);
  }, [pausePlaybackForOverlay, setCardPickerVisible]);

  const closeCardPicker = useCallback(() => {
    setCardPickerVisible(false);
    resumePlaybackAfterOverlay();
  }, [resumePlaybackAfterOverlay, setCardPickerVisible]);

  const openEditCard = useCallback(() => {
    pausePlaybackForOverlay();
    setEditModalVisible(true);
  }, [pausePlaybackForOverlay, setEditModalVisible]);

  const closeEditModal = useCallback(() => {
    setEditModalVisible(false);
    resumePlaybackAfterOverlay();
  }, [resumePlaybackAfterOverlay, setEditModalVisible]);

  const saveEditedCard = useCallback(
    async (front: string, back: string) => {
      if (!current || deckId == null) {
        return;
      }
      await updateCard(current.id, deckId, front, back);
    },
    [current, deckId, updateCard],
  );

  useEffect(() => {
    resumePlaybackAfterOverlay();
    setEditModalVisible(false);
  }, [cardIndex, resumePlaybackAfterOverlay, setEditModalVisible]);

  useLayoutEffect(() => {
    cardScrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [cardIndex]);

  useLayoutEffect(() => {
    if (phase !== 'second') {
      return;
    }
    const y = promptBlockHeightRef.current + SCROLL_PAST_PROMPT_OFFSET_PX;
    const scrollToAnswer = () => {
      cardScrollRef.current?.scrollTo({ y: Math.max(0, y - 6), animated: true });
    };
    requestAnimationFrame(() => {
      requestAnimationFrame(scrollToAnswer);
    });
  }, [phase, answer, cardIndex, prompt]);

  const goPrev = useCallback(() => {
    if (playableCards.length === 0) {
      return;
    }
    playbackSpeechStop();
    goPrevCard();
  }, [playableCards.length, goPrevCard]);

  const goNext = useCallback(() => {
    if (playableCards.length === 0) {
      return;
    }
    playbackSpeechStop();
    goNextCard();
  }, [playableCards.length, goNextCard]);

  const togglePlay = useCallback(() => {
    setIsPlaying((p) => {
      if (p) {
        playbackSpeechStop();
      }
      return !p;
    });
  }, [setIsPlaying]);

  const onCardAreaPress = useCallback(() => {
    if (cardPickerVisible || editModalVisible) {
      return;
    }
    if (phase === 'first') {
      playbackSpeechStop();
      revealAnswerStore();
      return;
    }
    if (playableCards.length === 0) {
      return;
    }
    playbackSpeechStop();
    goNextCard();
  }, [
    phase,
    cardPickerVisible,
    editModalVisible,
    revealAnswerStore,
    playableCards.length,
    goNextCard,
  ]);

  const togglePlaybackSkipForCardId = useCallback(
    (cardId: number) => {
      playbackSpeechStop();
      togglePlaybackSkipForCardIdStore(cardId);
    },
    [togglePlaybackSkipForCardIdStore],
  );

  const jumpToCard = useCallback(
    (index: number) => {
      if (index < 0 || index >= playableCards.length) {
        return;
      }
      playbackSpeechStop();
      jumpToPlayableIndex(index);
      resumePlaybackAfterOverlay();
    },
    [playableCards.length, jumpToPlayableIndex, resumePlaybackAfterOverlay],
  );

  const currentSkippedForPlayback = Boolean(current && skippedPlaybackCardIds.has(current.id));

  if (deckId == null) {
    return null;
  }

  return (
    <>
      <Stack.Screen options={{ title: `${deckTitle} — playback` }} />
      <SafeAreaView style={[styles.root, { backgroundColor: theme.background }]} edges={['bottom']}>
        {!ready ? (
          <ActivityIndicator style={styles.spinner} color={theme.text} />
        ) : orderedDeckCards.length === 0 ? (
          <ThemedText type="small">No cards in this deck.</ThemedText>
        ) : playableCards.length === 0 ? (
          <View style={[styles.playbackScreenFill, styles.allSkippedWrap]}>
            <ThemedText type="small" themeColor="textSecondary" style={styles.allSkippedText}>
              All cards are skipped for this playback session. Open the list and include a card to continue.
            </ThemedText>
            <Pressable
              style={[styles.allSkippedButton, { borderColor: theme.text, backgroundColor: theme.background }]}
              onPress={openCardPicker}
              accessibilityRole="button"
              accessibilityLabel="Open card list">
              <ThemedText type="smallBold">Open card list</ThemedText>
            </Pressable>
          </View>
        ) : (
          <>
            <View style={styles.playbackScreenFill}>
              <View style={styles.playbackColumn}>
                <View style={styles.playbackTop}>
                  <ThemedText type="small" themeColor="textSecondary" style={styles.counter}>
                    Card {cardIndex + 1} / {playableCards.length}
                  </ThemedText>

                  <View style={[styles.cardArea, { borderColor: theme.textSecondary }]}>
                  <GestureScrollView
                    ref={cardScrollRef}
                    style={styles.cardScrollFlex}
                    contentContainerStyle={styles.cardScroll}
                    keyboardShouldPersistTaps="handled"
                    showsVerticalScrollIndicator>
                    <GHPressable
                      disabled={cardPickerVisible || editModalVisible}
                      onPress={onCardAreaPress}
                      unstable_pressDelay={100}
                      style={styles.cardFacePressable}
                      accessibilityRole="button"
                      accessibilityLabel={
                        phase === 'first' ? 'Show answer' : 'Next card'
                      }
                      accessibilityHint={
                        phase === 'first'
                          ? 'Reveals the answer side. You can also wait for playback to continue automatically. A second tap after the answer is shown goes to the next card.'
                          : 'Goes to the next card, same as the skip forward control. You can also wait for playback to continue automatically.'
                      }>
                    <View
                      collapsable={false}
                      onLayout={(e) => {
                        promptBlockHeightRef.current = e.nativeEvent.layout.height;
                      }}>
                      <ThemedText type="subtitle" style={styles.primaryText}>
                        {prompt}
                      </ThemedText>
                    </View>
                    {phase === 'second' ? (
                      <View style={styles.secondPhraseSection}>
                        <ThemedText type="default" themeColor="textSecondary" style={styles.secondaryText}>
                          {answer}
                        </ThemedText>
                      </View>
                    ) : null}
                    </GHPressable>
                  </GestureScrollView>
                  <View style={[styles.cardActionsRow, { borderTopColor: theme.textSecondary }]}>
                    <View style={styles.cardActionsLeft}>
                      {current != null ? (
                        <Pressable
                          style={[
                            styles.cardActionFab,
                            {
                              borderColor: theme.textSecondary,
                              backgroundColor: currentSkippedForPlayback ? theme.backgroundSelected : theme.background,
                            },
                          ]}
                          onPress={() => togglePlaybackSkipForCardId(current.id)}
                          accessibilityRole="button"
                          accessibilityLabel={
                            currentSkippedForPlayback
                              ? 'Include card in this playback again'
                              : 'Remove card from this playback'
                          }>
                          <Feather
                            name={currentSkippedForPlayback ? 'x' : 'trash-2'}
                            size={22}
                            color={theme.text}
                          />
                        </Pressable>
                      ) : null}
                    </View>
                    <View style={styles.cardActionsRight}>
                    {speechUsable ? (
                      <>
                        <Pressable
                          style={[
                            styles.cardActionFab,
                            {
                              borderColor: theme.textSecondary,
                              backgroundColor: theme.background,
                            },
                          ]}
                          onPress={() => {
                            playbackSpeechStop();
                            setSpeechEnabled((v) => !v);
                          }}
                          accessibilityRole="button"
                          accessibilityLabel={speechEnabled ? 'Turn off spoken text' : 'Speak card text aloud'}>
                          <Feather name={speechEnabled ? 'volume-2' : 'volume-x'} size={22} color={theme.text} />
                        </Pressable>
                        <Pressable
                          style={[
                            styles.cardActionFab,
                            {
                              borderColor: theme.textSecondary,
                              backgroundColor: speechIncludeEnglish
                                ? theme.backgroundElement
                                : theme.background,
                            },
                          ]}
                          onPress={() => {
                            playbackSpeechStop();
                            setSpeechIncludeEnglish((v) => !v);
                          }}
                          accessibilityRole="button"
                          accessibilityLabel={
                            speechIncludeEnglish
                              ? 'English included in speech. Tap to skip English.'
                              : 'English skipped in speech. Tap to include English.'
                          }
                          accessibilityHint="Toggles whether Latin (English) words are spoken in mixed-language cards.">
                          <ThemedText
                            type="smallBold"
                            style={[styles.englishSpeechToggleLabel, { color: theme.text }]}>
                            EN
                          </ThemedText>
                        </Pressable>
                      </>
                    ) : null}
                    <Pressable
                      style={[
                        styles.cardActionFab,
                        {
                          borderColor: theme.textSecondary,
                          backgroundColor: theme.background,
                        },
                      ]}
                      onPress={openCardPicker}
                      accessibilityRole="button"
                      accessibilityLabel="Jump to card">
                      <Feather name="list" size={22} color={theme.text} />
                    </Pressable>
                    <Pressable
                      style={[
                        styles.cardActionFab,
                        {
                          borderColor: theme.textSecondary,
                          backgroundColor: theme.background,
                        },
                      ]}
                      onPress={openEditCard}
                      accessibilityRole="button"
                      accessibilityLabel="Edit card">
                      <Feather name="edit-2" size={22} color={theme.text} />
                    </Pressable>
                    </View>
                  </View>
                  </View>
                </View>

                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  style={styles.secondsScroll}
                  contentContainerStyle={styles.secondsRow}>
                  {SECONDS_OPTIONS.map((s) => (
                    <Pressable
                      key={s}
                      style={[
                        styles.secondChip,
                        {
                          borderColor: theme.textSecondary,
                          backgroundColor: secondsPerPhase === s ? theme.backgroundElement : 'transparent',
                        },
                      ]}
                      onPress={() => setSecondsPerPhase(s)}>
                      <ThemedText type="small" style={styles.secondChipLabel}>
                        {s}s
                      </ThemedText>
                    </Pressable>
                  ))}
                </ScrollView>

                <View style={styles.controls}>
                  <Pressable
                    style={[styles.controlBtn, { borderColor: theme.textSecondary }]}
                    onPress={goPrev}
                    accessibilityRole="button"
                    accessibilityLabel="Previous card">
                    <Feather name="skip-back" size={26} color={theme.text} />
                  </Pressable>
                  <Pressable
                    style={[styles.controlBtn, styles.controlBtnPrimary, { borderColor: theme.text }]}
                    onPress={togglePlay}
                    accessibilityRole="button"
                    accessibilityLabel={isPlaying ? 'Pause' : 'Play'}>
                    <Feather name={isPlaying ? 'pause' : 'play'} size={28} color={theme.text} />
                  </Pressable>
                  <Pressable
                    style={[styles.controlBtn, { borderColor: theme.textSecondary }]}
                    onPress={goNext}
                    accessibilityRole="button"
                    accessibilityLabel="Next card">
                    <Feather name="skip-forward" size={26} color={theme.text} />
                  </Pressable>
                </View>
              </View>
            </View>

            <EditCardModal
              visible={editModalVisible && current != null}
              cardId={current?.id ?? null}
              initialFront={current?.front ?? ''}
              initialBack={current?.back ?? ''}
              onRequestClose={closeEditModal}
              onSave={saveEditedCard}
            />

            <Modal
              visible={cardPickerVisible}
              animationType="fade"
              transparent
              onRequestClose={closeCardPicker}>
              <View style={styles.modalRoot}>
                <Pressable
                  style={[styles.modalBackdrop, { backgroundColor: 'rgba(0,0,0,0.45)' }]}
                  onPress={closeCardPicker}
                  accessibilityRole="button"
                  accessibilityLabel="Close card list"
                />
                <View style={[styles.modalSheet, { backgroundColor: theme.background, borderColor: theme.textSecondary }]}>
                  <View style={styles.modalHeaderRow}>
                    <ThemedText type="subtitle" style={styles.modalHeaderTitle}>
                      Cards
                    </ThemedText>
                    <Pressable
                      style={[styles.modalHeaderIconButton, { borderColor: theme.textSecondary }]}
                      onPress={closeCardPicker}
                      accessibilityRole="button"
                      accessibilityLabel="Close card list">
                      <Feather name="x" size={22} color={theme.text} />
                    </Pressable>
                  </View>
                  <FlatList
                    data={orderedDeckCards}
                    keyExtractor={(item) => String(item.id)}
                    keyboardShouldPersistTaps="handled"
                    contentContainerStyle={styles.modalListContent}
                    renderItem={({ item, index }) => {
                      const preview = facesSwapped ? item.back : item.front;
                      const playableIndex = playableCards.findIndex((c) => c.id === item.id);
                      const isCurrent = playableIndex >= 0 && playableIndex === cardIndex;
                      const skippedRow = skippedPlaybackCardIds.has(item.id);
                      return (
                        <View
                          style={[
                            styles.modalRow,
                            {
                              borderColor: theme.textSecondary,
                              backgroundColor: isCurrent ? theme.backgroundSelected : 'transparent',
                            },
                          ]}>
                          <Pressable
                            style={[
                              styles.modalRowSkipFab,
                              {
                                borderColor: theme.textSecondary,
                                backgroundColor: skippedRow ? theme.backgroundSelected : theme.background,
                              },
                            ]}
                            onPress={() => togglePlaybackSkipForCardId(item.id)}
                            accessibilityRole="button"
                            accessibilityLabel={
                              skippedRow ? 'Include card in this playback again' : 'Remove card from this playback'
                            }>
                            <Feather name={skippedRow ? 'x' : 'trash-2'} size={20} color={theme.text} />
                          </Pressable>
                          <Pressable
                            style={styles.modalRowTap}
                            onPress={() => {
                              if (playableIndex >= 0) {
                                jumpToCard(playableIndex);
                              }
                            }}
                            disabled={playableIndex < 0}
                            accessibilityRole="button"
                            accessibilityLabel={`Card ${index + 1}: ${preview.slice(0, 80)}`}>
                            <ThemedText type="smallBold" style={styles.modalRowIndex}>
                              {index + 1}
                            </ThemedText>
                            <ThemedText type="small" numberOfLines={2} ellipsizeMode="tail" style={styles.modalRowText}>
                              {preview}
                            </ThemedText>
                          </Pressable>
                        </View>
                      );
                    }}
                  />
                </View>
              </View>
            </Modal>
          </>
        )}
      </SafeAreaView>
    </>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    flexDirection: 'column',
    padding: 16,
  },
  playbackScreenFill: {
    flex: 1,
    flexBasis: 0,
    flexDirection: 'column',
    minHeight: 0,
    minWidth: 0,
  },
  playbackColumn: {
    flex: 1,
    flexBasis: 0,
    flexDirection: 'column',
    minHeight: 0,
    minWidth: 0,
    gap: 12,
  },
  playbackTop: {
    flex: 1,
    flexBasis: 0,
    flexDirection: 'column',
    minHeight: 0,
    minWidth: 0,
    gap: 8,
  },
  secondsScroll: {
    flexGrow: 0,
    flexShrink: 0,
  },
  spinner: {
    marginTop: 24,
  },
  counter: {
    flexShrink: 0,
    textAlign: 'center',
  },
  cardArea: {
    flex: 1,
    flexBasis: 0,
    flexDirection: 'column',
    minHeight: 0,
    minWidth: 0,
    borderWidth: 1,
    borderRadius: 12,
    overflow: 'hidden',
  },
  cardScrollFlex: {
    flex: 1,
    minHeight: 0,
  },
  cardScroll: {
    flexGrow: 1,
    padding: 16,
    paddingBottom: 20,
    gap: CARD_BETWEEN_PHRASES_GAP_PX,
  },
  cardFacePressable: {
    flexGrow: 1,
  },
  secondPhraseSection: {
    paddingTop: CARD_ANSWER_SECTION_PADDING_TOP_PX,
  },
  cardActionsRow: {
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 6,
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  cardActionsLeft: {
    flexShrink: 0,
    paddingLeft: 2,
  },
  cardActionsRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 0,
  },
  allSkippedWrap: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 24,
    gap: 16,
  },
  allSkippedText: {
    textAlign: 'center',
    lineHeight: 22,
  },
  allSkippedButton: {
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 20,
  },
  cardActionFab: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  englishSpeechToggleLabel: {
    fontSize: 12,
    letterSpacing: 0.5,
  },
  modalRoot: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 20,
    paddingVertical: 24,
  },
  modalBackdrop: {
    ...StyleSheet.absoluteFillObject,
  },
  modalSheet: {
    width: '100%',
    maxHeight: '72%',
    borderRadius: 16,
    borderWidth: 1,
    padding: 12,
    overflow: 'hidden',
  },
  modalHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 8,
    paddingHorizontal: 2,
  },
  modalHeaderTitle: {
    flex: 1,
    minWidth: 0,
  },
  modalHeaderIconButton: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: 10,
  },
  modalListContent: {
    paddingBottom: 8,
    gap: 8,
  },
  modalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
  },
  modalRowSkipFab: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  modalRowTap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    minWidth: 0,
  },
  modalRowIndex: {
    minWidth: 28,
  },
  modalRowText: {
    flex: 1,
    minWidth: 0,
  },
  primaryText: {
    lineHeight: 32,
  },
  secondaryText: {
    lineHeight: 26,
  },
  secondsRow: {
    flexDirection: 'row',
    gap: 8,
    paddingVertical: 6,
    alignItems: 'center',
  },
  /** ~3× previous compact height (~24px → ~72px). */
  secondChip: {
    minHeight: 72,
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondChipLabel: {
    fontSize: 15,
    lineHeight: 22,
    fontWeight: '600',
  },
  controls: {
    flexGrow: 0,
    flexShrink: 0,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 20,
    paddingVertical: 8,
  },
  controlBtn: {
    minWidth: 52,
    minHeight: 52,
    borderRadius: 26,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  controlBtnPrimary: {
    minWidth: 64,
    minHeight: 64,
    borderRadius: 32,
  },
});
