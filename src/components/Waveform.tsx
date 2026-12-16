import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import type { PeaksResponse, Verse } from '../types';
import { clamp, formatPrecise, formatSpan } from '../lib/time';
import { CheckIcon, CloseIcon, MinusIcon, PlayIcon, PlusIcon } from './Icons';

interface PlaybackRange {
  startMs: number;
  endMs: number;
}

interface WaveformProps {
  fileKey: string | null;
  peaks: PeaksResponse | null;
  loading: boolean;
  error: string | null;
  durationMs: number;
  offsetMs: number;
  currentMs: number;
  verses: Verse[];
  selected: { startMs: number; endMs: number } | null;
  range: PlaybackRange | null;
  loop: boolean;
  onSeek: (timelineMs: number) => void;
  onRangeChange: (range: PlaybackRange | null) => void;
  onPlayRange: () => void;
  onApplyRange: () => void;
  onToggleLoop: () => void;
  onClearRange: () => void;
}

interface PanDragState {
  pointerId: number;
  startClientX: number;
  startScroll: number;
}

interface DragState {
  pointerId: number;
  startClientX: number;
  startMs: number;
  mode: 'new' | 'start' | 'end';
  anchorStartMs?: number;
  anchorEndMs?: number;
  moved: boolean;
}

const ZOOM_LEVELS = [1, 2, 4, 8, 16, 32, 64];
const MAX_ZOOM = ZOOM_LEVELS[ZOOM_LEVELS.length - 1];
const BAR_SPACING = 3.2;
const HANDLE_HIT = 9;
const MIN_RANGE_MS = 20;

