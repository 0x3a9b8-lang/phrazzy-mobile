/**
 * Lazy-load expo-speech so missing native module (e.g. dev client built before adding
 * expo-speech) does not crash the app. Rebuild: npx expo run:android / run:ios
 */
import { Platform } from 'react-native';

import type { Voice } from 'expo-speech';

type SpeechModule = typeof import('expo-speech');

type SpeechApi = {
  speak: SpeechModule['speak'];
  stop: SpeechModule['stop'];
  maxSpeechInputLength: number;
};

let cachedApi: SpeechApi | null = null;
let nativeModuleMissing = false;

/** Samsung / some engines ignore `language` unless a matching `voice` id is set. */
let androidVoicesCache: Voice[] | null = null;
let androidVoicesPromise: Promise<Voice[]> | null = null;

function loadAndroidVoicesOnce(): Promise<Voice[]> {
  if (Platform.OS !== 'android') {
    return Promise.resolve([]);
  }
  if (androidVoicesCache !== null) {
    return Promise.resolve(androidVoicesCache);
  }
  if (androidVoicesPromise) {
    return androidVoicesPromise;
  }
  androidVoicesPromise = (async () => {
    try {
      const { getAvailableVoicesAsync } = await import('expo-speech');
      const list = await getAvailableVoicesAsync();
      androidVoicesCache = list;
      return list;
    } catch {
      androidVoicesCache = [];
      return [];
    } finally {
      androidVoicesPromise = null;
    }
  })();
  return androidVoicesPromise;
}

/** Warm TTS voice list on Android so the first speak() is not delayed. */
export function prefetchPlaybackSpeechAndroidVoices(): void {
  if (Platform.OS !== 'android') {
    return;
  }
  void loadAndroidVoicesOnce();
}

function primaryLanguageSubtag(tag: string): string {
  const t = tag.trim().toLowerCase().replace(/_/g, '-');
  if (!t) {
    return '';
  }
  const i = t.indexOf('-');
  return i === -1 ? t : t.slice(0, i);
}

function pickAndroidVoiceIdentifier(lang: string, voices: Voice[]): string | undefined {
  const want = primaryLanguageSubtag(lang);
  if (!want) {
    return undefined;
  }
  const candidates = voices.filter((v) => v.language && primaryLanguageSubtag(v.language) === want);
  if (candidates.length === 0) {
    return undefined;
  }
  candidates.sort((a, b) => {
    const ae = a.quality === 'Enhanced' ? 1 : 0;
    const be = b.quality === 'Enhanced' ? 1 : 0;
    if (be !== ae) {
      return be - ae;
    }
    return a.name.localeCompare(b.name);
  });
  return candidates[0]!.identifier;
}

/** Bumped on stop or new utterance so chained onDone callbacks do not continue after cancel. */
let speechUtteranceChain = 0;

function loadSpeech(): SpeechApi | null {
  if (nativeModuleMissing) {
    return null;
  }
  if (cachedApi) {
    return cachedApi;
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- optional native module
    const Speech = require('expo-speech') as SpeechModule;
    cachedApi = {
      speak: (text, options) => Speech.speak(text, options ?? {}),
      stop: () => Speech.stop(),
      maxSpeechInputLength: Speech.maxSpeechInputLength,
    };
    return cachedApi;
  } catch (e) {
    console.warn(
      '[playback-speech] Native module ExpoSpeech is missing. Rebuild the app after adding expo-speech (e.g. npx expo run:android).',
      e,
    );
    nativeModuleMissing = true;
    return null;
  }
}

export function isPlaybackSpeechAvailable(): boolean {
  return loadSpeech() != null;
}

export function playbackSpeechStop(): void {
  speechUtteranceChain += 1;
  void loadSpeech()?.stop();
}

type ScriptBucket =
  | 'cyrillic'
  | 'greek'
  | 'latin'
  | 'hirakata'
  | 'han'
  | 'korean'
  | 'arabic'
  | 'hebrew'
  | 'neutral';

function charBucket(ch: string): ScriptBucket {
  const c = ch.codePointAt(0);
  if (c == null) {
    return 'neutral';
  }
  if ((c >= 0x300 && c <= 0x36f) || (c >= 0x1ab0 && c <= 0x1aff) || (c >= 0x1dc0 && c <= 0x1dff)) {
    return 'neutral';
  }
  if (c >= 0x0370 && c <= 0x03ff) {
    return 'greek';
  }
  if (c >= 0x1f00 && c <= 0x1fff) {
    return 'greek';
  }
  if (c >= 0x0400 && c <= 0x052f) {
    return 'cyrillic';
  }
  if (c >= 0x3040 && c <= 0x30ff) {
    return 'hirakata';
  }
  if (c >= 0x3400 && c <= 0x9fff) {
    return 'han';
  }
  if (c >= 0xac00 && c <= 0xd7a3) {
    return 'korean';
  }
  if (c >= 0x0600 && c <= 0x06ff) {
    return 'arabic';
  }
  if (c >= 0x0590 && c <= 0x05ff) {
    return 'hebrew';
  }
  if ((c >= 0x41 && c <= 0x5a) || (c >= 0x61 && c <= 0x7a)) {
    return 'latin';
  }
  if (c >= 0xc0 && c <= 0x24f) {
    return 'latin';
  }
  if (c >= 0x1e00 && c <= 0x1eff) {
    return 'latin';
  }
  if (c >= 0x2c60 && c <= 0x2c7f) {
    return 'latin';
  }
  if (c >= 0xa720 && c <= 0xa7ff) {
    return 'latin';
  }
  return 'neutral';
}

