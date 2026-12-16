import type { Timeline, WordRef } from '../types';
import {
  applyWordTiming,
  directCorrectionKeys,
  findWordLocation,
  parseWordKey,
  timesDiffer,
  wordKey,
  wordTimingLimits,
} from './timeline';
import { clampInt } from './time';

export interface EditorState {
  timeline: Timeline | null;
  baseline: Timeline | null;
  hash: string | null;
  corrected: Set<string>;
}

export type EditorAction =
  | { type: 'load'; timeline: Timeline; hash: string }
  | {
      type: 'timing';
      ref: WordRef;
      startMs: number;
      endMs: number;
      audioDurationMs?: number | null;
    }
  | {
      type: 'nudge';
      ref: WordRef;
      edge: 'start' | 'end';
      deltaMs: number;
      audioDurationMs?: number | null;
    }
  | {
      type: 'setEdge';
      ref: WordRef;
      edge: 'start' | 'end';
      valueMs: number;
      audioDurationMs?: number | null;
    }
  | { type: 'saved'; hash: string; timeline: Timeline }
  | { type: 'discard' };

export const emptyEditorState: EditorState = {
  timeline: null,
  baseline: null,
  hash: null,
  corrected: new Set(),
};

function pruneCorrected(
  corrected: Set<string>,
  timeline: Timeline,
  baseline: Timeline,
): Set<string> {
  const next = new Set<string>();
  for (const key of corrected) {
    const ref = parseWordKey(key);
    if (!ref) continue;
    const current = findWordLocation(timeline, ref);
    const original = findWordLocation(baseline, ref);
    if (current && original && timesDiffer(current.word, original.word)) {
      next.add(key);
    }
  }
  return next;
}

function commitTiming(
  state: EditorState,
  ref: WordRef,
  startMs: number,
  endMs: number,
  audioDurationMs?: number | null,
): EditorState {
  if (!state.timeline || !state.baseline) return state;
  const nextTimeline = applyWordTiming(
    state.timeline,
    ref,
    startMs,
    endMs,
    audioDurationMs,
  );
  if (nextTimeline === state.timeline) return state;

  const corrected = new Set(state.corrected);
  const key = wordKey(ref);
  const current = findWordLocation(nextTimeline, ref);
  const original = findWordLocation(state.baseline, ref);
  if (current && original && timesDiffer(current.word, original.word)) {
    corrected.add(key);
  } else {
    corrected.delete(key);
  }

  return {
    ...state,
    timeline: nextTimeline,
    corrected: pruneCorrected(corrected, nextTimeline, state.baseline),
  };
}

export function editorReducer(state: EditorState, action: EditorAction): EditorState {
  switch (action.type) {
    case 'load':
      return {
        timeline: action.timeline,
        baseline: action.timeline,
        hash: action.hash,
        corrected: new Set(),
      };
    case 'timing':
      return commitTiming(state, action.ref, action.startMs, action.endMs, action.audioDurationMs);
    case 'nudge':
    case 'setEdge': {
      if (!state.timeline) return state;
      const location = findWordLocation(state.timeline, action.ref);
      if (!location) return state;
      const limits = wordTimingLimits(state.timeline, action.ref, action.audioDurationMs);
      if (!limits) return state;
      let startMs = location.word.startMs;
      let endMs = location.word.endMs;
      if (action.type === 'nudge') {
        if (action.edge === 'start') {
          startMs = clampInt(startMs + action.deltaMs, limits.minStart, limits.maxStart);
        } else {
          endMs = clampInt(endMs + action.deltaMs, limits.minEnd, limits.maxEnd);
        }
      } else if (action.edge === 'start') {
        startMs = clampInt(action.valueMs, limits.minStart, limits.maxStart);
      } else {
        endMs = clampInt(action.valueMs, limits.minEnd, limits.maxEnd);
      }
      return commitTiming(state, action.ref, startMs, endMs, action.audioDurationMs);
    }
    case 'saved': {
      if (!state.timeline) return state;
      const baseline = action.timeline;
      const corrected =
        state.timeline === baseline
          ? new Set<string>()
          : directCorrectionKeys(state.timeline, baseline);
      return {
        ...state,
        baseline,
        hash: action.hash,
        corrected,
      };
    }
    case 'discard':
      if (!state.baseline) return state;
      return {
        ...state,
        timeline: state.baseline,
        corrected: new Set(),
      };
    default:
      return state;
  }
}

export function firstWordRef(timeline: Timeline): WordRef | null {
  const verse = timeline.verses[0];
  if (!verse || !verse.words.length) return null;
  return { verseKey: verse.key, occurrence: 0 };
}

export function isDirty(state: EditorState): boolean {
  if (state.corrected.size > 0) return true;
  if (!state.timeline || !state.baseline) return false;
  return state.timeline.verses.some((verse, index) => {
    const original = state.baseline?.verses[index];
    if (!original) return true;
    if (verse.startMs !== original.startMs || verse.endMs !== original.endMs) return true;
    return verse.words.some((word, wordIndex) => {
      const baseWord = original.words[wordIndex];
      return !baseWord || timesDiffer(word, baseWord);
    });
  });
}
