import Constants from 'expo-constants';
import { Platform } from 'react-native';

import {
  getDeckDedupeAppFingerprint,
  removeDuplicateDecksInDb,
  setDeckDedupeAppFingerprint,
} from '@/data/db';

/** Same native app install can run JS many times; only dedupe once per installed native binary. */
function currentNativeAppFingerprint(): string | null {
  if (Platform.OS !== 'android') {
    return null;
  }
  const version = Constants.nativeAppVersion ?? '';
  const build = Constants.nativeBuildVersion ?? '';
  if (!version && !build) {
    return null;
  }
  return `${version}|${build}`;
}

/**
 * After a **new Android build** (versionName/versionCode changed), scan SQLite for duplicate decks and
 * remove extras. Skipped when fingerprint matches the last run (same APK as before).
 */
export async function maybeDedupeDecksOnNewNativeBuild(): Promise<{
  ran: boolean;
  fingerprint: string | null;
  removedZipUriDupes: number;
  removedTitleDupes: number;
}> {
  const fingerprint = currentNativeAppFingerprint();
  if (fingerprint == null) {
    return { ran: false, fingerprint: null, removedZipUriDupes: 0, removedTitleDupes: 0 };
  }

  const previous = await getDeckDedupeAppFingerprint();
  if (previous === fingerprint) {
    return { ran: false, fingerprint, removedZipUriDupes: 0, removedTitleDupes: 0 };
  }

  const { removedZipUriDupes, removedTitleDupes } = await removeDuplicateDecksInDb();
  await setDeckDedupeAppFingerprint(fingerprint);

  return {
    ran: true,
    fingerprint,
    removedZipUriDupes,
    removedTitleDupes,
  };
}