/**
 * ISO 639-1 language codes only (no region).
 * expo-speech on Android uses `Locale(languageString)` — not `Locale.forLanguageTag`, so BCP-47
 * tags like `ru-RU` are mis-parsed; `isLanguageAvailable` then fails and TTS falls back to the
 * device default (often English).
 */
function bucketLanguage(b: ScriptBucket): string {
  switch (b) {
    case 'cyrillic':
      return 'ru';
    case 'greek':
      return 'el';
    case 'latin':
      return 'en';
    case 'hirakata':
      return 'ja';
    case 'han':
      return 'zh';
    case 'korean':
      return 'ko';
    case 'arabic':
      return 'ar';
    case 'hebrew':
      return 'he';
    default:
      return 'en';
  }
}

/**
 * Split into runs by script; punctuation/digits/spaces attach to the neighboring script run
 * so "Russian. English" becomes ru then en.
 */
function segmentTextByScript(raw: string): { text: string; language: string }[] {
  const runs: { bucket: ScriptBucket; text: string }[] = [];
  let pendingNeutral = '';

  for (const ch of raw) {
    const b = charBucket(ch);
    if (b === 'neutral') {
      pendingNeutral += ch;
      continue;
    }
    const last = runs[runs.length - 1];
    if (last && last.bucket === b) {
      last.text += pendingNeutral + ch;
      pendingNeutral = '';
    } else {
      // Punctuation/space between scripts stays with the previous run (e.g. "Привет. Hello").
      if (last && pendingNeutral.length > 0) {
        last.text += pendingNeutral;
        pendingNeutral = '';
      }
      runs.push({ bucket: b, text: pendingNeutral + ch });
      pendingNeutral = '';
    }
  }
  if (pendingNeutral.length > 0) {
    if (runs.length > 0) {
      runs[runs.length - 1].text += pendingNeutral;
    } else {
      runs.push({ bucket: 'latin', text: pendingNeutral });
    }
  }

  return runs
    .map(({ bucket, text }) => ({
      text,
      language: bucketLanguage(bucket),
    }))
    .filter((s) => s.text.length > 0);
}

function mergeAdjacentSameLanguage(segments: { text: string; language: string }[]): { text: string; language: string }[] {
  const out: { text: string; language: string }[] = [];
  for (const seg of segments) {
    const prev = out[out.length - 1];
    if (prev && prev.language === seg.language) {
      prev.text += seg.text;
    } else {
      out.push({ text: seg.text, language: seg.language });
    }
  }
  return out;
}

/**
 * Pick a BCP-47 language for TTS from script counts (first ~800 chars).
 * Used when a single language must be chosen; card playback prefers {@link playbackSpeechSpeak} segmentation.
 */
export function guessSpeechLanguageForText(text: string): string {
  const segs = mergeAdjacentSameLanguage(segmentTextByScript(text.slice(0, 800)));
  if (segs.length === 0) {
    return 'en';
  }
  let best = segs[0];
  let bestLen = 0;
  for (const s of segs) {
    const n = s.text.replace(/\s+/g, '').length;
    if (n > bestLen) {
      bestLen = n;
      best = s;
    }
  }
  return best.language;
}

export type PlaybackSpeechOptions = {
  language?: string;
  /**
   * When false, script segments classified as English (`language === 'en'`) are skipped.
   * Default true. Ignored when {@link language} is set unless that language is `en`.
   */
  includeEnglish?: boolean;
  /** Called after the last utterance finishes (or immediately if there is nothing to speak). Not called if superseded by {@link playbackSpeechStop}. */
  onFinished?: () => void;
};

/**
 * Slashes and similar separators are read aloud by many TTS engines (often as "slash" or
 * similar) and can sound the same across locales; cards usually use them as punctuation only.
 */
const SPOKEN_SEPARATOR_CHARS = /[/\\|\u2044\u2215]+/g;

