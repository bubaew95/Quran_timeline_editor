import { useEffect, useRef, useState } from 'react';
import type { Verse, Word } from '../types';
import { formatPrecise, parseTimeInput } from '../lib/time';
import { wordText } from '../lib/timeline';
import { CloseIcon, MinusIcon, PlayIcon, PlusIcon } from './Icons';

interface CorrectionPanelProps {
  verse: Verse;
  word: Word;
  playheadMs: number;
  stepMs: number;
  onClose: () => void;
  onPlayWord: () => void;
  onAdjustStart: (deltaMs: number) => void;
  onAdjustEnd: (deltaMs: number) => void;
  onChangeStart: (valueMs: number) => void;
  onChangeEnd: (valueMs: number) => void;
  onPendingChange: (edge: 'start' | 'end', pending: boolean) => void;
  onSetStartHere: () => void;
  onSetEndHere: () => void;
}

interface TimeControlProps {
  label: string;
  edge: 'start' | 'end';
  valueMs: number;
  onMinus: () => void;
  onPlus: () => void;
  onCommitTime: (valueMs: number) => void;
  onPendingChange: (edge: 'start' | 'end', pending: boolean) => void;
  onHere: () => void;
}

function EditableTimeValue({
  label,
  edge,
  valueMs,
  onCommitTime,
  onPendingChange,
}: {
  label: string;
  edge: 'start' | 'end';
  valueMs: number;
  onCommitTime: (valueMs: number) => void;
  onPendingChange: (edge: 'start' | 'end', pending: boolean) => void;
}) {
  const formatted = formatPrecise(valueMs);
  const [draft, setDraft] = useState(formatted);
  const [focused, setFocused] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const cancelRef = useRef(false);

  useEffect(() => {
    if (!focused) {
      setDraft(formatted);
      setInvalid(false);
    }
  }, [formatted, focused]);

  useEffect(() => {
    onPendingChange(edge, draft.trim() !== formatted);
  }, [draft, formatted, edge, onPendingChange]);

  useEffect(() => () => onPendingChange(edge, false), [edge, onPendingChange]);

  const commit = (): boolean => {
    const text = draft.trim();
    if (text === formatted) {
      setInvalid(false);
      return true;
    }
    const parsed = parseTimeInput(text);
    if (parsed == null) {
      setInvalid(true);
      return false;
    }
    setInvalid(false);
    onCommitTime(parsed);
    return true;
  };

  return (
    <input
      type="text"
      className={`time-input${invalid ? ' is-invalid' : ''}`}
      value={draft}
      aria-label={`${label}: время`}
      aria-invalid={invalid}
      title="Введите время и нажмите Enter. Форматы: 0:18.88, 18.88, 1:02:03.45"
      spellCheck={false}
      autoComplete="off"
      inputMode="text"
      onFocus={(event) => {
        setFocused(true);
        setInvalid(false);
        event.currentTarget.select();
      }}
      onChange={(event) => {
        setDraft(event.target.value);
        if (invalid) setInvalid(false);
      }}
      onBlur={() => {
        setFocused(false);
        if (cancelRef.current) {
          cancelRef.current = false;
          setDraft(formatted);
          setInvalid(false);
          return;
        }
        if (!commit()) {
          setDraft(formatted);
          setInvalid(false);
        }
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          const text = draft.trim();
          if (text !== formatted && parseTimeInput(text) == null) {
            setInvalid(true);
            return;
          }
          event.currentTarget.blur();
        } else if (event.key === 'Escape') {
          event.preventDefault();
          cancelRef.current = true;
          event.currentTarget.blur();
        }
      }}
    />
  );
}

function TimeControl({
  label,
  edge,
  valueMs,
  onMinus,
  onPlus,
  onCommitTime,
  onPendingChange,
  onHere,
}: TimeControlProps) {
  return (
    <div className="time-control">
      <span className="time-label">{label}</span>
      <button type="button" className="step-button" onClick={onMinus} aria-label={`Уменьшить ${label.toLowerCase()}`}>
        <MinusIcon />
      </button>
      <EditableTimeValue
        label={label}
        edge={edge}
        valueMs={valueMs}
        onCommitTime={onCommitTime}
        onPendingChange={onPendingChange}
      />
      <button type="button" className="step-button" onClick={onPlus} aria-label={`Увеличить ${label.toLowerCase()}`}>
        <PlusIcon />
      </button>
      <button
        type="button"
        className="here-button"
        onClick={onHere}
        title={`Поставить ${label.toLowerCase()} в позицию плейхэда`}
      >
        СЮДА
      </button>
    </div>
  );
}

export function CorrectionPanel({
  verse,
  word,
  playheadMs,
  stepMs,
  onClose,
  onPlayWord,
  onAdjustStart,
  onAdjustEnd,
  onChangeStart,
  onChangeEnd,
  onPendingChange,
  onSetStartHere,
  onSetEndHere,
}: CorrectionPanelProps) {
  const text = wordText(verse, word);
  const playheadInside = playheadMs >= word.startMs && playheadMs < word.endMs;

  return (
    <section className="correction" aria-label={`Исправление ${text}`}>
      <div className="correction-head">
        <div className="correction-title">
          <span className="micro-label correction-label">ИСПРАВЛЕНИЕ</span>
          <span className="correction-word" dir="rtl" lang="ar">
            {text}
          </span>
          <span className="correction-meta">
            {verse.key} · слово {word.index}
            {playheadInside ? <em> · плейхэд внутри</em> : null}
          </span>
        </div>
        <div className="correction-actions">
          <button type="button" className="square-button" onClick={onPlayWord} title="Проиграть слово (P)" aria-label="Проиграть слово">
            <PlayIcon size={15} />
          </button>
          <button type="button" className="square-button" onClick={onClose} title="Закрыть исправление (Esc)" aria-label="Закрыть исправление">
            <CloseIcon size={15} />
          </button>
        </div>
      </div>
      <div className="correction-controls">
        <TimeControl
          label="НАЧАЛО"
          edge="start"
          valueMs={word.startMs}
          onMinus={() => onAdjustStart(-stepMs)}
          onPlus={() => onAdjustStart(stepMs)}
          onCommitTime={onChangeStart}
          onPendingChange={onPendingChange}
          onHere={onSetStartHere}
        />
        <TimeControl
          label="КОНЕЦ"
          edge="end"
          valueMs={word.endMs}
          onMinus={() => onAdjustEnd(-stepMs)}
          onPlus={() => onAdjustEnd(stepMs)}
          onCommitTime={onChangeEnd}
          onPendingChange={onPendingChange}
          onHere={onSetEndHere}
        />
      </div>
      <div className="correction-hints">
        <span className="hint">
          <kbd>←</kbd>
          <kbd>→</kbd> слово
        </span>
        <span className="hint">
          <kbd>[</kbd>
          <kbd>]</kbd> начало
        </span>
        <span className="hint">
          <kbd>,</kbd>
          <kbd>.</kbd> конец
        </span>
        <span className="hint">
          <kbd>S</kbd>
          <kbd>E</kbd> к плейхэду
        </span>
        <span className="hint">
          <kbd>P</kbd> проиграть слово
        </span>
        <span className="hint">
          <kbd>Enter</kbd> применить время
        </span>
        <span className="hint step-hint">{stepMs} мс · Shift ×10</span>
      </div>
    </section>
  );
}
