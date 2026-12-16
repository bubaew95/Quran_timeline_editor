import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { ActionBar } from './components/ActionBar';
import { CorrectionPanel } from './components/CorrectionPanel';
import { Header } from './components/Header';
import { PlayIcon, RefreshIcon, WarningIcon } from './components/Icons';
import { Toast, type ToastData } from './components/Toast';
import { Transport } from './components/Transport';
import { VerseRow } from './components/VerseRow';
import { Waveform } from './components/Waveform';
import { useAudioPlayer } from './hooks/useAudioPlayer';
import {
  audioUrl,
  fetchPeaks,
  fetchTimeline,
  fetchTimelines,
  isApiError,
  saveTimeline,
} from './lib/api';
import { emptyEditorState, editorReducer, firstWordRef, isDirty } from './lib/editorState';
import {
  BASE_STEP_MS,
  SHIFT_STEP_MS,
  adjacentWord,
  applyWordTiming,
  findVerseAt,
  findWordAt,
  findWordLocation,
  timelineEndMs,
  wordNearPlayhead,
} from './lib/timeline';
import { formatBytes, formatPrecise, formatSpan } from './lib/time';
import type { PeaksResponse, TimelineSummary, WordRef } from './types';

const FOLLOW_KEY = 'quran-read-along:follow';
const SPEED_KEY = 'quran-read-along:speed';
const FILE_KEY = 'quran-read-along:file';
const SPEEDS = new Set([0.5, 0.75, 1, 1.25, 1.5, 2]);

function readStoredFollow(): boolean {
  try {
    return window.localStorage.getItem(FOLLOW_KEY) !== '0';
  } catch {
    return true;
  }
}

function readStoredSpeed(): number {
  try {
    const value = Number(window.localStorage.getItem(SPEED_KEY));
    return SPEEDS.has(value) ? value : 1;
  } catch {
    return 1;
  }
}