function softenTextForSpeech(s: string): string {
  return s.replace(SPOKEN_SEPARATOR_CHARS, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * Silence between consecutive words (separate `speak` calls). Many TTS engines run
 * space-separated words together; chaining short utterances with a gap adds audible separation.
 */
const PLAYBACK_SPEECH_INTER_WORD_GAP_MS = 110;

function splitIntoSpacedWords(text: string): string[] {
  return text.split(/\s+/).filter((w) => w.length > 0);
}

type SpeakChunkOpts = {
  language: string;
  voice?: string;
  onDone: () => void;
};

function speakOneChunk(S: SpeechApi, text: string, { language, voice, onDone }: SpeakChunkOpts): void {
  if (voice) {
    S.speak(text, { language, voice, onDone });
  } else {
    S.speak(text, { language, onDone });
  }
}

/**
 * Speaks `text` as one utterance, or as several with a short silence between words (same voice/lang).
 */
function speakWithOptionalWordPauses(
  S: SpeechApi,
  text: string,
  lang: string,
  voice: string | undefined,
  myChain: number,
  onFullyDone: () => void,
): void {
  const parts = splitIntoSpacedWords(text);
  if (parts.length <= 1) {
    speakOneChunk(S, parts[0] ?? text, { language: lang, voice, onDone: () => onFullyDone() });
    return;
  }

  const runPart = (idx: number) => {
    if (myChain !== speechUtteranceChain) {
      return;
    }
    if (idx >= parts.length) {
      onFullyDone();
      return;
    }
    const isLast = idx === parts.length - 1;
    speakOneChunk(S, parts[idx]!, {
      language: lang,
      voice,
      onDone: () => {
        if (myChain !== speechUtteranceChain) {
          return;
        }
        if (isLast) {
          onFullyDone();
        } else {
          setTimeout(() => {
            runPart(idx + 1);
          }, PLAYBACK_SPEECH_INTER_WORD_GAP_MS);
        }
      },
    });
  };

  runPart(0);
}

/**
 * Speaks text in one or more queued utterances (per script run) so mixed Russian/English/Greek
 * uses the correct voice for each part. Pass `{ language: 'en' }` to force a single locale.
 * Separator characters like `/` are replaced with spaces so TTS does not read them as words.
 */
export function playbackSpeechSpeak(text: string, options?: PlaybackSpeechOptions): void {
  const S = loadSpeech();
  const onFinished = options?.onFinished;

  const fireFinished = (myChain: number) => {
    if (myChain !== speechUtteranceChain) {
      return;
    }
    onFinished?.();
  };

  if (!S) {
    onFinished?.();
    return;
  }

  speechUtteranceChain += 1;
  const myChain = speechUtteranceChain;

  const beginSpeaking = () => {
    if (myChain !== speechUtteranceChain) {
      return;
    }

    void Promise.resolve(S.stop()).then(async () => {
      if (myChain !== speechUtteranceChain) {
        return;
      }

      const androidVoicesList = Platform.OS === 'android' ? await loadAndroidVoicesOnce() : [];

      if (myChain !== speechUtteranceChain) {
        return;
      }

      const voiceForLang = (lang: string): string | undefined => {
        if (Platform.OS !== 'android' || androidVoicesList.length === 0) {
          return undefined;
        }
        return pickAndroidVoiceIdentifier(lang, androidVoicesList);
      };

      const speakWithVoice = (utterance: string, lang: string, onDone: () => void) => {
        const voice = voiceForLang(lang);
        speakWithOptionalWordPauses(S, utterance, lang, voice, myChain, onDone);
      };

      const maxLen = S.maxSpeechInputLength;
      const clipped = text.length <= maxLen ? text : text.slice(0, maxLen);
      const utteranceText = softenTextForSpeech(clipped.trim());
      const includeEnglish = options?.includeEnglish !== false;

      if (!utteranceText) {
        fireFinished(myChain);
        return;
      }

      if (options?.language) {
        if (options.language === 'en' && !includeEnglish) {
          fireFinished(myChain);
          return;
        }
        speakWithVoice(utteranceText, options.language, () => fireFinished(myChain));
        return;
      }

      let segments = mergeAdjacentSameLanguage(segmentTextByScript(utteranceText)).filter(
        (s) => s.text.trim().length > 0,
      );
      if (!includeEnglish) {
        segments = mergeAdjacentSameLanguage(segments.filter((s) => s.language !== 'en')).filter(
          (s) => s.text.trim().length > 0,
        );
      }
      if (segments.length === 0) {
        fireFinished(myChain);
        return;
      }

      if (segments.length === 1) {
        const { text: t, language } = segments[0]!;
        speakWithVoice(t, language, () => fireFinished(myChain));
        return;
      }

      const speakFrom = (idx: number) => {
        if (myChain !== speechUtteranceChain) {
          return;
        }
        if (idx >= segments.length) {
          fireFinished(myChain);
          return;
        }
        const { text: t, language } = segments[idx]!;
        const isLast = idx === segments.length - 1;
        speakWithVoice(t, language, () => {
          if (myChain !== speechUtteranceChain) {
            return;
          }
          if (isLast) {
            fireFinished(myChain);
          } else {
            speakFrom(idx + 1);
          }
        });
      };
      speakFrom(0);
    });
  };

  beginSpeaking();
}

export function playbackSpeechMaxInputLength(): number {
  return loadSpeech()?.maxSpeechInputLength ?? 4096;
}
