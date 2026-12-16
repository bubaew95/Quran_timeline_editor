import { memo, useMemo, type ReactNode } from 'react';
import type { Verse, WordRef } from '../types';
import { formatRange } from '../lib/time';
import { verseSegments } from '../lib/timeline';

interface VerseRowProps {
  verse: Verse;
  selectedOccurrence: number | null;
  activeOccurrence: number | null;
  correctedKeys: Set<string>;
  isActiveVerse: boolean;
  panel: ReactNode;
  registerVerse: (key: string, element: HTMLElement | null) => void;
  onSelectWord: (ref: WordRef) => void;
  onSeek: (timelineMs: number) => void;
}

function VerseRowComponent({
  verse,
  selectedOccurrence,
  activeOccurrence,
  correctedKeys,
  isActiveVerse,
  panel,
  registerVerse,
  onSelectWord,
  onSeek,
}: VerseRowProps) {
  const segments = useMemo(() => verseSegments(verse), [verse]);
  const hasCorrections = correctedKeys.size > 0 && verse.words.some((_, occurrence) => correctedKeys.has(`${verse.key}:${occurrence}`));

  return (
    <article
      className={`verse${isActiveVerse ? ' is-current' : ''}`}
      ref={(element) => registerVerse(verse.key, element)}
      data-verse-key={verse.key}
    >
      <div className="verse-head">
        <button
          type="button"
          className="verse-key"
          onClick={() => onSeek(verse.startMs)}
          title="Перейти к началу аята"
        >
          {verse.key}
        </button>
        <span className="verse-range">{formatRange(verse.startMs, verse.endMs)}</span>
        <span className="verse-head-spacer" />
        {hasCorrections ? <span className="verse-edited">ИЗМЕНЕНО</span> : null}
        <span className="verse-word-count">СЛОВ: {verse.words.length}</span>
      </div>
      <div className="verse-text" dir="rtl" lang="ar">
        {segments.map((segment, index) => {
          if (segment.type === 'gap') {
            return (
              <span className="verse-gap" key={`gap-${index}`}>
                {segment.text}
              </span>
            );
          }
          const occurrence = segment.occurrence ?? 0;
          const word = segment.word;
          if (!word) return null;
          const isActive = activeOccurrence === occurrence;
          const isSelected = selectedOccurrence === occurrence;
          const isCorrected = correctedKeys.has(`${verse.key}:${occurrence}`);
          const classes = [
            'word',
            isActive ? 'is-active' : '',
            isSelected ? 'is-selected' : '',
            isCorrected ? 'is-corrected' : '',
          ]
            .filter(Boolean)
            .join(' ');
          return (
            <button
              key={`word-${occurrence}`}
              type="button"
              className={classes}
              lang="ar"
              aria-pressed={isSelected}
              aria-current={isActive ? 'true' : undefined}
              title={`${formatRange(word.startMs, word.endMs)} · нажмите для исправления`}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => onSelectWord({ verseKey: verse.key, occurrence })}
            >
              {segment.text}
            </button>
          );
        })}
      </div>
      {panel}
    </article>
  );
}

export const VerseRow = memo(VerseRowComponent);
