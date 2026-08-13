import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Platform, Pressable, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import { listFolderZipsNotInApp, type FolderZipOption } from '@/lib/folder-orphan-zips';
import { useFlashcardsStore } from '@/store/flashcards-store';

function filenameFromZipUri(uri: string): string {
  const seg = uri.split(/[/]/).pop() ?? uri;
  try {
    return decodeURIComponent(seg.replace(/\+/g, ' '));
  } catch {
    return seg.length > 96 ? `${seg.slice(0, 92)}…` : seg;
  }
}

function logZipFolderListDisplayed(items: FolderZipOption[]) {
  console.log('[ZIPs in folder] ─────────────────────────────');
  console.log(`[ZIPs in folder] rows: ${items.length}`);
  items.forEach((z, i) => {
    const file = filenameFromZipUri(z.uri);
    console.log(`[ZIPs in folder] ${String(i + 1).padStart(2, '0')}. ${z.label}`);
    console.log(`[ZIPs in folder]     file: ${file}`);
  });
  console.log('[ZIPs in folder] ─────────────────────────────');
  if (typeof console.table === 'function') {
    console.table(
      items.map((z, i) => ({
        n: i + 1,
        label: z.label,
        file: filenameFromZipUri(z.uri),
      })),
    );
  }
}

function logMainScreenDecks(
  mainDecks: { id: number; title: string; sourceZipUri: string | null }[],
) {
  console.log('[Decks list (main)] ─────────────────────────────');
  console.log(`[Decks list (main)] rows: ${mainDecks.length}`);
  mainDecks.forEach((d, i) => {
    const zipHint = d.sourceZipUri ? filenameFromZipUri(d.sourceZipUri) : '—';
    console.log(`[Decks list (main)] ${String(i + 1).padStart(2, '0')}. id=${d.id} ${d.title}`);
    console.log(`[Decks list (main)]     zip: ${zipHint}`);
  });
  console.log('[Decks list (main)] ─────────────────────────────');
  if (typeof console.table === 'function') {
    console.table(
      mainDecks.map((d, i) => ({
        n: i + 1,
        id: d.id,
        title: d.title,
        zipFile: d.sourceZipUri ? filenameFromZipUri(d.sourceZipUri) : '—',
      })),
    );
  }
}

export default function FolderZipsModalScreen() {
  const theme = useTheme();
  const router = useRouter();
  const decks = useFlashcardsStore((s) => s.decks);
  const zipAutoImportDirectoryUri = useFlashcardsStore((s) => s.zipAutoImportDirectoryUri);
  const importDeckFromLinkedFolderZip = useFlashcardsStore((s) => s.importDeckFromLinkedFolderZip);
  const setPendingDeckListScrollToDeckId = useFlashcardsStore((s) => s.setPendingDeckListScrollToDeckId);

  const [loading, setLoading] = useState(true);
  const [options, setOptions] = useState<FolderZipOption[]>([]);

  const reload = useCallback(async () => {
    if (!zipAutoImportDirectoryUri || Platform.OS !== 'android') {
      setOptions([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const linked = decks.map((d) => d.sourceZipUri).filter((u): u is string => Boolean(u));
      const opts = await listFolderZipsNotInApp(zipAutoImportDirectoryUri, linked);
      setOptions(opts);
    } finally {
      setLoading(false);
    }
  }, [decks, zipAutoImportDirectoryUri]);

  useEffect(() => {
    void reload();
  }, [reload]);

  useEffect(() => {
    if (loading) {
      return;
    }
    logMainScreenDecks(decks);
    logZipFolderListDisplayed(options);
  }, [loading, decks, options]);

  const handlePick = useCallback(
    async (uri: string) => {
      const newId = await importDeckFromLinkedFolderZip(uri);
      if (newId != null) {
        setPendingDeckListScrollToDeckId(newId);
        router.back();
      }
    },
    [importDeckFromLinkedFolderZip, router, setPendingDeckListScrollToDeckId],
  );

  if (Platform.OS !== 'android' || !zipAutoImportDirectoryUri) {
    return (
      <SafeAreaView style={[styles.root, { backgroundColor: theme.background }]} edges={['bottom']}>
        <ThemedText type="small" themeColor="textSecondary" style={styles.hint}>
          Linked import folder is not available on this platform.
        </ThemedText>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.root, { backgroundColor: theme.background }]} edges={['bottom']}>
      <ThemedText type="small" themeColor="textSecondary" style={styles.hint}>
        Only ZIPs not already on your deck list. Tap a row to add.
      </ThemedText>
      {loading ? (
        <ActivityIndicator style={styles.spinner} />
      ) : options.length === 0 ? (
        <ThemedText type="small" style={styles.empty}>
          No ZIPs to add — everything in this folder is already on the list, or there are no valid deck ZIPs.
        </ThemedText>
      ) : (
        <FlatList
          style={styles.list}
          data={options}
          keyExtractor={(z) => z.uri}
          contentContainerStyle={styles.listContent}
          renderItem={({ item: z }) => (
            <Pressable
              style={[styles.row, { borderColor: theme.textSecondary }]}
              onPress={() => void handlePick(z.uri)}>
              <ThemedText type="smallBold">{z.label}</ThemedText>
            </Pressable>
          )}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    padding: 16,
    gap: 12,
  },
  hint: {
    marginBottom: 4,
  },
  spinner: {
    marginTop: 24,
  },
  empty: {
    marginTop: 8,
  },
  list: {
    flex: 1,
  },
  listContent: {
    gap: 8,
    paddingTop: 8,
  },
  row: {
    borderWidth: 1,
    borderRadius: 10,
    padding: 14,
  },
});
