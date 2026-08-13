import { useFocusEffect } from '@react-navigation/native';
import { Feather } from '@expo/vector-icons';
import { Link, router } from 'expo-router';
import {
  createRef,
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from 'react';
import { Modal, Platform, Pressable, StyleSheet, Switch, View } from 'react-native';
import DraggableFlatList, {
  ScaleDecorator,
  type RenderItemParams,
} from 'react-native-draggable-flatlist';
import { FlatList } from 'react-native-gesture-handler';
import Swipeable, { type SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import { useFlashcardsStore } from '@/store/flashcards-store';
import type { Deck } from '@/types/models';

type DeleteTarget = { id: number; title: string; hasLinkedZip: boolean };

export default function DeckListScreen() {
  const theme = useTheme();
  const decks = useFlashcardsStore((state) => state.decks);
  const loadDecks = useFlashcardsStore((state) => state.loadDecks);
  const isLoading = useFlashcardsStore((state) => state.isLoading);
  const error = useFlashcardsStore((state) => state.error);
  const setActiveReviewDeckId = useFlashcardsStore((state) => state.setActiveReviewDeckId);
  const deleteDeck = useFlashcardsStore((state) => state.deleteDeck);
  const deleteAlsoRemoveLinkedZip = useFlashcardsStore((state) => state.deleteAlsoRemoveLinkedZip);
  const zipAutoImportDirectoryUri = useFlashcardsStore((state) => state.zipAutoImportDirectoryUri);
  const reorderDecksFromDrag = useFlashcardsStore((state) => state.reorderDecksFromDrag);

  const listRef = useRef<FlatList<Deck>>(null);
  const swipeRefsByDeckId = useRef(new Map<number, RefObject<SwipeableMethods | null>>());

  const swipeRefForDeck = useCallback((deckId: number) => {
    const m = swipeRefsByDeckId.current;
    let r = m.get(deckId);
    if (!r) {
      r = createRef<SwipeableMethods | null>();
      m.set(deckId, r);
    }
    return r;
  }, []);
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);
  const [alsoRemoveFile, setAlsoRemoveFile] = useState(false);
  const setPendingDeckListScrollToDeckId = useFlashcardsStore((s) => s.setPendingDeckListScrollToDeckId);
  const isInitialized = useFlashcardsStore((state) => state.isInitialized);

  useFocusEffect(
    useCallback(() => {
      if (!isInitialized) {
        return;
      }
      void loadDecks();
    }, [isInitialized, loadDecks]),
  );

  useEffect(() => {
    if (!isInitialized) {
      return;
    }
    void loadDecks();
  }, [isInitialized, loadDecks]);

  useEffect(() => {
    if (deleteTarget) {
      setAlsoRemoveFile(deleteAlsoRemoveLinkedZip);
    }
  }, [deleteTarget, deleteAlsoRemoveLinkedZip]);

  useFocusEffect(
    useCallback(() => {
      const id = useFlashcardsStore.getState().pendingDeckListScrollToDeckId;
      if (id == null) {
        return;
      }
      setPendingDeckListScrollToDeckId(null);
      const nextDecks = useFlashcardsStore.getState().decks;
      const idx = nextDecks.findIndex((d) => d.id === id);
      if (idx >= 0) {
        requestAnimationFrame(() => {
          listRef.current?.scrollToIndex({ index: idx, animated: true, viewPosition: 0.15 });
        });
      }
    }, [setPendingDeckListScrollToDeckId]),
  );

  const handleOpenAdd = useCallback(() => {
    router.push('/new-deck');
  }, []);

  const handleOpenFolderZips = useCallback(() => {
    if (!zipAutoImportDirectoryUri || Platform.OS !== 'android') {
      return;
    }
    router.push('/folder-zips');
  }, [zipAutoImportDirectoryUri]);

  const handleDeckPress = useCallback(
    (deckId: number, _: string) => {
      setActiveReviewDeckId(deckId);
      // console.log('[DeckPress] Selected deck:', { deckId, deckTitle });
    },
    [setActiveReviewDeckId],
  );

  const confirmDelete = useCallback(async () => {
    if (!deleteTarget) {
      return;
    }
    const id = deleteTarget.id;
    swipeRefsByDeckId.current.get(id)?.current?.close();
    swipeRefsByDeckId.current.delete(id);
    setDeleteTarget(null);
    await deleteDeck(id, alsoRemoveFile);
  }, [deleteTarget, alsoRemoveFile, deleteDeck]);

  const renderRightActions = useCallback(
    (item: Deck) => (
      <View style={styles.deleteSwipeOuter}>
        <Pressable
          style={styles.deleteSwipeInner}
          onPress={() => setDeleteTarget({ id: item.id, title: item.title, hasLinkedZip: Boolean(item.sourceZipUri) })}
          accessibilityRole="button"
          accessibilityLabel={`Delete deck ${item.title}`}>
          <Feather name="trash-2" size={22} color="#fff" />
        </Pressable>
      </View>
    ),
    [],
  );

  const renderDeckRow = useCallback(
    (params: RenderItemParams<Deck> | { item: Deck }) => {
      const item = params.item;
      const drag = 'drag' in params ? params.drag : undefined;
      const isActive = 'isActive' in params ? params.isActive : false;

      const innerSwipe = (
        <View style={styles.cardRowSwipeHost}>
          <Link href={{ pathname: '/review', params: { deckId: String(item.id) } }} asChild>
            <Pressable
              style={styles.cardMain}
              onPress={() => handleDeckPress(item.id, item.title)}
              accessibilityRole="button"
              accessibilityLabel={`Open deck ${item.title}`}>
              <ThemedText type="smallBold">{item.title}</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {item.cardCount === 1 ? '1 card' : `${item.cardCount} cards`}
              </ThemedText>
            </Pressable>
          </Link>
          <Pressable
            style={styles.editButton}
            onPress={() =>
              router.push({ pathname: '/rename-deck', params: { deckId: String(item.id) } })
            }
            accessibilityRole="button"
            accessibilityLabel={`Rename deck ${item.title}`}
            hitSlop={8}>
            <Feather name="edit-2" size={20} color={theme.text} />
          </Pressable>
        </View>
      );

      return (
        <View style={[styles.cardRow, isActive ? styles.cardRowActive : null]}>
          {drag ? (
            <Pressable
              style={[styles.dragHandle, { borderRightColor: theme.textSecondary }]}
              onLongPress={drag}
              delayLongPress={380}
              disabled={isActive}
              accessibilityRole="button"
              accessibilityLabel="Reorder deck"
              accessibilityHint="Hold, then drag up or down to move this deck in the list.">
              <Feather name="menu" size={20} color={theme.textSecondary} />
            </Pressable>
          ) : null}
          {Platform.OS === 'web' ? (
            innerSwipe
          ) : (
            <View style={styles.swipeableHost}>
              <Swipeable
                ref={swipeRefForDeck(item.id)}
                renderRightActions={() => renderRightActions(item)}
                overshootRight={false}>
                {innerSwipe}
              </Swipeable>
            </View>
          )}
        </View>
      );
    },
    [handleDeckPress, renderRightActions, swipeRefForDeck, theme.text, theme.textSecondary],
  );

  const renderDraggableDeckRow = useCallback(
    (params: RenderItemParams<Deck>) => <ScaleDecorator>{renderDeckRow(params)}</ScaleDecorator>,
    [renderDeckRow],
  );

  const onDeckDragEnd = useCallback(
    ({ data }: { data: Deck[] }) => {
      void reorderDecksFromDrag(data);
    },
    [reorderDecksFromDrag],
  );

  const showFolderButton = Platform.OS === 'android' && Boolean(zipAutoImportDirectoryUri);

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <View style={[styles.headerRow, styles.headerRowSpacing]}>
        <ThemedText type="subtitle">Decks</ThemedText>
        <View style={styles.headerActions}>
          {showFolderButton ? (
            <Pressable
              style={styles.headerIconButton}
              onPress={handleOpenFolderZips}
              accessibilityRole="button"
              accessibilityLabel="Add deck from linked folder">
              <Feather name="folder" size={22} color={theme.text} />
            </Pressable>
          ) : null}
          <Pressable
            style={styles.headerIconButton}
            onPress={handleOpenAdd}
            accessibilityRole="button"
            accessibilityLabel="Add deck">
            <ThemedText type="subtitle" style={styles.addIcon}>
              +
            </ThemedText>
          </Pressable>
        </View>
      </View>

      {error ? (
        <ThemedText style={styles.bannerText}>{error}</ThemedText>
      ) : null}
      {isLoading ? <ThemedText style={styles.bannerText}>Loading...</ThemedText> : null}

      {/*
        Avoid `gap` between header and scrollable: on Android, flex + gap often collapses
        FlatList/DraggableFlatList height to 0 (blank screen while data is non-empty).
      */}
      <View style={styles.listWrap}>
        {Platform.OS === 'web' ? (
          <FlatList
            ref={listRef}
            data={decks}
            keyExtractor={(item) => String(item.id)}
            extraData={decks}
            contentContainerStyle={styles.list}
            style={styles.listFlex}
            renderItem={({ item }) => renderDeckRow({ item })}
            onScrollToIndexFailed={(info) => {
              const offset = info.averageItemLength * info.index;
              listRef.current?.scrollToOffset({ offset, animated: true });
            }}
            ListEmptyComponent={<ThemedText>No decks yet.</ThemedText>}
          />
        ) : (
          <DraggableFlatList
            ref={listRef}
            data={decks}
            keyExtractor={(item) => String(item.id)}
            extraData={decks}
            activationDistance={28}
            onDragEnd={onDeckDragEnd}
            contentContainerStyle={styles.list}
            style={styles.listFlex}
            containerStyle={styles.listFlex}
            renderItem={renderDraggableDeckRow}
            onScrollToIndexFailed={(info) => {
              const offset = info.averageItemLength * info.index;
              listRef.current?.scrollToOffset({ offset, animated: true });
            }}
            ListEmptyComponent={<ThemedText>No decks yet.</ThemedText>}
          />
        )}
      </View>

      <Modal
        visible={deleteTarget != null}
        transparent
        animationType="fade"
        onRequestClose={() => setDeleteTarget(null)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setDeleteTarget(null)}>
          <Pressable
            style={[styles.modalCard, { backgroundColor: theme.background, borderColor: theme.textSecondary }]}
            onPress={(e) => e.stopPropagation()}>
            <ThemedText type="smallBold">Delete deck?</ThemedText>
            <ThemedText type="small">{deleteTarget?.title}</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              Removes the deck from this app. Your choice below is saved for next time.
            </ThemedText>
            {deleteTarget?.hasLinkedZip && Platform.OS === 'android' ? (
              <View style={styles.switchRow}>
                <ThemedText type="small" style={styles.switchLabel}>
                  Also delete ZIP in linked folder
                </ThemedText>
                <Switch value={alsoRemoveFile} onValueChange={setAlsoRemoveFile} />
              </View>
            ) : (
              <ThemedText type="small" themeColor="textSecondary">
                ZIP in folder is kept.
              </ThemedText>
            )}
            <View style={styles.modalActions}>
              <Pressable
                style={[styles.modalIconButton, { borderColor: theme.textSecondary }]}
                onPress={() => setDeleteTarget(null)}
                accessibilityRole="button"
                accessibilityLabel="Cancel">
                <Feather name="x" size={22} color={theme.text} />
              </Pressable>
              <Pressable
                style={[styles.modalIconButton, { borderColor: theme.textSecondary }]}
                onPress={() => void confirmDelete()}
                accessibilityRole="button"
                accessibilityLabel="Delete deck">
                <Feather name="trash-2" size={22} color={theme.text} />
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    padding: 16,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerRowSpacing: {
    marginBottom: 12,
  },
  bannerText: {
    marginBottom: 8,
  },
  listWrap: {
    flex: 1,
    minHeight: 0,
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
    borderColor: '#B8B8B8',
    borderRadius: 10,
  },
  addIcon: {
    marginTop: -2,
    lineHeight: 28,
  },
  listFlex: {
    flex: 1,
  },
  list: {
    gap: 8,
    paddingTop: 8,
  },
  cardRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    borderWidth: 1,
    borderColor: '#B8B8B8',
    borderRadius: 12,
    overflow: 'hidden',
  },
  cardRowActive: {
    opacity: 0.92,
  },
  dragHandle: {
    width: 42,
    flexShrink: 0,
    justifyContent: 'center',
    alignItems: 'center',
    borderRightWidth: StyleSheet.hairlineWidth,
  },
  swipeableHost: {
    flex: 1,
    minWidth: 0,
  },
  cardRowSwipeHost: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  cardMain: {
    flex: 1,
    padding: 12,
    gap: 4,
    justifyContent: 'center',
  },
  editButton: {
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 14,
    borderLeftWidth: 1,
    borderLeftColor: '#B8B8B8',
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
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.35)',
    justifyContent: 'center',
    padding: 24,
  },
  modalCard: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 16,
    gap: 12,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  switchLabel: {
    flex: 1,
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: 10,
  },
  modalIconButton: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: 10,
  },
});
