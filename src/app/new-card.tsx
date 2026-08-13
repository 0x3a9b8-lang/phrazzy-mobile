import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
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

export default function NewCardScreen() {
  const theme = useTheme();
  const params = useLocalSearchParams<{ deckId: string; returnTo?: string }>();
  const deckId = parseDeckId(params.deckId);
  const returnTo = Array.isArray(params.returnTo) ? params.returnTo[0] : params.returnTo;
  const addCard = useFlashcardsStore((state) => state.addCard);
  const [front, setFront] = useState('');
  const [back, setBack] = useState('');

  const handleSave = useCallback(async () => {
    if (!deckId) {
      return;
    }
    await addCard(deckId, front, back);
    if (returnTo === 'review') {
      router.replace({ pathname: '/review', params: { deckId: String(deckId) } });
      return;
    }
    router.back();
  }, [addCard, back, deckId, front, returnTo]);

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.background }]}
      edges={['bottom', 'left', 'right']}>
      {!deckId ? <ThemedText>Invalid deck id.</ThemedText> : null}

      <TextInput
        placeholder="Front (question)"
        placeholderTextColor={theme.textSecondary}
        value={front}
        onChangeText={setFront}
        style={[styles.input, { borderColor: theme.textSecondary, color: theme.text }]}
        multiline
      />

      <TextInput
        placeholder="Back (answer)"
        placeholderTextColor={theme.textSecondary}
        value={back}
        onChangeText={setBack}
        style={[styles.input, styles.answerInput, { borderColor: theme.textSecondary, color: theme.text }]}
        multiline
      />

      <Pressable
        style={[styles.saveButton, { borderColor: theme.textSecondary }]}
        onPress={handleSave}>
        <ThemedText>Save card</ThemedText>
      </Pressable>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    padding: 16,
    gap: 12,
  },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    minHeight: 80,
    textAlignVertical: 'top',
  },
  answerInput: {
    minHeight: 120,
  },
  saveButton: {
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
    alignItems: 'center',
  },
});
