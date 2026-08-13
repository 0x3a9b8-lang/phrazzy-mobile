# Deck playback (`src/app/deck-playback.tsx`)

## Product rule (source of truth)

For **each side** of a card, time on that side = **“phrase length”** in time:

| Voice | Phrase 1 (prompt) | Pause | Phrase 2 (answer) | Then |
|-------|-------------------|-------|-------------------|------|
| **ON** | Until TTS `onFinished` for prompt | `secondsPerPhase * 1000` ms | Until TTS `onFinished` for answer | `AFTER_ANSWER_HOLD_MS` (5 s), next card |
| **OFF** | `estimatedSideDwellMs(prompt)` — chars ÷ `SILENT_SIDE_CHARS_PER_SECOND`, same clip as TTS | `secondsPerPhase * 1000` ms | `estimatedSideDwellMs(answer)` | `AFTER_ANSWER_HOLD_MS`, next card |

- **Chips (`secondsPerPhase`)** = **only** the pause **between** phrase 1 and phrase 2. They do **not** replace side dwell time.
- **Silent “speaking length”** is an estimate so long text gets a long first/second side without voice, aligned with the same idea as TTS duration.

Constants in code: `AFTER_ANSWER_HOLD_MS`, `SILENT_SIDE_CHARS_PER_SECOND`, `MIN_SIDE_DWELL_MS`, `MAX_SIDE_DWELL_MS`, layout `CARD_BETWEEN_PHRASES_GAP_PX`, etc.

## Key state

| State | Role |
|--------|------|
| `phase` | `'first'` → prompt only; `'second'` → prompt + answer. |
| `cardIndex` | Current card. |
| `secondsPerPhase` | **Inter-phrase pause** (seconds from chips). Checkpoint field name kept for DB compat. |
| `speechEnabled` | Toggle; TTS only if `isPlaybackSpeechAvailable()`. |

## TTS (`src/lib/playback-speech.ts`)

- `playbackSpeechSpeak(text, { onFinished })` after last utterance; `stop()` awaited before new `speak` to flush native queue.

## Layout vs timers

- Timers + `onFinished` drive **when** sides change.
- `secondPhraseSection` / scroll `gap` = **visual** gap between lines when both visible.

## Orchestrator

- One `useEffect`: timers + `playbackSpeechSpeak`; cleanup clears timeouts and `playbackSpeechStop()`.
- **Inter-phrase pause** uses `interPhrasePauseMsRef` (always `secondsPerPhase * 1000`), read inside `onFinished` / dwell callbacks — **not** in the effect dependency array — so changing chips updates the pause without restarting TTS or the dwell timer.

---

## History (mistakes / corrections)

1. **Parallel timer + TTS** — second phrase could show before first TTS ended → **single orchestrator**.
2. **Fixed ~520 ms** after speech ignored chips → **use `secondsPerPhase` for inter-phrase pause only**.
3. **Layout margin mistaken for timed pause** — clarified in UI copy and this doc.
4. **Chips used as full side dwell without speech** — wrong vs product: side dwell must follow **text length** (estimate) when silent; chips only **between** phrases. **Corrected** to `estimatedSideDwellMs` + `secondsPerPhase` + `AFTER_ANSWER_HOLD_MS` as in the table above.

---

## Files

| File | Role |
|------|------|
| `src/app/deck-playback.tsx` | UI + orchestration + `estimatedSideDwellMs` |
| `src/lib/playback-speech.ts` | TTS wrapper |
| `src/data/db.ts` | Checkpoint (`secondsPerPhase` = still the chip value = inter-phrase pause) |
