import * as DocumentPicker from 'expo-document-picker';
import { useCallback, useEffect, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { getDeckZipJson } from '@/data/db';
import { ANDROID_DOWNLOADS_URI } from '@/lib/zip-auto-import';
import { createDeckZipAndShare } from '@/lib/zip-export';
import { parseDeckZip } from '@/lib/zip-import';
import { useFlashcardsStore } from '@/store/flashcards-store';

export default function SettingsScreen() {
  const [message, setMessage] = useState<string | null>(null);
  const decks = useFlashcardsStore((state) => state.decks);
  const dueCards = useFlashcardsStore((state) => state.dueCards);
  const importDeck = useFlashcardsStore((state) => state.importDeck);
  const loadDecks = useFlashcardsStore((state) => state.loadDecks);
  const isLoading = useFlashcardsStore((state) => state.isLoading);
  const hidePreviousCardOnExpand = useFlashcardsStore((state) => state.hidePreviousCardOnExpand);
  const setHidePreviousCardOnExpand = useFlashcardsStore((state) => state.setHidePreviousCardOnExpand);
  const zipAutoImportDirectoryUri = useFlashcardsStore((state) => state.zipAutoImportDirectoryUri);
  const syncZipAutoImportNow = useFlashcardsStore((state) => state.syncZipAutoImportNow);
  const isInitialized = useFlashcardsStore((state) => state.isInitialized);
  const effectiveZipFolderUri =
    Platform.OS === 'android' ? (zipAutoImportDirectoryUri ?? ANDROID_DOWNLOADS_URI) : null;

  const handleImportZip = useCallback(async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        copyToCacheDirectory: true,
        type: ['application/zip', 'application/x-zip-compressed'],
      });

      if (result.canceled) {
        return;
      }

      const asset = result.assets[0];
      const parsed = await parseDeckZip(asset.uri);
      await importDeck({
        name: parsed.name,
        cards: parsed.cards,
      });
      setMessage(`Imported deck "${parsed.name ?? 'Imported deck'}" (${parsed.cards.length} cards).`);
    } catch (error) {
      const text = error instanceof Error ? error.message : 'Import failed';
      setMessage(text);
    }
  }, [importDeck]);

  useEffect(() => {
    if (!isInitialized) {
      return;
    }
    void loadDecks();
  }, [isInitialized, loadDecks]);

  const handleExportZip = useCallback(async (deckId: number) => {
    try {
      const payload = await getDeckZipJson(deckId);
      if (!payload) {
        setMessage('Deck not found.');
        return;
      }
      await createDeckZipAndShare(payload);
      setMessage(`Exported "${payload.name}" as ZIP.`);
    } catch (error) {
      const text = error instanceof Error ? error.message : 'Export failed';
      setMessage(text);
    }
  }, []);

  const handleSyncZipFolder = useCallback(async () => {
    try {
      const summary = await syncZipAutoImportNow();
      setMessage(`Sync done. Imported: ${summary.imported}, skipped: ${summary.skipped}, failed: ${summary.failed}.`);
    } catch (error) {
      const text = error instanceof Error ? error.message : 'ZIP sync failed';
      setMessage(text);
    }
  }, [syncZipAutoImportNow]);

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <ThemedText type="subtitle">Settings</ThemedText>
        <ThemedText>Local-only mode enabled.</ThemedText>
        <ThemedText>No backend, auth, or tokens.</ThemedText>

        <ThemedText type="smallBold">Quick stats</ThemedText>
        <ThemedText>Decks: {decks.length}</ThemedText>
        <ThemedText>Cards due now: {dueCards.length}</ThemedText>

        <ThemedText type="smallBold">Review behavior</ThemedText>
        <Pressable
          style={styles.preferenceButton}
          onPress={() => void setHidePreviousCardOnExpand(!hidePreviousCardOnExpand)}>
          <ThemedText>
            Hide previous opened card: {hidePreviousCardOnExpand ? 'On (single open)' : 'Off (multiple open)'}
          </ThemedText>
        </Pressable>

        <Pressable style={styles.importButton} onPress={handleImportZip}>
          <ThemedText>{isLoading ? 'Importing...' : 'Import ZIP deck JSON'}</ThemedText>
        </Pressable>

        <ThemedText type="smallBold">ZIP folder auto-import (Android)</ThemedText>
        <ThemedText type="small">
          {Platform.OS === 'android'
            ? `Linked folder: ${effectiveZipFolderUri}`
            : 'Folder auto-import is available on Android only.'}
        </ThemedText>
        {Platform.OS === 'android' ? (
          <Pressable style={styles.preferenceButton} onPress={handleSyncZipFolder}>
            <ThemedText>Sync ZIP folder now</ThemedText>
          </Pressable>
        ) : null}

        <ThemedText type="smallBold">Export deck (Phrazzy ZIP format)</ThemedText>
        {decks.length === 0 ? (
          <ThemedText type="small">No decks to export.</ThemedText>
        ) : (
          decks.map((deck) => (
            <View key={deck.id} style={styles.deckRow}>
              <ThemedText style={styles.deckTitle} numberOfLines={1}>
                {deck.title}
              </ThemedText>
              <Pressable style={styles.exportLink} onPress={() => void handleExportZip(deck.id)}>
                <ThemedText type="linkPrimary">ZIP</ThemedText>
              </Pressable>
            </View>
          ))
        )}

        {message ? <ThemedText type="small">{message}</ThemedText> : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
    gap: 10,
    paddingBottom: 24,
  },
  importButton: {
    borderWidth: 1,
    borderColor: '#B8B8B8',
    borderRadius: 10,
    padding: 12,
    alignItems: 'center',
  },
  preferenceButton: {
    borderWidth: 1,
    borderColor: '#B8B8B8',
    borderRadius: 10,
    padding: 12,
  },
  deckRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 6,
  },
  deckTitle: {
    flex: 1,
  },
  exportLink: {
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
});
