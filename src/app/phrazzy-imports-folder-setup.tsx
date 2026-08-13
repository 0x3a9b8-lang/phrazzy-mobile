import { useNavigation } from '@react-navigation/native';
import { StorageAccessFramework } from 'expo-file-system/legacy';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import {
  findOrCreatePhrazzyImportsInTree,
  PHRAZZY_IMPORTS_FOLDER_NAME,
} from '@/lib/phrazzy-imports-folder';
import { ANDROID_DOWNLOADS_URI } from '@/lib/zip-auto-import';
import { useFlashcardsStore } from '@/store/flashcards-store';

type Step = 'permission' | 'success';

export default function PhrazzyImportsFolderSetupModal() {
  const theme = useTheme();
  const router = useRouter();
  const navigation = useNavigation();
  const setZipAutoImportDirectoryUri = useFlashcardsStore((s) => s.setZipAutoImportDirectoryUri);
  const syncZipAutoImportNow = useFlashcardsStore((s) => s.syncZipAutoImportNow);

  const [step, setStep] = useState<Step>('permission');
  const [allowBusy, setAllowBusy] = useState(false);
  const successTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearSuccessTimer = useCallback(() => {
    if (successTimerRef.current != null) {
      clearTimeout(successTimerRef.current);
      successTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => clearSuccessTimer();
  }, [clearSuccessTimer]);

  useLayoutEffect(() => {
    navigation.setOptions({
      title: step === 'permission' ? 'Storage access' : 'Done',
    });
  }, [navigation, step]);

  const handleClose = useCallback(() => {
    clearSuccessTimer();
    router.back();
  }, [clearSuccessTimer, router]);

  const handleAllowAccess = useCallback(async () => {
    setAllowBusy(true);
    try {
      const permission = await StorageAccessFramework.requestDirectoryPermissionsAsync(
        ANDROID_DOWNLOADS_URI,
      );
      if (!permission.granted || !permission.directoryUri) {
        return;
      }
      const { folderUri } = await findOrCreatePhrazzyImportsInTree(permission.directoryUri);
      await setZipAutoImportDirectoryUri(folderUri);
      await syncZipAutoImportNow();
      setStep('success');
      clearSuccessTimer();
      successTimerRef.current = setTimeout(() => {
        successTimerRef.current = null;
        router.back();
      }, 10000);
    } catch {
      // stay on permission; user can retry
    } finally {
      setAllowBusy(false);
    }
  }, [clearSuccessTimer, router, setZipAutoImportDirectoryUri, syncZipAutoImportNow]);

  return (
    <SafeAreaView style={[styles.root, { backgroundColor: theme.background }]} edges={['bottom']}>
        {step === 'permission' ? (
          <View style={styles.content}>
            <ThemedText type="small" themeColor="textSecondary" style={styles.body}>
              {`To create the "${PHRAZZY_IMPORTS_FOLDER_NAME}" folder in Downloads and save decks, the app needs file access. A folder picker will open—choose Download or Downloads.`}
            </ThemedText>
            <Pressable
              style={[styles.primaryButton, { borderColor: theme.text }]}
              onPress={() => void handleAllowAccess()}
              disabled={allowBusy}
              accessibilityRole="button"
              accessibilityLabel="Allow access">
              {allowBusy ? (
                <ActivityIndicator color={theme.text} />
              ) : (
                <ThemedText type="smallBold" style={styles.primaryButtonText}>
                  Allow
                </ThemedText>
              )}
            </Pressable>
          </View>
        ) : (
          <View style={styles.content}>
            <ThemedText type="small" themeColor="textSecondary" style={styles.body}>
              {`The folder was created successfully (or it already existed). You can create decks—they will be saved under "${PHRAZZY_IMPORTS_FOLDER_NAME}" in Downloads. This screen closes in 10 seconds, or tap Close.`}
            </ThemedText>
            <Pressable onPress={handleClose} style={styles.secondaryButton}>
              <ThemedText type="smallBold">Close</ThemedText>
            </Pressable>
          </View>
        )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  content: {
    flex: 1,
    padding: 24,
    gap: 20,
    justifyContent: 'center',
  },
  body: {
    lineHeight: 22,
  },
  primaryButton: {
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
  },
  primaryButtonText: {
    textAlign: 'center',
  },
  secondaryButton: {
    alignSelf: 'center',
    paddingVertical: 12,
    paddingHorizontal: 20,
  },
});
