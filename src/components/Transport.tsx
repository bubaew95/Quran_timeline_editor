import { PauseIcon, PlayIcon, ChevronDownIcon } from './Icons';
import { formatDuration, formatPrecise } from '../lib/time';

interface TransportProps {
  playing: boolean;
  currentMs: number;
  durationMs: number;
  speed: number;
  audioReady: boolean;
  audioError: string | null;
  onToggle: () => void;
  onSpeedChange: (speed: number) => void;
}

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];

export function Transport({
  playing,
  currentMs,
  durationMs,
  speed,
  audioReady,
  audioError,
  onToggle,
  onSpeedChange,
}: TransportProps) {
  return (
    <div className="transport">
      <button
        type="button"
        className={`play-button${playing ? ' is-playing' : ''}`}
        onClick={onToggle}
        disabled={Boolean(audioError)}
        aria-label={playing ? 'Пауза' : 'Воспроизвести чтение'}
        title={audioError ?? (playing ? 'Пауза (Space)' : 'Воспроизвести (Space)')}
      >
        {!audioReady && !audioError ? <span className="play-loading" /> : null}
        {playing ? <PauseIcon size={24} /> : <PlayIcon size={24} />}
      </button>
      <div className="transport-time" aria-live="off">
        <span className="transport-current">{formatPrecise(currentMs)}</span>
        <span className="transport-divider">/</span>
        <span className="transport-total">{formatDuration(durationMs)}</span>
      </div>
      {audioError ? (
        <div className="transport-audio-error" title={audioError}>
          АУДИО НЕДОСТУПНО
        </div>
      ) : null}
      <div className="speed-control">
        <span className="micro-label">СКОРОСТЬ</span>
        <label className="select-shell speed-select">
          <select
            aria-label="Скорость воспроизведения"
            value={speed}
            onChange={(event) => onSpeedChange(Number(event.target.value))}
          >
            {SPEEDS.map((value) => (
              <option key={value} value={value}>
                {value}x
              </option>
            ))}
          </select>
          <ChevronDownIcon />
        </label>
      </div>
    </div>
  );
}
