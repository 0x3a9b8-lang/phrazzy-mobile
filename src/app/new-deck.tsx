import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import { useFlashcardsStore } from '@/store/flashcards-store';

export default function NewDeckScreen() {
  const theme = useTheme();
  const [title, setTitle] = useState('');
  const addDeck = useFlashcardsStore((state) => state.addDeck);
  const error = useFlashcardsStore((state) => state.error);
  const clearError = useFlashcardsStore((state) => state.clearError);

  useEffect(() => {
    clearError();
  }, [clearError]);

  const handleSave = useCallback(async () => {
    await addDeck(title);
    if (!useFlashcardsStore.getState().error) {
      router.back();
    }
  }, [addDeck, title]);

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
      <Pressable style={styles.addButton} onPress={() => void handleSave()}>
        <ThemedText type="smallBold">Add deck</ThemedText>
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
  addButton: {
    alignSelf: 'flex-start',
    paddingVertical: 12,
    paddingHorizontal: 16,
  },
});
