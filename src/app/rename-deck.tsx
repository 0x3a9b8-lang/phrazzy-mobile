import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import { useFlashcardsStore } from '@/store/flashcards-store';

function parseDeckId(value: string | string[] | undefined): number | null {
  const input = Array.isArray(value) ? value[0] : value;
  if (!input) {
    return null;
  }
  const parsed = Number(input);
  return Number.isNaN(parsed) ? null : parsed;
}

export default function RenameDeckScreen() {
  const theme = useTheme();
  const params = useLocalSearchParams<{ deckId?: string }>();
  const deckId = parseDeckId(params.deckId);
  const decks = useFlashcardsStore((state) => state.decks);
  const renameDeck = useFlashcardsStore((state) => state.renameDeck);
  const error = useFlashcardsStore((state) => state.error);
  const clearError = useFlashcardsStore((state) => state.clearError);

  const initialTitle = deckId ? (decks.find((d) => d.id === deckId)?.title ?? '') : '';
  const [title, setTitle] = useState(initialTitle);

  useEffect(() => {
    setTitle(initialTitle);
  }, [initialTitle]);

  useEffect(() => {
    if (deckId === null) {
      router.back();
    }
  }, [deckId]);

  useEffect(() => {
    clearError();
  }, [clearError]);

  const handleSave = useCallback(async () => {
    if (deckId === null) {
      return;
    }
    await renameDeck(deckId, title);
    if (!useFlashcardsStore.getState().error) {
      router.back();
    }
  }, [deckId, renameDeck, title]);

  if (deckId === null) {
    return null;
  }

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.background }]}
      edges={['bottom', 'left', 'right']}>
      <TextInput
        placeholder="Deck title"
        placeholderTextColor={theme.textSecondary}
        value={title}
        onChangeText={(v) => {
          if (error) {
            clearError();
          }
          setTitle(v);
        }}
        style={[styles.input, { borderColor: theme.textSecondary, color: theme.text }]}
        autoFocus
      />
      {error ? <ThemedText type="small">{error}</ThemedText> : null}
      <Pressable style={styles.saveButton} onPress={() => void handleSave()}>
        <ThemedText type="smallBold">Save</ThemedText>
      </Pressable>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    padding: 16,
    gap: 16,
  },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 16,
  },
  saveButton: {
    alignSelf: 'flex-start',
    paddingVertical: 12,
    paddingHorizontal: 16,
  },
});
