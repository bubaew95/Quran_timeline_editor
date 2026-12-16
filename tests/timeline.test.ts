import { describe, expect, it } from 'vitest';
import {
  applyWordTiming,
  findWordLocation,
  wordTimingLimits,
} from '../src/lib/timeline';
import {
  editorReducer,
  emptyEditorState,
  isDirty,
  type EditorState,
} from '../src/lib/editorState';
import {
  allLettersInsideWords,
  boundsAreConsistent,
  makeTimeline,
  wordsDoNotOverlap,
} from './fixtures';

function loaded(times?: [number, number][]): EditorState {
  const timeline = makeTimeline(times);
  return editorReducer(emptyEditorState, { type: 'load', timeline, hash: 'hash' });
}

function wordAt(state: EditorState, occurrence: number) {
  const timeline = state.timeline;
  if (!timeline) throw new Error('missing timeline');
  const location = findWordLocation(timeline, { verseKey: '78:1', occurrence });
  if (!location) throw new Error('missing word');
  return location.word;
}

describe('applyWordTiming', () => {
  it('moves a shared boundary with the previous word', () => {
    const timeline = makeTimeline();
    const next = applyWordTiming(timeline, { verseKey: '78:1', occurrence: 1 }, 2100, 3000);
    expect(next.verses[0].words[0].endMs).toBe(2100);
    expect(next.verses[0].words[1].startMs).toBe(2100);
    expect(next.verses[0].startMs).toBe(1000);
    expect(next.verses[0].endMs).toBe(4000);
    expect(allLettersInsideWords(next)).toBe(true);
    expect(wordsDoNotOverlap(next)).toBe(true);
    expect(boundsAreConsistent(next)).toBe(true);
  });

  it('moves a shared boundary earlier', () => {
    const timeline = makeTimeline();
    const next = applyWordTiming(timeline, { verseKey: '78:1', occurrence: 1 }, 1900, 3000);
    expect(next.verses[0].words[0].endMs).toBe(1900);
    expect(next.verses[0].words[1].startMs).toBe(1900);
    expect(allLettersInsideWords(next)).toBe(true);
  });

  it('moves a shared boundary with the following word when the end changes', () => {
    const timeline = makeTimeline();
    const next = applyWordTiming(timeline, { verseKey: '78:1', occurrence: 1 }, 2000, 3100);
    expect(next.verses[0].words[1].endMs).toBe(3100);
    expect(next.verses[0].words[2].startMs).toBe(3100);
    expect(next.verses[0].endMs).toBe(4000);
    expect(allLettersInsideWords(next)).toBe(true);
  });

  it('updates the verse boundary when the first word start moves', () => {
    const timeline = makeTimeline();
    const next = applyWordTiming(timeline, { verseKey: '78:1', occurrence: 0 }, 700, 2000);
    expect(next.verses[0].startMs).toBe(700);
    expect(next.verses[0].words[0].startMs).toBe(700);
    expect(next.verses[0].words[0].endMs).toBe(2000);
    expect(allLettersInsideWords(next)).toBe(true);
  });

  it('clamps the first word at the start of the recording', () => {
    const timeline = makeTimeline();
    const next = applyWordTiming(timeline, { verseKey: '78:1', occurrence: 0 }, -500, 2000);
    expect(next.verses[0].startMs).toBe(0);
    expect(next.verses[0].words[0].startMs).toBe(0);
  });

  it('updates the verse boundary and respects a following verse', () => {
    const timeline = makeTimeline();
    const next = applyWordTiming(timeline, { verseKey: '78:1', occurrence: 2 }, 3000, 4800);
    expect(next.verses[0].endMs).toBe(4800);
    expect(next.verses[1].startMs).toBe(5000);
    const clamped = applyWordTiming(timeline, { verseKey: '78:1', occurrence: 2 }, 3000, 8000);
    expect(clamped.verses[0].endMs).toBe(5000);
    expect(clamped.verses[1].startMs).toBe(5000);
  });

  it('does not move a previous word into a gap', () => {
    const timeline = makeTimeline([
      [1000, 2000],
      [2500, 3500],
      [4000, 4500],
    ]);
    const next = applyWordTiming(timeline, { verseKey: '78:1', occurrence: 1 }, 2100, 3500);
    expect(next.verses[0].words[0].endMs).toBe(2000);
    expect(next.verses[0].words[1].startMs).toBe(2100);
    expect(allLettersInsideWords(next)).toBe(true);
    expect(wordsDoNotOverlap(next)).toBe(true);
  });

  it('does not extend a word into the next word across a gap', () => {
    const timeline = makeTimeline([
      [1000, 2000],
      [2500, 3500],
      [4000, 4500],
    ]);
    const next = applyWordTiming(timeline, { verseKey: '78:1', occurrence: 1 }, 2500, 3900);
    expect(next.verses[0].words[1].endMs).toBe(3900);
    expect(next.verses[0].words[2].startMs).toBe(4000);
    const clamped = applyWordTiming(timeline, { verseKey: '78:1', occurrence: 1 }, 2500, 4500);
    expect(clamped.verses[0].words[1].endMs).toBe(4000);
    expect(clamped.verses[0].words[2].startMs).toBe(4000);
  });

  it('clamps the last word to the audio duration and offset', () => {
    const timeline = makeTimeline();
    const next = applyWordTiming(timeline, { verseKey: '78:2', occurrence: 1 }, 6000, 9000, 8000);
    expect(next.verses[1].endMs).toBe(8000);
    const offset = makeTimeline();
    offset.recording.offsetMs = 500;
    const shifted = applyWordTiming(offset, { verseKey: '78:2', occurrence: 1 }, 6000, 9000, 8000);
    expect(shifted.verses[1].endMs).toBe(7500);
  });

  it('keeps min duration and rejects inverted boundaries', () => {
    const timeline = makeTimeline();
    const limits = wordTimingLimits(timeline, { verseKey: '78:1', occurrence: 1 });
    expect(limits).not.toBeNull();
    if (!limits) return;
    expect(limits.maxStart).toBe(2990);
    expect(limits.minEnd).toBe(2010);
    const next = applyWordTiming(timeline, { verseKey: '78:1', occurrence: 1 }, 3000, 2000);
    expect(next).toBe(timeline);
  });

  it('returns the same timeline when nothing changes', () => {
    const timeline = makeTimeline();
    const next = applyWordTiming(timeline, { verseKey: '78:1', occurrence: 1 }, 2000, 3000);
    expect(next).toBe(timeline);
  });
});