function messageOf(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

export default function App() {
  const [files, setFiles] = useState<TimelineSummary[]>([]);
  const [filesLoading, setFilesLoading] = useState(true);
  const [filesError, setFilesError] = useState<string | null>(null);
  const [currentFile, setCurrentFile] = useState<string | null>(null);
  const [loadingTimeline, setLoadingTimeline] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selection, setSelection] = useState<WordRef | null>(null);
  const [playbackRange, setPlaybackRange] = useState<{ startMs: number; endMs: number } | null>(null);
  const [loopRange, setLoopRange] = useState(false);
  const [rangeSource, setRangeSource] = useState<'word' | 'manual'>('word');
  const [follow, setFollow] = useState(readStoredFollow);
  const [speed, setSpeed] = useState(readStoredSpeed);
  const [peaks, setPeaks] = useState<PeaksResponse | null>(null);
  const [peaksLoading, setPeaksLoading] = useState(false);
  const [peaksError, setPeaksError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [pendingEdges, setPendingEdges] = useState<Set<'start' | 'end'>>(new Set());
  const [toast, setToast] = useState<ToastData | null>(null);
  const [editor, dispatch] = useReducer(editorReducer, emptyEditorState);

  const timeline = editor.timeline;
  const dirty = isDirty(editor);
  const dirtyCount = editor.corrected.size;
  const currentFileRef = useRef<string | null>(null);
  const dirtyRef = useRef(false);
  dirtyRef.current = dirty;
  const editorRef = useRef(editor);
  editorRef.current = editor;
  const savingRef = useRef(false);
  const loadRequestRef = useRef(0);
  const initialSeekRef = useRef<string | null>(null);
  const verseRefs = useRef(new Map<string, HTMLElement>());
  const lastScrolledVerse = useRef<string | null>(null);
  const toastTimer = useRef<number | undefined>(undefined);

  const summary = useMemo(
    () => files.find((file) => file.file === currentFile) ?? null,
    [files, currentFile],
  );

  const showToast = useCallback((data: ToastData, autoDismiss = true) => {
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    setToast(data);
    if (autoDismiss) {
      toastTimer.current = window.setTimeout(() => setToast(null), 5200);
    }
  }, []);

  useEffect(() => () => {
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
  }, []);

  const offsetMs = timeline?.recording.offsetMs ?? 0;
  const audio = useAudioPlayer({
    src: currentFile ? audioUrl(currentFile) : null,
    offsetMs,
    playbackRate: speed,
  });
  const currentMsRef = useRef(audio.currentMs);
  currentMsRef.current = audio.currentMs;
  const audioDurationMs = audio.durationMs ?? peaks?.durationMs ?? null;
  const durationMs =
    audioDurationMs ?? (timeline ? timelineEndMs(timeline) + Math.max(0, offsetMs) : 0);

  useEffect(() => {
    if (!currentFile) {
      setPeaks(null);
      setPeaksError(null);
      setPeaksLoading(false);
      return;
    }
    let cancelled = false;
    setPeaks(null);
    setPeaksLoading(true);
    setPeaksError(null);
    fetchPeaks(currentFile)
      .then((data) => {
        if (!cancelled) setPeaks(data);
      })
      .catch((error: unknown) => {
        if (!cancelled) setPeaksError(messageOf(error, 'Не удалось прочитать волну'));
      })
      .finally(() => {
        if (!cancelled) setPeaksLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [currentFile]);

  const loadFile = useCallback(
    async (
      file: string,
      options: { force?: boolean; skipConfirm?: boolean; scroll?: boolean } = {},
    ): Promise<boolean> => {
      if (dirtyRef.current && !options.force && !options.skipConfirm) {
        const confirmed = window.confirm(
          'Отменить несохранённые правки и открыть другой таймлайн?',
        );
        if (!confirmed) return false;
      }
      const request = ++loadRequestRef.current;
      setLoadingTimeline(true);
      setLoadError(null);
      setSaveError(null);
      setPeaks(null);
      setPeaksLoading(false);
      setPeaksError(null);
      try {
        const data = await fetchTimeline(file);
        if (request !== loadRequestRef.current) return false;
        dispatch({ type: 'load', timeline: data.timeline, hash: data.hash });
        currentFileRef.current = file;
        setCurrentFile(file);
        const first = firstWordRef(data.timeline);
        const firstLocation = first ? findWordLocation(data.timeline, first) : null;
        setSelection(first);
        setPlaybackRange(
          firstLocation
            ? { startMs: firstLocation.word.startMs, endMs: firstLocation.word.endMs }
            : null,
        );
        setRangeSource('word');
        initialSeekRef.current = null;
        setLoopRange(false);
        lastScrolledVerse.current = null;
        verseRefs.current.clear();
        try {
          window.localStorage.setItem(FILE_KEY, file);
        } catch {
          // Storage may be disabled.
        }
        const url = new URL(window.location.href);
        url.searchParams.set('file', file);
        window.history.replaceState(null, '', url);
        if (options.scroll !== false) window.scrollTo({ top: 0, behavior: 'auto' });
        return true;
      } catch (error) {
        if (request !== loadRequestRef.current) return false;
        const message = messageOf(error, 'Не удалось загрузить таймлайн');
        setLoadError(message);
        showToast(
          {
            kind: 'error',
            message: 'Не удалось открыть таймлайн',
            detail: message,
          },
          false,
        );
        return false;
      } finally {
        if (request === loadRequestRef.current) setLoadingTimeline(false);
      }
    },
    [showToast],
  );

  useEffect(() => {
    let cancelled = false;
    const initialise = async () => {
      setFilesLoading(true);
      try {
        const list = await fetchTimelines();
        if (cancelled) return;
        setFiles(list);
        setFilesError(null);
        if (!list.length) return;
        const params = new URLSearchParams(window.location.search);
        const requested = params.get('file');
        let stored: string | null = null;
        try {
          stored = window.localStorage.getItem(FILE_KEY);
        } catch {
          stored = null;
        }
        const preferred =
          [requested, stored].find(
            (candidate): candidate is string =>
              Boolean(candidate) && list.some((file) => file.file === candidate),
          ) ?? list[0].file;
        await loadFile(preferred, { force: true, skipConfirm: true });
      } catch (error) {
        if (!cancelled) {
          setFilesError(messageOf(error, 'Не удалось прочитать папку output'));
        }
      } finally {
        if (!cancelled) setFilesLoading(false);
      }
    };
    void initialise();
    return () => {
      cancelled = true;
    };
  }, [loadFile]);

  const handleReload = useCallback(async () => {
    if (
      dirtyRef.current &&
      !window.confirm('Отменить несохранённые правки и перечитать файл с диска?')
    ) {
      return;
    }
    setFilesLoading(true);
    try {
      const list = await fetchTimelines();
      setFiles(list);
      setFilesError(null);
      const current = currentFileRef.current;
      const target =
        (current && list.some((file) => file.file === current) ? current : null) ??
        list[0]?.file ??
        null;
      if (target) {
        await loadFile(target, { force: true, skipConfirm: true, scroll: false });
      } else {
        setLoadError('В папке output/ нет JSON-файлов таймлайнов.');
      }
    } catch (error) {
      const message = messageOf(error, 'Не удалось прочитать папку output');
      setFilesError(message);
      showToast(
        { kind: 'error', message: 'Не удалось перечитать с диска', detail: message },
        false,
      );
    } finally {
      setFilesLoading(false);
    }
  }, [loadFile, showToast]);

  useEffect(() => {
    try {
      window.localStorage.setItem(FOLLOW_KEY, follow ? '1' : '0');
    } catch {
      // Storage may be disabled.
    }
  }, [follow]);

  useEffect(() => {
    try {
      window.localStorage.setItem(SPEED_KEY, String(speed));
    } catch {
      // Storage may be disabled.
    }
  }, [speed]);

  useEffect(() => {
    setPendingEdges(new Set());
  }, [selection, currentFile]);

  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty]);

  const registerVerse = useCallback((key: string, element: HTMLElement | null) => {
    if (element) verseRefs.current.set(key, element);
    else verseRefs.current.delete(key);
  }, []);

  const scrollToVerse = useCallback(
    (key: string, block: ScrollLogicalPosition = 'center', behavior: ScrollBehavior = 'smooth') => {
      const element = verseRefs.current.get(key);
      if (element) element.scrollIntoView({ behavior, block });
    },
    [],
  );

  const selected = useMemo(
    () => (timeline && selection ? findWordLocation(timeline, selection) : null),
    [timeline, selection],
  );

  useEffect(() => {
    if (!timeline || !selection) return;
    const location = findWordLocation(timeline, selection);
    if (!location) return;
    setPlaybackRange({
      startMs: location.word.startMs,
      endMs: location.word.endMs,
    });
    setRangeSource('word');
    // Only when the selected word or file changes; edits to the word must not
    // throw away a manually narrowed range.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selection?.verseKey, selection?.occurrence, currentFile]);

  useEffect(() => {
    if (!selected || rangeSource !== 'word') return;
    setPlaybackRange((previous) => {
      if (
        previous &&
        previous.startMs === selected.word.startMs &&
        previous.endMs === selected.word.endMs
      ) {
        return previous;
      }
      return {
        startMs: selected.word.startMs,
        endMs: selected.word.endMs,
      };
    });
  }, [selected?.word.startMs, selected?.word.endMs, rangeSource]);

  const activeVerse = useMemo(
    () => (timeline ? findVerseAt(timeline, audio.currentMs) : null),
    [timeline, audio.currentMs],
  );
  const activeOccurrence =
    follow && activeVerse ? findWordAt(activeVerse, audio.currentMs) : null;

  useEffect(() => {
    if (!follow || !audio.playing || !activeVerse) return;
    if (lastScrolledVerse.current === activeVerse.key) return;
    lastScrolledVerse.current = activeVerse.key;
    scrollToVerse(activeVerse.key, 'center');
  }, [follow, audio.playing, activeVerse, scrollToVerse]);

  useEffect(() => {
    if (!currentFile || !timeline || !audio.ready) return;
    const first = firstWordRef(timeline);
    if (
      !first ||
      !selection ||
      selection.verseKey !== first.verseKey ||
      selection.occurrence !== first.occurrence
    ) {
      return;
    }
    if (initialSeekRef.current === currentFile) return;
    const location = findWordLocation(timeline, first);
    if (!location) return;
    initialSeekRef.current = currentFile;
    audio.seek(location.word.startMs);
  }, [currentFile, timeline, audio.ready, audio.seek, selection]);

  const handleSelectWord = useCallback(
    (ref: WordRef) => {
      setSelection(ref);
      if (!timeline) return;
      const location = findWordLocation(timeline, ref);
      if (!location) return;
      setPlaybackRange({
        startMs: location.word.startMs,
        endMs: location.word.endMs,
      });
      setRangeSource('word');
      audio.seek(location.word.startMs);
      window.setTimeout(() => scrollToVerse(ref.verseKey, 'center'), 40);
    },
    [timeline, audio.seek, scrollToVerse],
  );

  const navigateWord = useCallback(
    (direction: -1 | 1) => {
      if (!timeline) return;
      const target = selection
        ? adjacentWord(timeline, selection, direction)
        : wordNearPlayhead(timeline, currentMsRef.current, direction);
      if (target) {
        handleSelectWord({ verseKey: target.verseKey, occurrence: target.occurrence });
      }
    },
    [timeline, selection, handleSelectWord],
  );

  const nudgeEdge = useCallback(
    (edge: 'start' | 'end', deltaMs: number) => {
      if (!selection) return;
      dispatch({
        type: 'nudge',
        ref: selection,
        edge,
        deltaMs,
        audioDurationMs,
      });
    },
    [selection, audioDurationMs],
  );

  const setEdgeHere = useCallback(
    (edge: 'start' | 'end') => {
      if (!selection) return;
      dispatch({
        type: 'setEdge',
        ref: selection,
        edge,
        valueMs: currentMsRef.current,
        audioDurationMs,
      });
    },
    [selection, audioDurationMs],
  );

  const setEdgeValue = useCallback(
    (edge: 'start' | 'end', valueMs: number) => {
      if (!selection) return;
      dispatch({
        type: 'setEdge',
        ref: selection,
        edge,
        valueMs,
        audioDurationMs,
      });
    },
    [selection, audioDurationMs],
  );

  const playSelectedWord = useCallback(() => {
    if (!selected) return;
    audio.playRange(selected.word.startMs, selected.word.endMs);
  }, [selected, audio.playRange]);

  const handleRangeChange = useCallback(
    (next: { startMs: number; endMs: number } | null) => {
      setPlaybackRange(next);
      setRangeSource('manual');
    },
    [],
  );

  const handlePlayRange = useCallback(() => {
    if (!playbackRange) return;
    audio.playRange(playbackRange.startMs, playbackRange.endMs, loopRange);
  }, [playbackRange, loopRange, audio.playRange]);

  const handleApplyRangeToWord = useCallback(() => {
    if (!selection || !playbackRange) return;
    const current = editorRef.current.timeline;
    if (!current) return;
    const applied = applyWordTiming(
      current,
      selection,
      playbackRange.startMs,
      playbackRange.endMs,
      audioDurationMs,
    );
    if (applied === current) {
      const currentLocation = findWordLocation(current, selection);
      if (currentLocation) {
        setPlaybackRange({
          startMs: currentLocation.word.startMs,
          endMs: currentLocation.word.endMs,
        });
        setRangeSource('word');
      }
      showToast({
        kind: 'info',
        message: 'Тайминг не изменился',
        detail: 'У слова уже такие границы, либо диапазон ограничен соседними словами.',
      });
      return;
    }
    const location = findWordLocation(applied, selection);
    const verse = applied.verses.find((item) => item.key === selection.verseKey);
    const currentVerse = current.verses.find((item) => item.key === selection.verseKey);
    const appliedVerse = applied.verses.find((item) => item.key === selection.verseKey);
    const drift =
      location == null
        ? Number.POSITIVE_INFINITY
        : Math.max(
            Math.abs(location.word.startMs - playbackRange.startMs),
            Math.abs(location.word.endMs - playbackRange.endMs),
          );
    let neighbourShift = 0;
    if (currentVerse && appliedVerse) {
      for (let index = 0; index < currentVerse.words.length; index += 1) {
        if (index === selection.occurrence) continue;
        const before = currentVerse.words[index];
        const after = appliedVerse.words[index];
        neighbourShift = Math.max(
          neighbourShift,
          Math.abs(after.startMs - before.startMs),
          Math.abs(after.endMs - before.endMs),
        );
      }
    }
    if (drift > 100 || neighbourShift > 250) {
      const lines = [
        'Диапазон выходит за допустимые границы выбранного слова.',
        '',
        `Запрошено: ${formatPrecise(playbackRange.startMs)} – ${formatPrecise(playbackRange.endMs)}`,
        location
          ? `Допустимый результат: ${formatPrecise(location.word.startMs)} – ${formatPrecise(location.word.endMs)}`
          : 'Слово нельзя переместить в этот диапазон.',
      ];
      if (neighbourShift > 250) {
        lines.push('', `Соседние слова также изменятся на ${formatSpan(neighbourShift)}.`);
      }
      lines.push('', 'Применить ограниченный тайминг?');
      if (!window.confirm(lines.join('\n'))) return;
    }
    dispatch({
      type: 'timing',
      ref: selection,
      startMs: playbackRange.startMs,
      endMs: playbackRange.endMs,
      audioDurationMs,
    });
    if (location) {
      setPlaybackRange({
        startMs: location.word.startMs,
        endMs: location.word.endMs,
      });
      setRangeSource('word');
    }
    showToast({
      kind: 'success',
      message: 'Диапазон применён к слову',
      detail:
        location && verse
          ? `${verse.key} · слово ${location.word.index} · ${formatPrecise(location.word.startMs)} – ${formatPrecise(location.word.endMs)} · аят ${formatPrecise(verse.startMs)} – ${formatPrecise(verse.endMs)}`
          : undefined,
    });
  }, [selection, playbackRange, audioDurationMs, showToast]);

  const handleToggleLoop = useCallback(() => {
    const next = !loopRange;
    setLoopRange(next);
    if (
      playbackRange &&
      audio.playing &&
      audio.currentMs >= playbackRange.startMs &&
      audio.currentMs < playbackRange.endMs
    ) {
      audio.playRange(playbackRange.startMs, playbackRange.endMs, next);
    }
  }, [loopRange, playbackRange, audio.playing, audio.currentMs, audio.playRange]);

  const handleClearRange = useCallback(() => {
    setPlaybackRange(null);
    setLoopRange(false);
    setRangeSource('manual');
    audio.clearRangePlayback();
  }, [audio.clearRangePlayback]);

  const handleToggleFollow = useCallback(() => {
    setFollow((previous) => {
      const next = !previous;
      if (next && timeline) {
        const verse = findVerseAt(timeline, currentMsRef.current);
        if (verse) window.setTimeout(() => scrollToVerse(verse.key, 'center'), 20);
      }
      return next;
    });
  }, [timeline, scrollToVerse]);

  const handlePendingChange = useCallback(
    (edge: 'start' | 'end', pending: boolean) => {
      setPendingEdges((previous) => {
        if (previous.has(edge) === pending) return previous;
        const next = new Set(previous);
        if (pending) next.add(edge);
        else next.delete(edge);
        return next;
      });
    },
    [],
  );

  const handleSave = useCallback(async () => {
    const active = document.activeElement;
    if (active instanceof HTMLInputElement && active.classList.contains('time-input')) {
      active.blur();
    }
    // Let a blur-commit in the time field reach the reducer before reading
    // the latest state.
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    if (savingRef.current) return;

    const latest = editorRef.current;
    const file = currentFileRef.current;
    if (!file || !latest.timeline || !latest.hash || !isDirty(latest)) return;
    const submitted = latest.timeline;
    const baseHash = latest.hash;
    savingRef.current = true;
    setSaving(true);
    setSaveError(null);
    try {
      const result = await saveTimeline(file, submitted, baseHash);
      dispatch({ type: 'saved', hash: result.hash, timeline: submitted });
      showToast({
        kind: 'success',
        message: 'Таймлайн сохранён',
        detail: `output/${file} · ${formatBytes(result.bytes)}${
          result.backup ? ` · резервная копия output/.backups/${result.backup}` : ''
        }`,
      });
      fetchTimelines()
        .then((list) => setFiles(list))
        .catch(() => {});
    } catch (error) {
      const message = messageOf(error, 'Не удалось сохранить таймлайн');
      const conflict = isApiError(error) && error.status === 409;
      setSaveError(message);
      showToast(
        {
          kind: 'error',
          message: conflict ? 'Файл изменён на диске' : 'Не удалось сохранить таймлайн',
          detail: message,
          action: conflict
            ? {
                label: 'Перечитать',
                onClick: () => {
                  setToast(null);
                  void handleReload();
                },
              }
            : undefined,
        },
        false,
      );
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }, [showToast, handleReload]);

  const handleDiscard = useCallback(async () => {
    const active = document.activeElement;
    if (active instanceof HTMLInputElement && active.classList.contains('time-input')) {
      active.blur();
    }
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    if (savingRef.current || !isDirty(editorRef.current)) return;
    dispatch({ type: 'discard' });
    setSaveError(null);
    showToast({
      kind: 'info',
      message: 'Правки отменены',
      detail: 'Таймлайн возвращён к последнему сохранённому состоянию.',
    });
  }, [showToast]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
        event.preventDefault();
        void handleSave();
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      if (
        target?.closest(
          'input, textarea, select, [contenteditable="true"], [data-hotkeys-ignore="true"]',
        )
      ) {
        return;
      }
      if (event.code === 'Space') {
        if (target?.closest('button')) return;
        event.preventDefault();
        audio.toggle();
        return;
      }
      if (event.key === 'Escape') {
        setSelection(null);
        return;
      }
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault();
        navigateWord(event.key === 'ArrowRight' ? 1 : -1);
        return;
      }
      if (
        event.code === 'BracketLeft' ||
        event.code === 'BracketRight' ||
        event.code === 'Comma' ||
        event.code === 'Period'
      ) {
        if (!selection) return;
        event.preventDefault();
        const step = event.shiftKey ? SHIFT_STEP_MS : BASE_STEP_MS;
        if (event.code === 'BracketLeft') nudgeEdge('start', -step);
        else if (event.code === 'BracketRight') nudgeEdge('start', step);
        else if (event.code === 'Comma') nudgeEdge('end', -step);
        else nudgeEdge('end', step);
        return;
      }
      const key = event.key.toLowerCase();
      if (key === 's' || key === 'e') {
        if (!selection || event.repeat) return;
        event.preventDefault();
        setEdgeHere(key === 's' ? 'start' : 'end');
        return;
      }
      if (key === 'p') {
        if (!selection || event.repeat) return;
        event.preventDefault();
        playSelectedWord();
        return;
      }
      if (key === 'f') {
        event.preventDefault();
        handleToggleFollow();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    audio.toggle,
    handleSave,
    navigateWord,
    selection,
    nudgeEdge,
    playSelectedWord,
    setEdgeHere,
    handleToggleFollow,
  ]);

  const panel = selected ? (
    <CorrectionPanel
      verse={selected.verse}
      word={selected.word}
      playheadMs={audio.currentMs}
      stepMs={BASE_STEP_MS}
      onClose={() => setSelection(null)}
      onPlayWord={playSelectedWord}
      onAdjustStart={(delta) => nudgeEdge('start', delta)}
      onAdjustEnd={(delta) => nudgeEdge('end', delta)}
      onChangeStart={(value) => setEdgeValue('start', value)}
      onChangeEnd={(value) => setEdgeValue('end', value)}
      onPendingChange={handlePendingChange}
      onSetStartHere={() => setEdgeHere('start')}
      onSetEndHere={() => setEdgeHere('end')}
    />
  ) : null;

  const showInitialLoading =
    !timeline && !loadError && (filesLoading || loadingTimeline) && !filesError;
  const showEmpty =
    !timeline && !showInitialLoading && !loadError && !filesError && !filesLoading;
  const showFilesError = !timeline && !showInitialLoading && filesError;

  return (
    <div className="app">
      <div className="ambient ambient-a" />
      <div className="ambient ambient-b" />
      <div className="frame">
        <Header
          files={files}
          currentFile={currentFile}
          summary={summary}
          follow={follow}
          loadingFiles={filesLoading}
          onToggleFollow={handleToggleFollow}
          onSelectFile={(file) => {
            if (file && file !== currentFileRef.current) void loadFile(file);
          }}
          onReload={() => void handleReload()}
        />

        {timeline ? (
          <>
            <section className="player" aria-label="Плеер чтения">
              <Waveform
                fileKey={currentFile}
                peaks={peaks}
                loading={peaksLoading}
                error={peaksError}
                durationMs={durationMs}
                offsetMs={offsetMs}
                currentMs={audio.currentMs}
                verses={timeline.verses}
                selected={selected ? { startMs: selected.word.startMs, endMs: selected.word.endMs } : null}
                range={playbackRange}
                loop={loopRange}
                onSeek={audio.seek}
                onRangeChange={handleRangeChange}
                onPlayRange={handlePlayRange}
                onApplyRange={handleApplyRangeToWord}
                onToggleLoop={handleToggleLoop}
                onClearRange={handleClearRange}
              />
              <Transport
                playing={audio.playing}
                currentMs={audio.currentMs}
                durationMs={durationMs}
                speed={speed}
                audioReady={audio.ready}
                audioError={audio.error}
                onToggle={audio.toggle}
                onSpeedChange={setSpeed}
              />
              {audio.error ? (
                <div className="player-note">
                  <WarningIcon size={14} />
                  Воспроизведение недоступно. Правка и сохранение работают.
                  <span>{audio.error}</span>
                </div>
              ) : null}
              {loadError ? (
                <div className="player-note is-error">
                  <WarningIcon size={14} />
                  {loadError}
                  <button type="button" onClick={() => void handleReload()}>
                    Повторить
                  </button>
                </div>
              ) : null}
            </section>

            <main className="verses" aria-label={`Аяты суры ${timeline.id}`}>
              {timeline.verses.map((verse) => {
                const isSelectedVerse = selected?.verse.key === verse.key;
                return (
                  <VerseRow
                    key={verse.key}
                    verse={verse}
                    selectedOccurrence={isSelectedVerse ? selected?.occurrence ?? null : null}
                    activeOccurrence={activeVerse?.key === verse.key ? activeOccurrence : null}
                    correctedKeys={editor.corrected}
                    isActiveVerse={activeVerse?.key === verse.key}
                    panel={isSelectedVerse ? panel : null}
                    registerVerse={registerVerse}
                    onSelectWord={handleSelectWord}
                    onSeek={audio.seek}
                  />
                );
              })}
            </main>

            <ActionBar
              file={currentFile}
              dirtyCount={dirtyCount}
              dirty={dirty}
              saving={saving}
              saveError={saveError}
              pendingDraft={pendingEdges.size > 0}
              onSave={() => void handleSave()}
              onDiscard={() => void handleDiscard()}
            />
          </>
        ) : (
          <section className="state-panel">
            {showInitialLoading ? (
              <>
                <span className="large-spinner" />
                <h2>Загрузка таймлайна…</h2>
                <p>Читаю JSON, аудио и строю волну.</p>
              </>
            ) : null}
            {showEmpty ? (
              <>
                <span className="state-icon">
                  <PlayIcon size={22} />
                </span>
                <h2>Пока нет таймлайнов</h2>
                <p>
                  Положите сгенерированный <code>surah_*.json</code> в папку{' '}
                  <code>output/</code> проекта и перезагрузите страницу.
                </p>
                <pre>
                  <code>
                    output/surah_78.json · input/audio/78.mp3
                  </code>
                </pre>
                <button type="button" className="outline-button" onClick={() => void handleReload()}>
                  <RefreshIcon size={15} /> Перечитать файлы
                </button>
              </>
            ) : null}
            {showFilesError ? (
              <>
                <span className="state-icon is-error">
                  <WarningIcon size={22} />
                </span>
                <h2>Не удалось загрузить данные редактора</h2>
                <p>{filesError}</p>
                <button type="button" className="outline-button" onClick={() => void handleReload()}>
                  <RefreshIcon size={15} /> Попробовать снова
                </button>
              </>
            ) : null}
            {loadError && !showInitialLoading ? (
              <>
                <span className="state-icon is-error">
                  <WarningIcon size={22} />
                </span>
                <h2>Не удалось открыть таймлайн</h2>
                <p>{loadError}</p>
                <button type="button" className="outline-button" onClick={() => void handleReload()}>
                  <RefreshIcon size={15} /> Перечитать файлы
                </button>
              </>
            ) : null}
          </section>
        )}
      </div>
      {toast ? <Toast toast={toast} onDismiss={() => setToast(null)} /> : null}
    </div>
  );
}
