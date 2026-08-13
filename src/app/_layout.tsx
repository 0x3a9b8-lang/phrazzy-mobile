import { DarkTheme, DefaultTheme, ThemeProvider } from '@react-navigation/native';
import { Stack } from 'expo-router';
import { useEffect } from 'react';
import { LogBox, Platform, useColorScheme } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { DeckPlaybackOrchestratorHost } from '@/components/deck-playback-orchestrator-host';
import { prefetchPlaybackSpeechAndroidVoices } from '@/lib/playback-speech';
import { useFlashcardsStore } from '@/store/flashcards-store';

// RN 0.83+ deprecates InteractionManager; some deps still use it until they ship updates.
LogBox.ignoreLogs(['InteractionManager has been deprecated']);

export const unstable_settings = {
  anchor: '(tabs)',
};

export default function RootLayout() {
  const colorScheme = useColorScheme();
  const initialize = useFlashcardsStore((state) => state.initialize);

  useEffect(() => {
    void initialize();
  }, [initialize]);

  useEffect(() => {
    if (Platform.OS === 'android') {
      prefetchPlaybackSpeechAndroidVoices();
    }
  }, []);

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
        <DeckPlaybackOrchestratorHost />
        <Stack screenOptions={{ headerShown: false }}>
          <Stack.Screen
            name="new-deck"
            options={{
              presentation: 'formSheet',
              animation: 'slide_from_bottom',
              headerShown: true,
              title: 'New deck',
            }}
          />
          <Stack.Screen
            name="new-card"
            options={{
              presentation: 'formSheet',
              animation: 'slide_from_bottom',
              headerShown: true,
              title: 'New card',
              // Multiline inputs steal vertical pans; grabber matches other sheets and eases drag-down dismiss.
              // sheetGrabberVisible: true,
            }}
          />
          <Stack.Screen
            name="rename-deck"
            options={{
              presentation: 'formSheet',
              animation: 'slide_from_bottom',
              headerShown: true,
              title: 'Rename deck',
            }}
          />
          <Stack.Screen
            name="phrazzy-imports-folder-setup"
            options={{
              presentation: 'formSheet',
              animation: 'slide_from_bottom',
              headerShown: true,
            }}
          />
          <Stack.Screen
            name="folder-zips"
            options={{
              presentation: 'formSheet',
              animation: 'slide_from_bottom',
              headerShown: true,
              title: 'ZIPs in folder',
            }}
          />
          <Stack.Screen
            name="deck-playback"
            options={{
              presentation: 'formSheet',
              animation: 'slide_from_bottom',
              headerShown: true,
              title: 'Playback',
            }}
          />
        </Stack>
      </ThemeProvider>
    </GestureHandlerRootView>
  );
}