describe('editorReducer', () => {
  it('tracks a direct correction and can invert it', () => {
    let state = loaded();
    expect(isDirty(state)).toBe(false);
    state = editorReducer(state, {
      type: 'nudge',
      ref: { verseKey: '78:1', occurrence: 1 },
      edge: 'start',
      deltaMs: 100,
    });
    expect(wordAt(state, 1).startMs).toBe(2100);
    expect(isDirty(state)).toBe(true);
    expect(state.corrected.has('78:1:1')).toBe(true);
    state = editorReducer(state, {
      type: 'nudge',
      ref: { verseKey: '78:1', occurrence: 1 },
      edge: 'start',
      deltaMs: -100,
    });
    expect(wordAt(state, 1).startMs).toBe(2000);
    expect(isDirty(state)).toBe(false);
  });

  it('counts a direct word once even when the shared boundary moves a neighbour', () => {
    let state = loaded();
    state = editorReducer(state, {
      type: 'nudge',
      ref: { verseKey: '78:1', occurrence: 1 },
      edge: 'end',
      deltaMs: 100,
    });
    expect(wordAt(state, 2).startMs).toBe(3100);
    expect(state.corrected.size).toBe(1);
    expect(state.corrected.has('78:1:1')).toBe(true);
  });

  it('discards to the loaded baseline', () => {
    let state = loaded();
    state = editorReducer(state, {
      type: 'nudge',
      ref: { verseKey: '78:1', occurrence: 1 },
      edge: 'start',
      deltaMs: 100,
    });
    state = editorReducer(state, { type: 'discard' });
    expect(wordAt(state, 1).startMs).toBe(2000);
    expect(isDirty(state)).toBe(false);
  });

  it('keeps edits made while a save is in flight', () => {
    let state = loaded();
    state = editorReducer(state, {
      type: 'nudge',
      ref: { verseKey: '78:1', occurrence: 1 },
      edge: 'start',
      deltaMs: 100,
    });
    const submitted = state.timeline;
    if (!submitted) throw new Error('missing timeline');
    state = editorReducer(state, {
      type: 'nudge',
      ref: { verseKey: '78:1', occurrence: 1 },
      edge: 'start',
      deltaMs: 100,
    });
    expect(wordAt(state, 1).startMs).toBe(2200);
    state = editorReducer(state, { type: 'saved', hash: 'new', timeline: submitted });
    expect(wordAt(state, 1).startMs).toBe(2200);
    expect(state.corrected.has('78:1:1')).toBe(true);
    expect(state.hash).toBe('new');
  });

  it('clamps HERE-style values to the allowed range', () => {
    let state = loaded();
    state = editorReducer(state, {
      type: 'setEdge',
      ref: { verseKey: '78:1', occurrence: 0 },
      edge: 'start',
      valueMs: 99999,
    });
    expect(wordAt(state, 0).startMs).toBe(1990);
    state = editorReducer(state, {
      type: 'setEdge',
      ref: { verseKey: '78:1', occurrence: 2 },
      edge: 'end',
      valueMs: 99999,
    });
    expect(wordAt(state, 2).endMs).toBe(5000);
  });
});
