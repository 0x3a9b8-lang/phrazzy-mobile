import { Link, useLocalSearchParams } from 'expo-router';
import { useEffect } from 'react';
import { FlatList, Pressable, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { useFlashcardsStore } from '@/store/flashcards-store';

function parseDeckId(value: string | string[] | undefined): number | null {
  const input = Array.isArray(value) ? value[0] : value;
  if (!input) {
    return null;
  }
  const parsed = Number(input);
  return Number.isNaN(parsed) ? null : parsed;
}

export default function DeckDetailScreen() {
  const params = useLocalSearchParams<{ deckId: string }>();
  const deckId = parseDeckId(params.deckId);

  const selectedDeck = useFlashcardsStore((state) => state.selectedDeck);
  const selectedDeckCards = useFlashcardsStore((state) => state.selectedDeckCards);
  const loadDeck = useFlashcardsStore((state) => state.loadDeck);
  const isLoading = useFlashcardsStore((state) => state.isLoading);

  useEffect(() => {
    if (!deckId) {
      return;
    }
    void loadDeck(deckId);
  }, [deckId, loadDeck]);

  if (!deckId) {
    return (
      <SafeAreaView style={styles.container}>
        <ThemedText>Invalid deck id.</ThemedText>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <ThemedText type="subtitle">{selectedDeck?.title ?? 'Deck'}</ThemedText>
      <ThemedText>Cards: {selectedDeckCards.length}</ThemedText>
      {isLoading ? <ThemedText>Loading...</ThemedText> : null}

      <Link href={{ pathname: '/new-card', params: { deckId: String(deckId) } }} asChild>
        <Pressable style={styles.addButton}>
          <ThemedText>Add card</ThemedText>
        </Pressable>
      </Link>

      <FlatList
        data={selectedDeckCards}
        keyExtractor={(item) => String(item.id)}
        contentContainerStyle={styles.list}
        renderItem={({ item }) => (
          <Pressable style={styles.card}>
            <ThemedText type="smallBold">{item.front}</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {item.back}
            </ThemedText>
          </Pressable>
        )}
        ListEmptyComponent={<ThemedText>No cards in this deck yet.</ThemedText>}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    padding: 16,
    gap: 12,
  },
  addButton: {
    borderWidth: 1,
    borderColor: '#B8B8B8',
    borderRadius: 10,
    padding: 10,
    alignItems: 'center',
  },
  list: {
    gap: 8,
    paddingTop: 8,
  },
  card: {
    borderWidth: 1,
    borderColor: '#B8B8B8',
    borderRadius: 12,
    padding: 12,
    gap: 4,
  },
});
