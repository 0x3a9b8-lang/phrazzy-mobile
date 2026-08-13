import type { DeckZipJson } from '@/types/deck-zip';

/**
 * Bump when you add/remove JSON payloads here. Each bump runs one materialize pass (writes missing ZIPs only).
 * Default ZIP decks: list them in `bundled-deck-zip-assets.ts` — they copy into PhrazzyImports when the folder sync runs.
 */
export const BUNDLED_DECKS_VERSION = 2;

/** In-code default decks (materialized as ZIP on Android). Empty — use `assets/decks/` ZIPs instead. */
export const BUNDLED_DECK_PAYLOADS: DeckZipJson[] = [];
