import type { Letter, Timeline, Verse, Word } from '../src/types';

const DEFAULT_TIMES: [number, number][] = [
  [1000, 2000],
  [2000, 3000],
  [3000, 4000],
];

function makeWord(index: number, startMs: number, endMs: number, paint: [number, number]): Word {
  return { index, startMs, endMs, paint };
}

function makeLetters(
  occurrence: number,
  startMs: number,
  endMs: number,
  paintStart: number,
): Letter[] {
  const middle = startMs + Math.floor((endMs - startMs) / 2);
  return [
    {
      wordOccurrence: occurrence,
      startMs,
      endMs: middle,
      ownsSound: true,
      paint: [[paintStart, paintStart + 1]],
    },
    {
      wordOccurrence: occurrence,
      startMs: middle,
      endMs,
      ownsSound: true,
      paint: [[paintStart + 1, paintStart + 2]],
    },
  ];
}

export function makeTimeline(times: [number, number][] = DEFAULT_TIMES): Timeline {
  const [a, b, c] = times;
  const first: Verse = {
    key: '78:1',
    number: 1,
    startMs: a[0],
    endMs: c[1],
    text: 'ab cd ef',
    words: [
      makeWord(1, a[0], a[1], [0, 2]),
      makeWord(2, b[0], b[1], [3, 5]),
      makeWord(3, c[0], c[1], [6, 8]),
    ],
    letters: [
      ...makeLetters(0, a[0], a[1], 0),
      ...makeLetters(1, b[0], b[1], 3),
      ...makeLetters(2, c[0], c[1], 6),
    ],
  };
  const second: Verse = {
    key: '78:2',
    number: 2,
    startMs: 5000,
    endMs: 7000,
    text: 'gh ij',
    words: [makeWord(1, 5000, 6000, [0, 2]), makeWord(2, 6000, 7000, [3, 5])],
    letters: [...makeLetters(0, 5000, 6000, 0), ...makeLetters(1, 6000, 7000, 3)],
  };
  return {
    id: 78,
    name: 'Test',
    nameArabic: 'اختبار',
    verseCount: 2,
    reciter: 'Test reciter',
    recording: { kind: 'audio', url: 'https://example.org/audio/78.mp3', offsetMs: 0 },
    dataset: { slug: 'test' },
    verses: [first, second],
  };
}

export function allLettersInsideWords(timeline: Timeline): boolean {
  return timeline.verses.every((verse) =>
    verse.words.every((word, occurrence) => {
      const letters = verse.letters.filter((letter) => letter.wordOccurrence === occurrence);
      return letters.every(
        (letter) => letter.startMs >= word.startMs && letter.endMs <= word.endMs,
      );
    }),
  );
}

export function wordsDoNotOverlap(timeline: Timeline): boolean {
  return timeline.verses.every((verse) =>
    verse.words.every(
      (word, index) => index === 0 || verse.words[index - 1].endMs <= word.startMs,
    ),
  );
}

export function boundsAreConsistent(timeline: Timeline): boolean {
  return timeline.verses.every((verse) => {
    const first = verse.words[0];
    const last = verse.words[verse.words.length - 1];
    return verse.startMs === first.startMs && verse.endMs === last.endMs;
  });
}

export { DEFAULT_TIMES };
