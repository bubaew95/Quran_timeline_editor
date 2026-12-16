import type {
  Timeline,
  Verse,
  Word,
  WordLocation,
  WordRef,
  TimingLimits,
} from '../types';
import { clampInt } from './time';

export const MIN_WORD_MS = 10;
export const BASE_STEP_MS = 10;
export const SHIFT_STEP_MS = 100;
export const FINE_STEP_MS = 1;

export function wordKey(ref: WordRef): string {
  return `${ref.verseKey}:${ref.occurrence}`;
}

export function parseWordKey(key: string): WordRef | null {
  const at = key.lastIndexOf(':');
  if (at < 0) return null;
  const occurrence = Number(key.slice(at + 1));
  if (!Number.isInteger(occurrence) || occurrence < 0) return null;
  return { verseKey: key.slice(0, at), occurrence };
}

export function findWordLocation(timeline: Timeline, ref: WordRef): WordLocation | null {
  const verseIndex = timeline.verses.findIndex((verse) => verse.key === ref.verseKey);
  if (verseIndex < 0) return null;
  const verse = timeline.verses[verseIndex];
  const word = verse.words[ref.occurrence];
  if (!word) return null;
  return { ...ref, verseIndex, verse, word };
}

export function timelineEndMs(timeline: Timeline): number {
  return timeline.verses.at(-1)?.endMs ?? 0;
}

export function wordText(verse: Verse, word: Word): string {
  const chars = Array.from(verse.text);
  return chars.slice(word.paint[0], word.paint[1]).join('');
}

export interface VerseSegment {
  type: 'word' | 'gap';
  text: string;
  occurrence?: number;
  word?: Word;
}

/** Split the original verse into painted word tokens and untouched gaps. */
export function verseSegments(verse: Verse): VerseSegment[] {
  const chars = Array.from(verse.text);
  const segments: VerseSegment[] = [];
  let cursor = 0;
  verse.words.forEach((word, occurrence) => {
    const [start, end] = word.paint;
    if (start > cursor) {
      segments.push({ type: 'gap', text: chars.slice(cursor, start).join('') });
    }
    segments.push({
      type: 'word',
      text: chars.slice(start, end).join(''),
      occurrence,
      word,
    });
    cursor = Math.max(cursor, end);
  });
  if (cursor < chars.length) {
    segments.push({ type: 'gap', text: chars.slice(cursor).join('') });
  }
  return segments;
}

