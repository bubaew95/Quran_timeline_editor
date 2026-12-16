export type Paint = [number, number];

export interface Word {
  index: number;
  startMs: number;
  endMs: number;
  paint: Paint;
  [key: string]: unknown;
}

export interface Letter {
  wordOccurrence: number;
  startMs: number;
  endMs: number;
  ownsSound: boolean;
  paint: Paint[];
  [key: string]: unknown;
}

export interface Verse {
  key: string;
  number: number;
  startMs: number;
  endMs: number;
  text: string;
  words: Word[];
  letters: Letter[];
  [key: string]: unknown;
}

export interface Recording {
  kind: string;
  url: string;
  offsetMs: number;
  [key: string]: unknown;
}

export interface Timeline {
  id: number;
  name: string;
  nameArabic: string;
  verseCount: number;
  reciter: string;
  recording: Recording;
  dataset: Record<string, unknown>;
  verses: Verse[];
  [key: string]: unknown;
}

export interface AudioSummary {
  available: boolean;
  source: 'local' | 'remote' | 'none';
  fileName?: string;
}

export interface TimelineSummary {
  file: string;
  id: number;
  name: string;
  nameArabic: string;
  reciter: string;
  verseCount: number;
  durationMs: number;
  sizeBytes: number;
  modifiedAt: string;
  audio: AudioSummary;
}

export interface TimelineResponse {
  file: string;
  hash: string;
  timeline: Timeline;
}

export interface SaveResponse {
  file: string;
  hash: string;
  savedAt: string;
  bytes: number;
  backup?: string;
}

export interface PeaksResponse {
  durationMs: number;
  sampleRate: number;
  points: number;
  peaks: number[];
}

export interface WordRef {
  verseKey: string;
  occurrence: number;
}

export interface WordLocation extends WordRef {
  verseIndex: number;
  verse: Verse;
  word: Word;
}

export interface TimingLimits {
  minStart: number;
  maxStart: number;
  minEnd: number;
  maxEnd: number;
  prevContiguous: boolean;
  nextContiguous: boolean;
}
