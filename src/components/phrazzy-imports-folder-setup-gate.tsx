import { useRouter } from 'expo-router';
import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';

import { runPhrazzyImportsStartupEnsure } from '@/lib/phrazzy-imports-startup';
import { useFlashcardsStore } from '@/store/flashcards-store';

/**
 * After init on Android: opens the PhrazzyImports setup modal when SAF access is required.
 */
export function PhrazzyImportsFolderSetupGate() {
  const router = useRouter();
  const isInitialized = useFlashcardsStore((s) => s.isInitialized);
  const startupEnsureCompletedRef = useRef(false);

  useEffect(() => {
    if (!isInitialized || Platform.OS !== 'android' || startupEnsureCompletedRef.current) {
      return;
    }

    let cancelled = false;
    const rafIds = { outer: 0, inner: null as number | null };

    rafIds.outer = requestAnimationFrame(() => {
      void (async () => {
        if (cancelled) {
          return;
        }
        const outcome = await runPhrazzyImportsStartupEnsure();
        if (cancelled) {
          return;
        }
        startupEnsureCompletedRef.current = true;
        if (outcome === 'need_permission') {
          rafIds.inner = requestAnimationFrame(() => {
            rafIds.inner = null;
            if (!cancelled) {
              router.push('/phrazzy-imports-folder-setup');
            }
          });
        }
      })();
    });

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafIds.outer);
      if (rafIds.inner != null) {
        cancelAnimationFrame(rafIds.inner);
      }
    };
  }, [isInitialized, router]);

  return null;
}
