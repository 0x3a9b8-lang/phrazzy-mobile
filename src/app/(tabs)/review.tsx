import { Feather, Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import {
  createRef,
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type RefObject,
} from 'react';
import { FlatList, Modal, Platform, Pressable, StyleSheet, Switch, View } from 'react-native';
import { Pressable as GHPressable } from 'react-native-gesture-handler';
import Swipeable, { type SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable';
import { SafeAreaView } from 'react-native-safe-area-context';

import { EditCardModal } from '@/components/edit-card-modal';
import { ThemedText } from '@/components/themed-text';
import {
  clearDeckPlaybackCheckpoint,
  getDeckPlaybackCheckpoint,
  type DeckPlaybackCheckpoint,
} from '@/data/db';
import { useTheme } from '@/hooks/use-theme';
import {
  isPlaybackSpeechAvailable,
  playbackSpeechSpeak,
  playbackSpeechStop,
} from '@/lib/playback-speech';
import { applySessionReviewOrder, useFlashcardsStore } from '@/store/flashcards-store';
import type { Card, ReviewGrade } from '@/types/models';

const reviewButtons: { label: string; grade: ReviewGrade }[] = [
  { label: 'Again', grade: 1 },
  { label: 'Hard', grade: 3 },
  { label: 'Good', grade: 4 },
  { label: 'Easy', grade: 5 },
];

function parseDeckId(value: string | string[] | undefined): number | null {
  const input = Array.isArray(value) ? value[0] : value;
  if (!input) {
    return null;
  }
  const parsed = Number(input);
  return Number.isNaN(parsed) ? null : parsed;
}

type ReviewDeckListRowProps = {
  item: Card;
  isExpanded: boolean;
  facesSwapped: boolean;
  borderColor: string;
  iconColor: string;
  speechUsable: boolean;
  onToggleExpand: (cardId: number) => void;
  onEditCard: (card: Card) => void;
  onSpeakSnippet: (text: string) => void;
};

const ReviewDeckListRow = memo(function ReviewDeckListRow({
  item,
  isExpanded,
  facesSwapped,
  borderColor,
  iconColor,
  speechUsable,
  onToggleExpand,
  onEditCard,
  onSpeakSnippet,
}: ReviewDeckListRowProps) {
  const prompt = facesSwapped ? item.back : item.front;
  const answer = facesSwapped ? item.front : item.back;
  return (
    <View style={[styles.reviewCardShell, { borderColor }]}>
      <View style={styles.reviewCardInner}>
        <View style={styles.reviewCardMainRow}>
          <GHPressable
            style={styles.reviewCardTapArea}
            unstable_pressDelay={0}
            cancelable={false}
            onPress={() => onToggleExpand(item.id)}
            accessibilityRole="button"
            accessibilityLabel={isExpanded ? 'Hide answer' : 'Show answer'}>
            <View pointerEvents="none" style={styles.reviewCardBodyInner}>
              <ThemedText type="smallBold">{prompt}</ThemedText>
              {isExpanded ? (
                <ThemedText type="small" themeColor="textSecondary">
                  {answer}
                </ThemedText>
              ) : (
                <ThemedText type="small" themeColor="textSecondary">
                  Tap to reveal answer
                </ThemedText>
              )}
            </View>
          </GHPressable>
          <View style={styles.reviewCardActionsCol}>
            <GHPressable
              style={[styles.reviewCardSideBtn, { borderColor }]}
              unstable_pressDelay={0}
              cancelable={false}
              onPress={() => onEditCard(item)}
              accessibilityRole="button"
              accessibilityLabel="Edit card">
              <Feather name="edit-2" size={20} color={iconColor} />
            </GHPressable>
            {speechUsable ? (
              <GHPressable
                style={[styles.reviewCardSideBtn, { borderColor }]}
                unstable_pressDelay={0}
                cancelable={false}
                onPress={() => onSpeakSnippet(isExpanded ? answer : prompt)}
                accessibilityRole="button"
                accessibilityLabel={isExpanded ? 'Speak answer aloud' : 'Speak prompt aloud'}>
                <Feather name="play" size={20} color={iconColor} />
              </GHPressable>
            ) : null}
          </View>
        </View>
      </View>
    </View>
  );
});

export default function ReviewScreen() {
  const theme = useTheme();
  const params = useLocalSearchParams<{ deckId?: string }>();
  const routeDeckId = parseDeckId(params.deckId);
  const [showAnswer, setShowAnswer] = useState(false);
  const [expandedCardIds, setExpandedCardIds] = useState<number[]>([]);
  /** Swap prompt/answer sides in Review (persisted in SQLite). */
  const facesSwapped = useFlashcardsStore((state) => state.reviewFacesSwapped);
  const setReviewFacesSwapped = useFlashcardsStore((state) => state.setReviewFacesSwapped);
  const [playbackChoiceVisible, setPlaybackChoiceVisible] = useState(false);
  const [playbackChoiceCheckpoint, setPlaybackChoiceCheckpoint] = useState<DeckPlaybackCheckpoint | null>(null);
  const [editingCard, setEditingCard] = useState<Card | null>(null);
  const decks = useFlashcardsStore((state) => state.decks);
  const dueCards = useFlashcardsStore((state) => state.dueCards);
  const selectedDeck = useFlashcardsStore((state) => state.selectedDeck);
  const selectedDeckCards = useFlashcardsStore((state) => state.selectedDeckCards);
  const activeReviewDeckId = useFlashcardsStore((state) => state.activeReviewDeckId);
  const setActiveReviewDeckId = useFlashcardsStore((state) => state.setActiveReviewDeckId);
  const hidePreviousCardOnExpand = useFlashcardsStore((state) => state.hidePreviousCardOnExpand);
  const loadDeck = useFlashcardsStore((state) => state.loadDeck);
  const loadDueCards = useFlashcardsStore((state) => state.loadDueCards);
  const submitReview = useFlashcardsStore((state) => state.submitReview);
  const updateCard = useFlashcardsStore((state) => state.updateCard);
  const isLoading = useFlashcardsStore((state) => state.isLoading);
  const reviewCardOrderByDeckId = useFlashcardsStore((state) => state.reviewCardOrderByDeckId);
  const shuffleReviewDeck = useFlashcardsStore((state) => state.shuffleReviewDeck);
  const deleteCard = useFlashcardsStore((state) => state.deleteCard);
  const deleteAlsoRemoveLinkedZip = useFlashcardsStore((state) => state.deleteAlsoRemoveLinkedZip);
  const deckId = routeDeckId ?? activeReviewDeckId;
  const speechUsable = isPlaybackSpeechAvailable();

  const swipeRefsByCardId = useRef(new Map<number, RefObject<SwipeableMethods | null>>());
  const swipeRefForCard = useCallback((cardId: number) => {
    const m = swipeRefsByCardId.current;
    let r = m.get(cardId);
    if (!r) {
      r = createRef<SwipeableMethods | null>();
      m.set(cardId, r);
    }
    return r;
  }, []);

  const [deleteCardTarget, setDeleteCardTarget] = useState<Card | null>(null);
  const [alsoRemoveCardFromFile, setAlsoRemoveCardFromFile] = useState(false);

  useEffect(() => {
    return () => {
      playbackSpeechStop();
    };
  }, []);

  useEffect(() => {
    if (routeDeckId) {
      setActiveReviewDeckId(routeDeckId);
    }
  }, [routeDeckId, setActiveReviewDeckId]);

  useEffect(() => {
    if (deckId) {
      void loadDeck(deckId);
      return;
    }
    void loadDueCards();
  }, [deckId, loadDeck, loadDueCards]);

  useEffect(() => {
    // Reset reveal state when switching decks so previous card UI cannot leak visually.
    setShowAnswer(false);
    setExpandedCardIds([]);
  }, [deckId]);

  useEffect(() => {
    if (deleteCardTarget) {
      setAlsoRemoveCardFromFile(deleteAlsoRemoveLinkedZip);
    }
  }, [deleteCardTarget, deleteAlsoRemoveLinkedZip]);

  const isSelectedDeckReady = deckId ? selectedDeck?.id === deckId && !isLoading : true;
  const cards = useMemo(
    () =>
      applySessionReviewOrder(deckId, isSelectedDeckReady, selectedDeckCards, dueCards, reviewCardOrderByDeckId),
    [deckId, isSelectedDeckReady, selectedDeckCards, dueCards, reviewCardOrderByDeckId],
  );
  const card = cards[0];
  const requestedDeckTitle = deckId ? decks.find((deck) => deck.id === deckId)?.title ?? null : null;
  const collectionLabel = deckId
    ? isSelectedDeckReady
      ? (selectedDeck?.title ?? requestedDeckTitle ?? `deck #${deckId}`)
      : (requestedDeckTitle ?? `deck #${deckId}`) + ' (loading...)'
    : 'all due cards';

  const toggleCardExpansion = useCallback(
    (cardId: number) => {
      setExpandedCardIds((current) => {
        if (hidePreviousCardOnExpand) {
          return current[0] === cardId ? [] : [cardId];
        }
        return current.includes(cardId) ? current.filter((id) => id !== cardId) : [...current, cardId];
      });
    },
    [hidePreviousCardOnExpand],
  );

  const handleReview = useCallback(
    async (grade: ReviewGrade) => {
      if (!card) {
        return;
      }
      await submitReview(card, grade);
      setShowAnswer(false);
    },
    [card, submitReview],
  );

  const swapFrontBack = useCallback(() => {
    void setReviewFacesSwapped(!facesSwapped);
  }, [facesSwapped, setReviewFacesSwapped]);

  const shuffleDeckCards = useCallback(() => {
    if (deckId == null) {
      return;
    }
    shuffleReviewDeck(deckId, cards);
  }, [deckId, shuffleReviewDeck, cards]);

  const resetExpandedCards = useCallback(() => {
    setExpandedCardIds([]);
    setShowAnswer(false);
  }, []);

  const saveEditedReviewCard = useCallback(
    async (front: string, back: string) => {
      if (!editingCard) {
        return;
      }
      await updateCard(editingCard.id, editingCard.deckId, front, back);
    },
    [editingCard, updateCard],
  );

  const speakReviewSnippet = useCallback(
    (text: string) => {
      const t = text.trim();
      if (!t || !speechUsable) {
        return;
      }
      playbackSpeechSpeak(t);
    },
    [speechUsable],
  );

  const openPlayback = useCallback(async () => {
    if (deckId == null) {
      return;
    }
    const baseParams = {
      deckId: String(deckId),
      facesSwapped: facesSwapped ? '1' : '0',
    } as const;
    const checkpoint = await getDeckPlaybackCheckpoint(deckId, facesSwapped, cards.length);
    if (!checkpoint) {
      router.push({ pathname: '/deck-playback', params: baseParams });
      return;
    }
    setPlaybackChoiceCheckpoint(checkpoint);
    setPlaybackChoiceVisible(true);
  }, [deckId, facesSwapped, cards.length]);

  const dismissPlaybackChoice = useCallback(() => {
    setPlaybackChoiceVisible(false);
    setPlaybackChoiceCheckpoint(null);
  }, []);

  const confirmPlaybackStartOver = useCallback(() => {
    if (deckId == null) {
      return;
    }
    const baseParams = {
      deckId: String(deckId),
      facesSwapped: facesSwapped ? '1' : '0',
    } as const;
    void clearDeckPlaybackCheckpoint(deckId, facesSwapped);
    dismissPlaybackChoice();
    router.push({ pathname: '/deck-playback', params: baseParams });
  }, [deckId, facesSwapped, dismissPlaybackChoice]);

  const confirmPlaybackContinue = useCallback(() => {
    if (deckId == null || !playbackChoiceCheckpoint) {
      return;
    }
    const baseParams = {
      deckId: String(deckId),
      facesSwapped: facesSwapped ? '1' : '0',
      cardIdx: String(playbackChoiceCheckpoint.cardIndex),
      phase: playbackChoiceCheckpoint.phase,
      secs: String(playbackChoiceCheckpoint.secondsPerPhase),
    };
    dismissPlaybackChoice();
    router.push({ pathname: '/deck-playback', params: baseParams });
  }, [deckId, facesSwapped, playbackChoiceCheckpoint, dismissPlaybackChoice]);

  const canOpenPlayback = Boolean(deckId && isSelectedDeckReady && cards.length > 0);
  const canShuffleDeck = Boolean(deckId && isSelectedDeckReady && cards.length > 1);
  const canAddCard = Boolean(deckId && isSelectedDeckReady);

  const openNewCard = useCallback(() => {
    if (deckId == null) {
      return;
    }
    router.push({
      pathname: '/new-card',
      params: { deckId: String(deckId), returnTo: 'review' },
    });
  }, [deckId]);

  const confirmDeleteCard = useCallback(async () => {
    if (!deleteCardTarget) {
      return;
    }
    const { id, deckId: dId } = deleteCardTarget;
    swipeRefsByCardId.current.get(id)?.current?.close();
    swipeRefsByCardId.current.delete(id);
    setDeleteCardTarget(null);
    setEditingCard((cur) => (cur?.id === id ? null : cur));
    setExpandedCardIds((prev) => prev.filter((cid) => cid !== id));
    setShowAnswer(false);
    await deleteCard(id, dId, alsoRemoveCardFromFile);
  }, [deleteCardTarget, alsoRemoveCardFromFile, deleteCard]);

  const renderCardDeleteSwipe = useCallback(
    (c: Card) => (
      <View style={styles.deleteSwipeOuter}>
        <Pressable
          style={styles.deleteSwipeInner}
          onPress={() => setDeleteCardTarget(c)}
          accessibilityRole="button"
          accessibilityLabel={`Delete card ${c.front.slice(0, 40)}`}>
          <Feather name="trash-2" size={22} color="#fff" />
        </Pressable>
      </View>
    ),
    [],
  );

  const wrapCardRowWithDeleteSwipe = useCallback(
    (c: Card, inner: ReactElement) =>
      Platform.OS === 'web' ? (
        inner
      ) : (
        <Swipeable
          ref={swipeRefForCard(c.id)}
          renderRightActions={() => renderCardDeleteSwipe(c)}
          overshootRight={false}>
          {inner}
        </Swipeable>
      ),
    [renderCardDeleteSwipe, swipeRefForCard],
  );

  const deleteTargetHasLinkedZip = Boolean(
    deleteCardTarget && decks.find((d) => d.id === deleteCardTarget.deckId)?.sourceZipUri,
  );

  const onEditCard = useCallback((c: Card) => {
    setEditingCard(c);
  }, []);

  const renderDeckListItem = useCallback(
    ({ item }: { item: Card }) => {
      const isExpanded = expandedCardIds.includes(item.id);
      return wrapCardRowWithDeleteSwipe(
        item,
        <ReviewDeckListRow
          item={item}
          isExpanded={isExpanded}
          facesSwapped={facesSwapped}
          borderColor={theme.textSecondary}
          iconColor={theme.text}
          speechUsable={speechUsable}
          onToggleExpand={toggleCardExpansion}
          onEditCard={onEditCard}
          onSpeakSnippet={speakReviewSnippet}
        />,
      );
    },
    [
      expandedCardIds,
      facesSwapped,
      theme.text,
      theme.textSecondary,
      speechUsable,
      toggleCardExpansion,
      onEditCard,
      speakReviewSnippet,
      wrapCardRowWithDeleteSwipe,
    ],
  );

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <View style={styles.headerRow}>
        <ThemedText type="subtitle" style={styles.headerTitle} numberOfLines={1}>
          {collectionLabel}
        </ThemedText>
        <View style={styles.headerActions}>
          {canAddCard ? (
            <Pressable
              style={[styles.headerIconButton, { borderColor: theme.textSecondary }]}
              onPress={openNewCard}
              accessibilityRole="button"
              accessibilityLabel="Add card to this deck">
              <ThemedText type="subtitle" style={styles.addIcon}>
                +
              </ThemedText>
            </Pressable>
          ) : null}
          {canOpenPlayback ? (
            <Pressable
              style={[styles.headerIconButton, { borderColor: theme.textSecondary }]}
              onPress={openPlayback}
              accessibilityRole="button"
              accessibilityLabel="Open deck playback">
              <Feather name="play" size={22} color={theme.text} />
            </Pressable>
          ) : null}
          {canShuffleDeck ? (
            <Pressable
              style={[styles.headerIconButton, { borderColor: theme.textSecondary }]}
              onPress={shuffleDeckCards}
              accessibilityRole="button"
              accessibilityLabel="Shuffle cards">
              <Feather name="shuffle" size={22} color={theme.text} />
            </Pressable>
          ) : null}
          <Pressable
            style={[styles.headerIconButton, { borderColor: theme.textSecondary }]}
            onPress={swapFrontBack}
            accessibilityRole="button"
            accessibilityLabel="Swap front and back sides for display">
            <Ionicons name="swap-vertical" size={22} color={theme.text} />
          </Pressable>
          <Pressable
            style={[styles.headerIconButton, { borderColor: theme.textSecondary }]}
            onPress={resetExpandedCards}
            accessibilityRole="button"
            accessibilityLabel="Collapse all cards">
            <Feather name="rotate-ccw" size={22} color={theme.text} />
          </Pressable>
        </View>
      </View>
      {deckId ? (
        <ThemedText type="small" themeColor="textSecondary">
          {isSelectedDeckReady ? `${cards.length} card${cards.length === 1 ? '' : 's'}` : 'Loading deck...'}
        </ThemedText>
      ) : (
        <ThemedText type="small" themeColor="textSecondary">
          Due: {dueCards.length} card{dueCards.length === 1 ? '' : 's'}
        </ThemedText>
      )}
      {isLoading ? <ThemedText>Loading...</ThemedText> : null}

      {deckId ? (
        <FlatList
          data={cards}
          keyExtractor={(item) => String(item.id)}
          keyboardShouldPersistTaps="always"
          scrollEventThrottle={16}
          removeClippedSubviews={Platform.OS === 'android' ? false : undefined}
          initialNumToRender={10}
          maxToRenderPerBatch={8}
          windowSize={8}
          updateCellsBatchingPeriod={50}
          contentContainerStyle={styles.list}
          renderItem={renderDeckListItem}
          ListEmptyComponent={
            <ThemedText>{isLoading ? 'Loading cards...' : 'No cards in this deck yet.'}</ThemedText>
          }
        />
      ) : !card ? (
        <ThemedText>
          {deckId ? 'No cards in this deck yet.' : 'No cards due now. Add cards in Decks tab.'}
        </ThemedText>
      ) : (
        wrapCardRowWithDeleteSwipe(
          card,
          <View style={[styles.reviewCardShell, { borderColor: theme.textSecondary }]}>
            <View style={styles.reviewCardInner}>
              <View style={styles.reviewCardMainRow}>
                <View style={styles.reviewCardTapArea}>
                  <View pointerEvents="none" style={styles.reviewCardBodyInner}>
                    <ThemedText type="smallBold">Question</ThemedText>
                    <ThemedText>{facesSwapped ? card.back : card.front}</ThemedText>
                  </View>

                  {showAnswer ? (
                    <>
                      <View pointerEvents="none" style={styles.reviewCardBodyInner}>
                        <ThemedText type="smallBold">Answer</ThemedText>
                        <ThemedText>{facesSwapped ? card.front : card.back}</ThemedText>
                      </View>
                      <View style={styles.gradeRow}>
                        {reviewButtons.map((item) => (
                          <GHPressable
                            key={item.label}
                            style={styles.gradeButton}
                            unstable_pressDelay={0}
                            cancelable={false}
                            onPress={() => handleReview(item.grade)}>
                            <ThemedText type="small">{item.label}</ThemedText>
                          </GHPressable>
                        ))}
                      </View>
                    </>
                  ) : (
                    <GHPressable
                      style={styles.revealButton}
                      unstable_pressDelay={0}
                      cancelable={false}
                      onPress={() => setShowAnswer(true)}
                      accessibilityRole="button"
                      accessibilityLabel="Reveal answer">
                      <ThemedText>Reveal answer</ThemedText>
                    </GHPressable>
                  )}
                </View>
                <View style={styles.reviewCardActionsCol}>
                <GHPressable
                  style={[styles.reviewCardSideBtn, { borderColor: theme.textSecondary }]}
                  unstable_pressDelay={0}
                  cancelable={false}
                  onPress={() => setEditingCard(card)}
                  accessibilityRole="button"
                  accessibilityLabel="Edit card">
                  <Feather name="edit-2" size={20} color={theme.text} />
                </GHPressable>
                {speechUsable ? (
                  <GHPressable
                    style={[styles.reviewCardSideBtn, { borderColor: theme.textSecondary }]}
                    unstable_pressDelay={0}
                    cancelable={false}
                    onPress={() =>
                      speakReviewSnippet(
                        showAnswer ? (facesSwapped ? card.front : card.back) : facesSwapped ? card.back : card.front,
                      )
                    }
                    accessibilityRole="button"
                    accessibilityLabel={showAnswer ? 'Speak answer aloud' : 'Speak prompt aloud'}>
                    <Feather name="play" size={20} color={theme.text} />
                  </GHPressable>
                ) : null}
                </View>
              </View>
            </View>
          </View>,
        )
      )}

      <Modal
        visible={deleteCardTarget != null}
        transparent
        animationType="fade"
        onRequestClose={() => setDeleteCardTarget(null)}>
        <Pressable style={styles.deleteCardModalBackdrop} onPress={() => setDeleteCardTarget(null)}>
          <Pressable
            style={[styles.deleteCardModalCard, { backgroundColor: theme.background, borderColor: theme.textSecondary }]}
            onPress={(e) => e.stopPropagation()}>
            <ThemedText type="smallBold">Delete card?</ThemedText>
            <ThemedText type="small" numberOfLines={3}>
              {deleteCardTarget?.front}
            </ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              Removes the card from this app. Your choice below is saved for next time.
            </ThemedText>
            {deleteTargetHasLinkedZip && Platform.OS === 'android' ? (
              <View style={styles.deleteCardSwitchRow}>
                <ThemedText type="small" style={styles.deleteCardSwitchLabel}>
                  Also remove card from ZIP in linked folder
                </ThemedText>
                <Switch value={alsoRemoveCardFromFile} onValueChange={setAlsoRemoveCardFromFile} />
              </View>
            ) : (
              <ThemedText type="small" themeColor="textSecondary">
                Linked ZIP file is left unchanged.
              </ThemedText>
            )}
            <View style={styles.deleteCardModalActions}>
              <Pressable
                style={[styles.deleteCardModalIconButton, { borderColor: theme.textSecondary }]}
                onPress={() => setDeleteCardTarget(null)}
                accessibilityRole="button"
                accessibilityLabel="Cancel">
                <Feather name="x" size={22} color={theme.text} />
              </Pressable>
              <Pressable
                style={[styles.deleteCardModalIconButton, { borderColor: theme.textSecondary }]}
                onPress={() => void confirmDeleteCard()}
                accessibilityRole="button"
                accessibilityLabel="Delete card">
                <Feather name="trash-2" size={22} color={theme.text} />
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      <EditCardModal
        visible={editingCard != null}
        cardId={editingCard?.id ?? null}
        initialFront={editingCard?.front ?? ''}
        initialBack={editingCard?.back ?? ''}
        onRequestClose={() => setEditingCard(null)}
        onSave={saveEditedReviewCard}
      />

      <Modal
        visible={playbackChoiceVisible}
        animationType="fade"
        transparent
        onRequestClose={dismissPlaybackChoice}>
        <View style={styles.playbackModalRoot}>
          <Pressable
            style={[styles.playbackModalBackdrop, { backgroundColor: 'rgba(0,0,0,0.45)' }]}
            onPress={dismissPlaybackChoice}
            accessibilityRole="button"
            accessibilityLabel="Dismiss"
          />
          <View
            style={[
              styles.playbackModalSheet,
              { backgroundColor: theme.background, borderColor: theme.textSecondary },
            ]}>
            <ThemedText type="subtitle" style={styles.playbackModalTitle}>
              Playback
            </ThemedText>
            <ThemedText type="small" themeColor="textSecondary" style={styles.playbackModalMessage}>
              Start from the beginning or continue where you left off?
            </ThemedText>
            <View style={styles.playbackModalActions}>
              <Pressable
                style={[styles.playbackModalIconButton, { borderColor: theme.textSecondary }]}
                onPress={dismissPlaybackChoice}
                accessibilityRole="button"
                accessibilityLabel="Cancel">
                <Feather name="x" size={22} color={theme.text} />
              </Pressable>
              <Pressable
                style={[styles.playbackModalIconButton, { borderColor: theme.textSecondary }]}
                onPress={confirmPlaybackStartOver}
                accessibilityRole="button"
                accessibilityLabel="Start over from the beginning">
                <Feather name="rotate-ccw" size={22} color={theme.text} />
              </Pressable>
              <Pressable
                style={[styles.playbackModalIconButton, { borderColor: theme.textSecondary }]}
                onPress={confirmPlaybackContinue}
                accessibilityRole="button"
                accessibilityLabel="Continue where you left off">
                <Feather name="play-circle" size={22} color={theme.text} />
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    padding: 16,
    gap: 12,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  headerTitle: {
    flex: 1,
    minWidth: 0,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerIconButton: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: 10,
  },
  addIcon: {
    marginTop: -2,
    lineHeight: 28,
  },
  deleteSwipeOuter: {
    alignSelf: 'stretch',
    justifyContent: 'center',
    paddingVertical: 4,
    paddingLeft: 8,
    paddingRight: 6,
  },
  deleteSwipeInner: {
    width: 76,
    flexGrow: 1,
    minHeight: 44,
    backgroundColor: '#C62828',
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  deleteCardModalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.35)',
    justifyContent: 'center',
    padding: 24,
  },
  deleteCardModalCard: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 16,
    gap: 12,
  },
  deleteCardSwitchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  deleteCardSwitchLabel: {
    flex: 1,
  },
  deleteCardModalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: 10,
  },
  deleteCardModalIconButton: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: 10,
  },
  list: {
    gap: 8,
    paddingBottom: 16,
  },
  /** Border only — gestures live on children (tap column vs action buttons). */
  reviewCardShell: {
    borderWidth: 1,
    borderRadius: 12,
    overflow: 'hidden',
  },
  reviewCardInner: {
    padding: 12,
  },
  reviewCardMainRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 10,
  },
  /** Deck list: whole left column is the reveal/hide tap target (matches action column height). */
  reviewCardTapArea: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'flex-start',
  },
  reviewCardBodyInner: {
    gap: 10,
  },
  reviewCardActionsCol: {
    flexDirection: 'column',
    alignItems: 'center',
    gap: 8,
  },
  reviewCardSideBtn: {
    minWidth: 40,
    minHeight: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: 10,
  },
  revealButton: {
    borderWidth: 1,
    borderColor: '#B8B8B8',
    borderRadius: 10,
    padding: 10,
    alignItems: 'center',
  },
  gradeRow: {
    flexDirection: 'row',
    gap: 8,
    flexWrap: 'wrap',
  },
  gradeButton: {
    borderWidth: 1,
    borderColor: '#B8B8B8',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  playbackModalRoot: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 20,
    paddingVertical: 24,
  },
  playbackModalBackdrop: {
    ...StyleSheet.absoluteFillObject,
  },
  playbackModalSheet: {
    width: '100%',
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    gap: 12,
  },
  playbackModalTitle: {
    paddingHorizontal: 2,
  },
  playbackModalMessage: {
    lineHeight: 20,
    paddingHorizontal: 2,
  },
  playbackModalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: 10,
    marginTop: 4,
  },
  playbackModalIconButton: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: 10,
  },
});