export function findVerseAt(timeline: Timeline, timeMs: number): Verse | null {
  const verses = timeline.verses;
  let low = 0;
  let high = verses.length - 1;
  let candidate: Verse | null = null;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (verses[middle].startMs <= timeMs) {
      candidate = verses[middle];
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  if (candidate && timeMs < candidate.endMs) return candidate;
  return null;
}

export function findWordAt(verse: Verse, timeMs: number): number | null {
  for (let i = 0; i < verse.words.length; i += 1) {
    const word = verse.words[i];
    if (timeMs >= word.startMs && timeMs < word.endMs) return i;
  }
  return null;
}

export interface FlatWord {
  verseKey: string;
  occurrence: number;
  startMs: number;
  endMs: number;
}

export function flattenWords(timeline: Timeline): FlatWord[] {
  return timeline.verses.flatMap((verse) =>
    verse.words.map((word, occurrence) => ({
      verseKey: verse.key,
      occurrence,
      startMs: word.startMs,
      endMs: word.endMs,
    })),
  );
}

export function adjacentWord(
  timeline: Timeline,
  ref: WordRef,
  direction: -1 | 1,
): FlatWord | null {
  const words = flattenWords(timeline);
  const index = words.findIndex(
    (word) => word.verseKey === ref.verseKey && word.occurrence === ref.occurrence,
  );
  if (index >= 0) {
    return words[index + direction] ?? null;
  }
  return null;
}

export function wordNearPlayhead(timeline: Timeline, timeMs: number, direction: -1 | 1): FlatWord | null {
  const words = flattenWords(timeline);
  if (!words.length) return null;
  if (direction > 0) {
    return words.find((word) => word.startMs > timeMs) ?? words.at(-1) ?? null;
  }
  let candidate: FlatWord | null = null;
  for (const word of words) {
    if (word.endMs <= timeMs) candidate = word;
    else break;
  }
  return candidate ?? words[0];
}

function minTimelineMs(timeline: Timeline): number {
  const offset = Number(timeline.recording?.offsetMs ?? 0);
  return Math.max(0, -offset);
}

function maxTimelineMs(timeline: Timeline, audioDurationMs?: number | null): number {
  if (!audioDurationMs || !Number.isFinite(audioDurationMs) || audioDurationMs <= 0) {
    return Number.POSITIVE_INFINITY;
  }
  const offset = Number(timeline.recording?.offsetMs ?? 0);
  return Math.max(minTimelineMs(timeline), audioDurationMs - offset);
}

interface InternalLimits extends TimingLimits {
  prevContiguous: boolean;
  nextContiguous: boolean;
}

export function wordTimingLimits(
  timeline: Timeline,
  ref: WordRef,
  audioDurationMs?: number | null,
): InternalLimits | null {
  const location = findWordLocation(timeline, ref);
  if (!location) return null;
  const { verse, verseIndex, word } = location;
  const occurrence = ref.occurrence;
  const words = verse.words;
  const previous = occurrence > 0 ? words[occurrence - 1] : null;
  const next = occurrence < words.length - 1 ? words[occurrence + 1] : null;
  const previousVerse = timeline.verses[verseIndex - 1];
  const nextVerse = timeline.verses[verseIndex + 1];
  const floor = minTimelineMs(timeline);
  const ceiling = maxTimelineMs(timeline, audioDurationMs);

  const prevContiguous = previous ? previous.endMs === word.startMs : false;
  const nextContiguous = next ? next.startMs === word.endMs : false;

  let minStart: number;
  if (prevContiguous && previous) {
    minStart = previous.startMs + MIN_WORD_MS;
  } else if (previous) {
    minStart = previous.endMs;
  } else if (previousVerse) {
    minStart = previousVerse.endMs;
  } else {
    minStart = floor;
  }
  minStart = Math.max(minStart, floor);

  let maxEnd: number;
  if (nextContiguous && next) {
    maxEnd = next.endMs - MIN_WORD_MS;
  } else if (next) {
    maxEnd = next.startMs;
  } else if (nextVerse) {
    maxEnd = nextVerse.startMs;
  } else {
    maxEnd = ceiling;
  }
  maxEnd = Math.min(maxEnd, ceiling);

  return {
    minStart,
    maxStart: word.endMs - MIN_WORD_MS,
    minEnd: word.startMs + MIN_WORD_MS,
    maxEnd,
    prevContiguous,
    nextContiguous,
  };
}

/** Keep every letter of one occurrence inside the word interval. */
function normalizeWordLetters(
  verse: Verse,
  occurrence: number,
  startMs: number,
  endMs: number,
): void {
  const letters = verse.letters.filter((letter) => letter.wordOccurrence === occurrence);
  if (!letters.length) return;

  let cursor = startMs;
  for (const letter of letters) {
    letter.startMs = clampInt(Math.max(letter.startMs, cursor), startMs, endMs);
    letter.endMs = clampInt(Math.max(letter.endMs, letter.startMs), startMs, endMs);
    cursor = letter.endMs;
  }

  const first = letters[0];
  const last = letters[letters.length - 1];
  first.startMs = startMs;
  if (first.endMs < startMs) first.endMs = startMs;
  last.endMs = endMs;
  if (last.startMs > endMs) last.startMs = endMs;

  for (const letter of letters) {
    letter.startMs = clampInt(letter.startMs, startMs, endMs);
    letter.endMs = clampInt(letter.endMs, letter.startMs, endMs);
  }
}

/**
 * Move one word boundary. When two words touched before the edit, the shared
 * boundary follows the new value. Letters are trimmed/extended so the export
 * stays consistent with the word interval.
 */
export function applyWordTiming(
  timeline: Timeline,
  ref: WordRef,
  requestedStartMs: number,
  requestedEndMs: number,
  audioDurationMs?: number | null,
): Timeline {
  const location = findWordLocation(timeline, ref);
  if (!location) return timeline;
  const limits = wordTimingLimits(timeline, ref, audioDurationMs);
  if (!limits) return timeline;

  let startMs = clampInt(requestedStartMs, limits.minStart, limits.maxStart);
  let endMs = clampInt(requestedEndMs, limits.minEnd, limits.maxEnd);
  if (startMs >= endMs) return timeline;
  if (startMs === location.word.startMs && endMs === location.word.endMs) return timeline;

  const next = structuredClone(timeline);
  const verse = next.verses[location.verseIndex];
  const word = verse.words[ref.occurrence];
  const oldStart = word.startMs;
  const oldEnd = word.endMs;

  const startChanged = startMs !== oldStart;
  const endChanged = endMs !== oldEnd;

  if (startChanged && limits.prevContiguous && ref.occurrence > 0) {
    const previous = verse.words[ref.occurrence - 1];
    previous.endMs = startMs;
    normalizeWordLetters(verse, ref.occurrence - 1, previous.startMs, previous.endMs);
  }

  if (endChanged && limits.nextContiguous && ref.occurrence < verse.words.length - 1) {
    const following = verse.words[ref.occurrence + 1];
    following.startMs = endMs;
    normalizeWordLetters(verse, ref.occurrence + 1, following.startMs, following.endMs);
  }

  word.startMs = startMs;
  word.endMs = endMs;
  normalizeWordLetters(verse, ref.occurrence, startMs, endMs);

  verse.startMs = verse.words[0].startMs;
  verse.endMs = verse.words[verse.words.length - 1].endMs;
  return next;
}

export function timesDiffer(a: { startMs: number; endMs: number }, b: { startMs: number; endMs: number }): boolean {
  return a.startMs !== b.startMs || a.endMs !== b.endMs;
}

export function directCorrectionKeys(timeline: Timeline, baseline: Timeline): Set<string> {
  const keys = new Set<string>();
  for (const verse of timeline.verses) {
    const base = baseline.verses.find((candidate) => candidate.key === verse.key);
    if (!base) continue;
    verse.words.forEach((word, occurrence) => {
      const original = base.words[occurrence];
      if (original && timesDiffer(word, original)) keys.add(wordKey({ verseKey: verse.key, occurrence }));
    });
  }
  return keys;
}