export function Waveform({
  fileKey,
  peaks,
  loading,
  error,
  durationMs,
  offsetMs,
  currentMs,
  verses,
  selected,
  range,
  loop,
  onSeek,
  onRangeChange,
  onPlayRange,
  onApplyRange,
  onToggleLoop,
  onClearRange,
}: WaveformProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const panRef = useRef<HTMLDivElement | null>(null);
  const panDragRef = useRef<PanDragState | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const focusRatioRef = useRef<number | null>(null);
  const scrollLeftRef = useRef(0);
  const rangeRef = useRef(range);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [zoom, setZoom] = useState(1);
  const [scrollLeft, setScrollLeft] = useState(0);
  const [hoverX, setHoverX] = useState<number | null>(null);
  const [hoverMs, setHoverMs] = useState<number | null>(null);
  const [hoverEdge, setHoverEdge] = useState<'start' | 'end' | null>(null);
  const [dragging, setDragging] = useState(false);

  scrollLeftRef.current = scrollLeft;
  rangeRef.current = range;
  const width = size.width;
  const height = size.height;
  const timelineDuration = Math.max(0, durationMs - offsetMs);
  const contentWidth = width * zoom;
  const maxScroll = Math.max(0, contentWidth - width);

  useEffect(() => {
    const element = stageRef.current;
    if (!element) return;
    const measure = () => {
      setSize({
        width: Math.max(0, Math.floor(element.clientWidth)),
        height: Math.max(0, Math.floor(element.clientHeight)),
      });
    };
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    measure();
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    setZoom(1);
    setScrollLeft(0);
    setHoverX(null);
    setHoverMs(null);
    setHoverEdge(null);
    setDragging(false);
    dragRef.current = null;
    panDragRef.current = null;
    focusRatioRef.current = null;
  }, [fileKey]);

  const ratioOf = useCallback(
    (timelineMs: number) => {
      if (durationMs <= 0) return 0;
      return clamp((timelineMs + offsetMs) / durationMs, 0, 1);
    },
    [durationMs, offsetMs],
  );

  const timeAtContentX = useCallback(
    (contentX: number) => {
      if (contentWidth <= 0) return 0;
      return clamp(
        (contentX / contentWidth) * durationMs - offsetMs,
        0,
        timelineDuration,
      );
    },
    [contentWidth, durationMs, offsetMs, timelineDuration],
  );

  const screenX = useCallback(
    (timelineMs: number) => ratioOf(timelineMs) * contentWidth - scrollLeft,
    [ratioOf, contentWidth, scrollLeft],
  );

  const moveScroll = useCallback(
    (nextScroll: number) => {
      const next = clamp(nextScroll, 0, maxScroll);
      setScrollLeft(next);
      return next;
    },
    [maxScroll],
  );

  const centerTime = useCallback(
    (timelineMs: number) => {
      if (width <= 0 || zoom <= 1) return;
      moveScroll(ratioOf(timelineMs) * contentWidth - width / 2);
    },
    [width, zoom, moveScroll, ratioOf, contentWidth],
  );

  const zoomTo = useCallback(
    (nextZoom: number, focusMs = currentMs) => {
      if (nextZoom === zoom) {
        centerTime(focusMs);
        return;
      }
      focusRatioRef.current = ratioOf(focusMs);
      setZoom(nextZoom);
    },
    [zoom, centerTime, ratioOf, currentMs],
  );

  const zoomIn = () => {
    const index = ZOOM_LEVELS.indexOf(zoom);
    zoomTo(ZOOM_LEVELS[Math.min(ZOOM_LEVELS.length - 1, index + 1)]);
  };

  const zoomOut = () => {
    const index = ZOOM_LEVELS.indexOf(zoom);
    zoomTo(ZOOM_LEVELS[Math.max(0, index - 1)]);
  };

  const resetZoom = () => {
    moveScroll(0);
    if (zoom === 1) return;
    focusRatioRef.current = 0;
    setZoom(1);
  };

  useEffect(() => {
    if (width <= 0) return;
    const ratio = focusRatioRef.current;
    if (ratio == null) {
      if (zoom === 1 && scrollLeft !== 0) moveScroll(0);
      return;
    }
    focusRatioRef.current = null;
    moveScroll(ratio * contentWidth - width / 2);
    // scrollLeft is intentionally not a dependency: this effect only reacts to
    // a zoom operation and must not fight manual scrolling.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoom, width]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || zoom <= 1) return;
    const handleWheel = (event: WheelEvent) => {
      const delta =
        Math.abs(event.deltaX) > Math.abs(event.deltaY)
          ? event.deltaX
          : event.shiftKey
            ? event.deltaY
            : 0;
      if (delta === 0) return;
      event.preventDefault();
      moveScroll(scrollLeftRef.current + delta);
    };
    stage.addEventListener('wheel', handleWheel, { passive: false });
    return () => stage.removeEventListener('wheel', handleWheel);
  }, [zoom, moveScroll]);

  useEffect(() => {
    if (zoom <= 1 || width <= 0) return;
    const x = screenX(currentMs);
    if (x < 24 || x > width - 24) {
      centerTime(currentMs);
    }
    // This should run when the playhead moves, not when the user zooms or pans.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentMs]);

  useEffect(() => {
    if (!selected || zoom <= 1 || width <= 0) return;
    const startX = screenX(selected.startMs);
    const endX = screenX(selected.endMs);
    if (startX < 8 || endX > width - 8) {
      centerTime((selected.startMs + selected.endMs) / 2);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.startMs, selected?.endMs]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || width <= 0 || height <= 0) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const pixelWidth = Math.round(width * dpr);
    const pixelHeight = Math.round(height * dpr);
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
    }
    const context = canvas.getContext('2d');
    if (!context) return;
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    context.clearRect(0, 0, width, height);
    const center = height / 2;

    context.strokeStyle = 'rgba(240, 231, 214, 0.07)';
    context.lineWidth = 1;
    context.beginPath();
    context.moveTo(0, center + 0.5);
    context.lineTo(width, center + 0.5);
    context.stroke();

    const playheadContentX = ratioOf(currentMs) * contentWidth;
    if (peaks && peaks.peaks.length >= 2 && contentWidth > 0) {
      let scale = 0.0001;
      for (const value of peaks.peaks) scale = Math.max(scale, Math.abs(value));
      const gain = 1 / Math.max(0.08, scale);
      const totalPoints = peaks.peaks.length / 2;
      const bars = Math.ceil(width / BAR_SPACING) + 1;
      for (let bar = 0; bar < bars; bar += 1) {
        const x = bar * BAR_SPACING;
        const contentStart = scrollLeft + x;
        const contentEnd = contentStart + BAR_SPACING;
        const fromRatio = clamp(contentStart / contentWidth, 0, 1);
        const toRatio = clamp(contentEnd / contentWidth, 0, 1);
        const from = Math.min(
          totalPoints - 1,
          Math.max(0, Math.floor(fromRatio * totalPoints)),
        );
        const to = Math.max(
          from + 1,
          Math.min(totalPoints, Math.ceil(toRatio * totalPoints)),
        );
        let min = 1;
        let max = -1;
        for (let index = from; index < to; index += 1) {
          const low = peaks.peaks[index * 2];
          const high = peaks.peaks[index * 2 + 1];
          if (low < min) min = low;
          if (high > max) max = high;
        }
        if (min > max) {
          min = 0;
          max = 0;
        }
        const top = center - clamp(max * gain, -1, 1) * (height * 0.46);
        const bottom = center - clamp(min * gain, -1, 1) * (height * 0.46);
        context.fillStyle =
          contentStart <= playheadContentX
            ? 'rgba(109, 201, 180, 0.74)'
            : 'rgba(139, 131, 116, 0.52)';
        context.fillRect(x, top, Math.max(1, BAR_SPACING - 1.6), Math.max(1, bottom - top));
      }
    }

    for (const verse of verses) {
      const x = screenX(verse.startMs);
      if (x <= 0.5 || x >= width) continue;
      context.strokeStyle = 'rgba(240, 231, 214, 0.09)';
      context.lineWidth = 1;
      context.beginPath();
      context.moveTo(Math.round(x) + 0.5, 4);
      context.lineTo(Math.round(x) + 0.5, height - 4);
      context.stroke();
    }

    if (selected) {
      const startX = screenX(selected.startMs);
      const endX = screenX(selected.endMs);
      if (endX > 0 && startX < width) {
        context.fillStyle = 'rgba(240, 160, 140, 0.07)';
        context.fillRect(
          Math.max(0, startX),
          0,
          Math.max(1, Math.min(width, endX) - Math.max(0, startX)),
          height,
        );
        context.strokeStyle = 'rgba(240, 160, 140, 0.38)';
        context.lineWidth = 1;
        context.beginPath();
        if (startX >= 0 && startX <= width) {
          context.moveTo(Math.round(startX) + 0.5, 0);
          context.lineTo(Math.round(startX) + 0.5, height);
        }
        if (endX >= 0 && endX <= width) {
          context.moveTo(Math.round(endX) + 0.5, 0);
          context.lineTo(Math.round(endX) + 0.5, height);
        }
        context.stroke();
      }
    }

    if (range) {
      const startX = screenX(range.startMs);
      const endX = screenX(range.endMs);
      if (endX > 0 && startX < width) {
        const visibleStart = Math.max(0, startX);
        const visibleEnd = Math.min(width, endX);
        context.fillStyle = 'rgba(226, 179, 107, 0.12)';
        context.fillRect(visibleStart, 0, Math.max(1, visibleEnd - visibleStart), height);
        context.strokeStyle = 'rgba(226, 179, 107, 0.92)';
        context.lineWidth = 2;
        for (const edge of [startX, endX]) {
          if (edge < -1 || edge > width + 1) continue;
          context.beginPath();
          context.moveTo(edge, 0);
          context.lineTo(edge, height);
          context.stroke();
          context.fillStyle = '#e2b36b';
          context.beginPath();
          context.arc(edge, 7, 3.2, 0, Math.PI * 2);
          context.arc(edge, height - 7, 3.2, 0, Math.PI * 2);
          context.fill();
        }
      }
    }

    const playX = screenX(currentMs);
    if (playX >= -2 && playX <= width + 2) {
      context.save();
      context.shadowColor = 'rgba(109, 201, 180, 0.7)';
      context.shadowBlur = 12;
      context.strokeStyle = '#6dc9b4';
      context.lineWidth = 2;
      context.beginPath();
      context.moveTo(playX, 0);
      context.lineTo(playX, height);
      context.stroke();
      context.restore();
      context.fillStyle = '#6dc9b4';
      context.beginPath();
      context.arc(playX, 5, 3.5, 0, Math.PI * 2);
      context.fill();
    } else {
      const direction = playX < 0 ? 1 : -1;
      const x = playX < 0 ? 0 : width;
      context.fillStyle = 'rgba(109, 201, 180, 0.9)';
      context.beginPath();
      context.moveTo(x, center - 5);
      context.lineTo(x, center + 5);
      context.lineTo(x + 6 * direction, center);
      context.closePath();
      context.fill();
    }
  }, [
    peaks,
    width,
    height,
    currentMs,
    offsetMs,
    durationMs,
    verses,
    selected,
    range,
    zoom,
    scrollLeft,
    ratioOf,
    screenX,
    contentWidth,
  ]);

  const timelineTimeFromClientX = (clientX: number): number => {
    const element = stageRef.current;
    if (!element || contentWidth <= 0) return 0;
    const rect = element.getBoundingClientRect();
    const x = clamp(clientX - rect.left, 0, width);
    return timeAtContentX(scrollLeft + x);
  };

  const edgeAt = (clientX: number): 'start' | 'end' | null => {
    if (!range) return null;
    const element = stageRef.current;
    if (!element) return null;
    const x = clamp(clientX - element.getBoundingClientRect().left, 0, width);
    if (Math.abs(x - screenX(range.startMs)) <= HANDLE_HIT) return 'start';
    if (Math.abs(x - screenX(range.endMs)) <= HANDLE_HIT) return 'end';
    return null;
  };

  const updateHover = (event: ReactPointerEvent<HTMLDivElement>) => {
    const element = stageRef.current;
    if (!element) return;
    const rect = element.getBoundingClientRect();
    const x = clamp(event.clientX - rect.left, 0, width);
    setHoverX(x);
    setHoverMs(timeAtContentX(scrollLeft + x));
    if (!dragRef.current) setHoverEdge(edgeAt(event.clientX));
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.currentTarget.focus();
    const time = timelineTimeFromClientX(event.clientX);

    if (event.shiftKey && range) {
      let next: PlaybackRange | null = null;
      if (time < range.startMs) {
        next = { startMs: Math.round(time), endMs: range.endMs };
      } else if (time > range.endMs) {
        next = { startMs: range.startMs, endMs: Math.round(time) };
      }
      if (next && next.endMs - next.startMs >= MIN_RANGE_MS) {
        onRangeChange(next);
        return;
      }
    }

    const edge = edgeAt(event.clientX);
    dragRef.current = {
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startMs: time,
      mode: edge ?? 'new',
      anchorStartMs: range?.startMs,
      anchorEndMs: range?.endMs,
      moved: false,
    };
    setDragging(true);
    event.currentTarget.setPointerCapture(event.pointerId);
    updateHover(event);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    updateHover(event);
    const drag = dragRef.current;
    if (!drag) return;
    if (!drag.moved && Math.abs(event.clientX - drag.startClientX) < 3) return;
    drag.moved = true;
    const time = timelineTimeFromClientX(event.clientX);

    if (drag.mode === 'new') {
      const startMs = Math.min(drag.startMs, time);
      const endMs = Math.max(drag.startMs, time);
      if (endMs - startMs >= MIN_RANGE_MS) {
        onRangeChange({ startMs: Math.round(startMs), endMs: Math.round(endMs) });
      }
      return;
    }

    if (drag.mode === 'start') {
      const endMs = drag.anchorEndMs ?? time;
      const startMs = Math.min(time, endMs - MIN_RANGE_MS);
      if (endMs - startMs >= MIN_RANGE_MS) {
        onRangeChange({ startMs: Math.round(startMs), endMs: Math.round(endMs) });
      }
      return;
    }

    const startMs = drag.anchorStartMs ?? time;
    const endMs = Math.max(time, startMs + MIN_RANGE_MS);
    if (endMs - startMs >= MIN_RANGE_MS) {
      onRangeChange({ startMs: Math.round(startMs), endMs: Math.round(endMs) });
    }
  };

  const handlePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    dragRef.current = null;
    setDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    if (drag && drag.moved && rangeRef.current) {
      onSeek(rangeRef.current.startMs);
    } else if (drag && !drag.moved && drag.mode === 'new') {
      onSeek(drag.startMs);
    }
  };

  const handlePointerCancel = () => {
    dragRef.current = null;
    setDragging(false);
  };

  const focusRange = () => {
    if (!range || timelineDuration <= 0) return;
    const mid = (range.startMs + range.endMs) / 2;
    const span = Math.max(1, range.endMs - range.startMs);
    const desired = clamp((timelineDuration / span) * 0.55, 1, MAX_ZOOM);
    const next = ZOOM_LEVELS.find((level) => level >= desired) ?? MAX_ZOOM;
    if (next === zoom) {
      centerTime(mid);
      return;
    }
    focusRatioRef.current = ratioOf(mid);
    setZoom(next);
  };

  const handlePanDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || contentWidth <= 0) return;
    const track = panRef.current;
    if (!track) return;
    event.preventDefault();
    event.currentTarget.focus();
    const rect = track.getBoundingClientRect();
    if (rect.width <= 0) return;
    const x = clamp(event.clientX - rect.left, 0, rect.width);
    const thumbWidth = Math.max(18, (width / contentWidth) * rect.width);
    const thumbLeft = (scrollLeftRef.current / contentWidth) * rect.width;
    let startScroll = scrollLeftRef.current;
    if (x < thumbLeft || x > thumbLeft + thumbWidth) {
      startScroll = moveScroll(
        (x / rect.width) * contentWidth - width / 2,
      );
    }
    panDragRef.current = {
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startScroll,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handlePanMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = panDragRef.current;
    const track = panRef.current;
    if (!drag || !track) return;
    const rect = track.getBoundingClientRect();
    if (rect.width <= 0) return;
    const delta = event.clientX - drag.startClientX;
    moveScroll(drag.startScroll + delta * (contentWidth / rect.width));
  };

  const handlePanUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    panDragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const handlePanKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const step = Math.max(40, width * 0.15);
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      moveScroll(scrollLeftRef.current - step);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      moveScroll(scrollLeftRef.current + step);
    } else if (event.key === 'Home') {
      event.preventDefault();
      moveScroll(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      moveScroll(maxScroll);
    }
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 1000 : 5000;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      event.stopPropagation();
      onSeek(currentMs + (event.key === 'ArrowRight' ? step : -step));
      return;
    }
    if (event.key === 'Home') {
      event.preventDefault();
      event.stopPropagation();
      onSeek(0);
      return;
    }
    if (event.key === 'End') {
      event.preventDefault();
      event.stopPropagation();
      onSeek(timelineDuration);
      return;
    }
    if (event.key === '+' || event.key === '=') {
      event.preventDefault();
      event.stopPropagation();
      zoomIn();
      return;
    }
    if (event.key === '-' || event.key === '_') {
      event.preventDefault();
      event.stopPropagation();
      zoomOut();
      return;
    }
    if (event.key === '0') {
      event.preventDefault();
      event.stopPropagation();
      resetZoom();
    }
  };

  const rangeMatchesWord = Boolean(
    range &&
      selected &&
      Math.abs(range.startMs - selected.startMs) <= 1 &&
      Math.abs(range.endMs - selected.endMs) <= 1,
  );

  return (
    <div className="waveform">
      <div
        ref={stageRef}
        className={`waveform-stage${dragging ? ' is-dragging' : ''}${hoverEdge ? ' is-over-handle' : ''}`}
        role="slider"
        tabIndex={0}
        aria-label="Волна аудио. Нажмите для перемотки, протяните для выделения фрагмента."
        aria-valuemin={0}
        aria-valuemax={Math.round(timelineDuration)}
        aria-valuenow={Math.round(clamp(currentMs, 0, timelineDuration))}
        aria-valuetext={formatPrecise(currentMs)}
        data-hotkeys-ignore="true"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onPointerLeave={() => {
          if (!dragging) {
            setHoverX(null);
            setHoverMs(null);
            setHoverEdge(null);
          }
        }}
        onKeyDown={handleKeyDown}
      >
        <canvas ref={canvasRef} style={{ width: '100%', height: '100%' }} />
        {hoverX != null && hoverMs != null && !dragging ? (
          <div className="waveform-hover" style={{ left: hoverX }}>
            <span>{formatPrecise(hoverMs)}</span>
          </div>
        ) : null}
        {loading ? (
          <div className="waveform-state">
            <span className="waveform-spinner" />
            Строю волну…
          </div>
        ) : null}
        {!loading && error ? (
          <div className="waveform-state is-error">
            <span>Волна недоступна</span>
            <small>{error}</small>
          </div>
        ) : null}
        {!loading && !error && !peaks ? (
          <div className="waveform-state">
            <span>Нет локального аудио для волны</span>
          </div>
        ) : null}
      </div>

      {zoom > 1 ? (
        <div
          className="waveform-pan"
          ref={panRef}
          role="scrollbar"
          aria-label="Позиция волны"
          aria-orientation="horizontal"
          aria-valuemin={0}
          aria-valuemax={Math.round(maxScroll)}
          aria-valuenow={Math.round(scrollLeft)}
          tabIndex={0}
          onPointerDown={handlePanDown}
          onPointerMove={handlePanMove}
          onPointerUp={handlePanUp}
          onPointerCancel={handlePanUp}
          onKeyDown={handlePanKeyDown}
        >
          <div
            className="waveform-pan-thumb"
            style={{
              left: `${contentWidth > 0 ? (scrollLeft / contentWidth) * 100 : 0}%`,
              width: `${
                contentWidth > 0
                  ? Math.max(1.5, (width / contentWidth) * 100)
                  : 100
              }%`,
            }}
          />
        </div>
      ) : null}

      <div className="waveform-footer">
        {range ? (
          <div className="range-readout">
            <span className="range-meta">
              <span className="range-dot" />
              <span className="range-label">ДИАПАЗОН</span>
              <span className="range-times">
                {formatPrecise(range.startMs)} – {formatPrecise(range.endMs)}
              </span>
              <span className="range-duration">{formatSpan(range.endMs - range.startMs)}</span>
              {rangeMatchesWord ? (
                <span className="range-sync-hint">потяните маркеры</span>
              ) : null}
            </span>
            <span className="range-actions">
              {selected ? (
                <button
                  type="button"
                  className="range-button range-apply"
                  onClick={onApplyRange}
                  disabled={rangeMatchesWord}
                  title={
                    rangeMatchesWord
                      ? 'Измените диапазон, чтобы применить новое время'
                      : 'Записать начало и конец диапазона в выбранное слово и пересчитать аят'
                  }
                >
                  <CheckIcon size={11} /> ПРИМЕНИТЬ
                  <span className="apply-to-word"> К СЛОВУ</span>
                </button>
              ) : null}
              <button type="button" className="range-button range-play" onClick={onPlayRange}>
                <PlayIcon size={11} /> ПРОИГРАТЬ
              </button>
              <button
                type="button"
                className={`range-button range-loop${loop ? ' is-on' : ''}`}
                onClick={onToggleLoop}
                aria-pressed={loop}
              >
                ЦИКЛ
              </button>
              <button type="button" className="range-button" onClick={focusRange}>
                ПРИБЛИЗИТЬ
              </button>
              <button
                type="button"
                className="range-clear"
                onClick={onClearRange}
                aria-label="Очистить диапазон"
                title="Очистить диапазон"
              >
                <CloseIcon size={12} />
              </button>
            </span>
          </div>
        ) : (
          <span className="range-hint">Потяните по волне, чтобы выделить диапазон</span>
        )}
        <div className="zoom-controls">
          <span className="micro-label">МАСШТАБ</span>
          <button
            type="button"
            className="zoom-button"
            onClick={zoomOut}
            disabled={zoom === 1}
            aria-label="Уменьшить масштаб"
            title="Уменьшить масштаб"
          >
            <MinusIcon size={12} />
          </button>
          <span className="zoom-label">{zoom}x</span>
          <button
            type="button"
            className="zoom-button"
            onClick={zoomIn}
            disabled={zoom === MAX_ZOOM}
            aria-label="Увеличить масштаб"
            title="Увеличить масштаб"
          >
            <PlusIcon size={12} />
          </button>
          <button
            type="button"
            className="zoom-fit"
            onClick={resetZoom}
            disabled={zoom === 1}
            title="Показать всю запись"
          >
            ВЕСЬ
          </button>
        </div>
      </div>
    </div>
  );
}
