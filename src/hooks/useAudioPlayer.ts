import { useCallback, useEffect, useRef, useState } from 'react';

interface UseAudioPlayerOptions {
  src: string | null;
  offsetMs: number;
  playbackRate: number;
}

export interface AudioPlayer {
  currentMs: number;
  durationMs: number | null;
  playing: boolean;
  ready: boolean;
  error: string | null;
  play: () => void;
  pause: () => void;
  toggle: () => void;
  seek: (timelineMs: number) => void;
  playRange: (startMs: number, endMs: number, loop?: boolean) => void;
  clearRangePlayback: () => void;
}

export function useAudioPlayer({ src, offsetMs, playbackRate }: UseAudioPlayerOptions): AudioPlayer {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const offsetRef = useRef(offsetMs);
  const stopAtRef = useRef<number | null>(null);
  const rangeStartRef = useRef<number | null>(null);
  const rangeEndRef = useRef<number | null>(null);
  const loopRef = useRef(false);
  const lastLoopAtRef = useRef(0);
  const pendingSeekRef = useRef<number | null>(null);
  const [currentMs, setCurrentMs] = useState(0);
  const [durationMs, setDurationMs] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  offsetRef.current = offsetMs;

  const clearRangeRefs = useCallback(() => {
    stopAtRef.current = null;
    rangeStartRef.current = null;
    rangeEndRef.current = null;
    loopRef.current = false;
    lastLoopAtRef.current = 0;
  }, []);

  const readCurrent = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    const time = Math.max(0, (audio.currentTime || 0) * 1000 - offsetRef.current);
    setCurrentMs(time);
    const stopAt = stopAtRef.current;
    if (stopAt == null || time < stopAt) return;

    const start = rangeStartRef.current;
    const canLoop =
      loopRef.current &&
      start != null &&
      performance.now() - lastLoopAtRef.current > 80;
    if (canLoop) {
      lastLoopAtRef.current = performance.now();
      try {
        audio.currentTime = Math.max(0, (start + offsetRef.current) / 1000);
      } catch {
        // Ignore seek errors while the media is still loading.
      }
      setCurrentMs(start);
      return;
    }

    stopAtRef.current = null;
    rangeStartRef.current = null;
    rangeEndRef.current = null;
    loopRef.current = false;
    audio.pause();
    if (Number.isFinite(stopAt)) {
      try {
        audio.currentTime = Math.max(0, (stopAt + offsetRef.current) / 1000);
      } catch {
        // Ignore seek errors while the media is still loading.
      }
      setCurrentMs(stopAt);
    }
  }, []);

  useEffect(() => {
    if (!src) {
      audioRef.current = null;
      setPlaying(false);
      setReady(false);
      setCurrentMs(0);
      setDurationMs(null);
      clearRangeRefs();
      return;
    }

    const audio = new Audio();
    audio.preload = 'auto';
    audio.src = src;
    audio.playbackRate = playbackRate;
    audioRef.current = audio;
    setPlaying(false);
    setReady(false);
    setError(null);
    setCurrentMs(0);
    setDurationMs(null);
    clearRangeRefs();
    pendingSeekRef.current = null;

    const onLoadedMetadata = () => {
      const duration = Number.isFinite(audio.duration) ? audio.duration * 1000 : null;
      setDurationMs(duration);
      setReady(true);
      const pending = pendingSeekRef.current;
      if (pending != null) {
        pendingSeekRef.current = null;
        try {
          audio.currentTime = Math.max(0, (pending + offsetRef.current) / 1000);
        } catch {
          // Ignore.
        }
      } else if (offsetRef.current > 0) {
        try {
          audio.currentTime = offsetRef.current / 1000;
        } catch {
          // Ignore.
        }
      }
      readCurrent();
    };
    const onTimeUpdate = () => readCurrent();
    const onPlay = () => {
      setPlaying(true);
      setError(null);
    };
    const onPause = () => {
      setPlaying(false);
      readCurrent();
    };
    const onEnded = () => {
      const start = rangeStartRef.current;
      if (loopRef.current && start != null) {
        lastLoopAtRef.current = performance.now();
        try {
          audio.currentTime = Math.max(0, (start + offsetRef.current) / 1000);
        } catch {
          // Ignore.
        }
        const promise = audio.play();
        if (promise) promise.catch(() => setPlaying(false));
        return;
      }
      setPlaying(false);
      readCurrent();
    };
    const onError = () => {
      setPlaying(false);
      const code = audio.error?.code;
      const messages: Record<number, string> = {
        1: 'Загрузка аудио отменена.',
        2: 'Не удалось загрузить аудиофайл.',
        3: 'Не удалось декодировать аудиофайл.',
        4: 'Браузер не поддерживает этот аудиоформат.',
      };
      setError((code && messages[code]) || 'Не удалось воспроизвести аудиофайл.');
    };
    const onCanPlay = () => setReady(true);

    audio.addEventListener('loadedmetadata', onLoadedMetadata);
    audio.addEventListener('timeupdate', onTimeUpdate);
    audio.addEventListener('play', onPlay);
    audio.addEventListener('pause', onPause);
    audio.addEventListener('ended', onEnded);
    audio.addEventListener('error', onError);
    audio.addEventListener('canplay', onCanPlay);
    audio.load();

    return () => {
      audio.removeEventListener('loadedmetadata', onLoadedMetadata);
      audio.removeEventListener('timeupdate', onTimeUpdate);
      audio.removeEventListener('play', onPlay);
      audio.removeEventListener('pause', onPause);
      audio.removeEventListener('ended', onEnded);
      audio.removeEventListener('error', onError);
      audio.removeEventListener('canplay', onCanPlay);
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
      clearRangeRefs();
      if (audioRef.current === audio) audioRef.current = null;
    };
    // playbackRate is applied by a separate effect; re-creating media on rate
    // changes would interrupt playback.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src, readCurrent, clearRangeRefs]);

  useEffect(() => {
    if (audioRef.current) audioRef.current.playbackRate = playbackRate;
  }, [playbackRate, src]);

  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    let last = 0;
    const tick = (time: number) => {
      if (time - last >= 60) {
        last = time;
        readCurrent();
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, readCurrent]);

  const seek = useCallback(
    (timelineMs: number) => {
      clearRangeRefs();
      const audio = audioRef.current;
      const target = Math.max(0, timelineMs);
      setCurrentMs(target);
      if (!audio) return;
      if (audio.readyState < 1) {
        pendingSeekRef.current = target;
        return;
      }
      try {
        audio.currentTime = Math.max(0, (target + offsetRef.current) / 1000);
      } catch {
        pendingSeekRef.current = target;
      }
    },
    [clearRangeRefs],
  );

  const play = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    clearRangeRefs();
    const promise = audio.play();
    if (promise) {
      promise.catch(() => {
        setPlaying(false);
      });
    }
  }, [clearRangeRefs]);

  const pause = useCallback(() => {
    audioRef.current?.pause();
  }, []);

  const toggle = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (!audio.paused) {
      pause();
      return;
    }
    const time = Math.max(0, (audio.currentTime || 0) * 1000 - offsetRef.current);
    const start = rangeStartRef.current;
    const end = rangeEndRef.current;
    const rangeIsActive =
      start != null &&
      end != null &&
      stopAtRef.current != null &&
      time >= start &&
      time < end;
    if (rangeIsActive) {
      const promise = audio.play();
      if (promise) promise.catch(() => setPlaying(false));
      return;
    }
    play();
  }, [pause, play]);

  const playRange = useCallback(
    (startMs: number, endMs: number, loop = false) => {
      if (!(endMs > startMs)) return;
      const audio = audioRef.current;
      if (!audio) return;
      seek(startMs);
      rangeStartRef.current = startMs;
      rangeEndRef.current = endMs;
      loopRef.current = loop;
      stopAtRef.current = endMs;
      lastLoopAtRef.current = 0;
      const promise = audio.play();
      if (promise) {
        promise.catch(() => setPlaying(false));
      }
    },
    [seek],
  );

  const clearRangePlayback = useCallback(() => {
    const hadRange = rangeEndRef.current != null || stopAtRef.current != null;
    clearRangeRefs();
    if (hadRange) audioRef.current?.pause();
  }, [clearRangeRefs]);

  return {
    currentMs,
    durationMs,
    playing,
    ready,
    error,
    play,
    pause,
    toggle,
    seek,
    playRange,
    clearRangePlayback,
  };
}
