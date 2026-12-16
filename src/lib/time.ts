export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function clampInt(value: number, min: number, max: number): number {
  if (min > max) return Math.round(value);
  return Math.round(clamp(value, min, max));
}

function split(ms: number): { h: number; m: number; s: number; cs: number } {
  const safe = Math.max(0, Math.round(ms));
  const totalCs = Math.floor(safe / 10);
  return {
    h: Math.floor(totalCs / 360_000),
    m: Math.floor(totalCs / 6_000) % 60,
    s: Math.floor(totalCs / 100) % 60,
    cs: totalCs % 100,
  };
}

/** 0:12.5 — used for the playhead and verse ranges. */
export function formatClock(ms: number, decimals: 0 | 1 = 1): string {
  const { h, m, s, cs } = split(ms);
  const seconds = decimals === 1 ? `${String(s).padStart(2, '0')}.${Math.floor(cs / 10)}` : String(s).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${seconds}` : `${m}:${seconds}`;
}

/** 7:41 — the total duration. */
export function formatDuration(ms: number): string {
  return formatClock(ms, 0);
}

/** 0:12.08 — precise word boundaries. */
export function formatPrecise(ms: number): string {
  const totalCs = Math.max(0, Math.round(ms / 10));
  const cs = totalCs % 100;
  const totalSeconds = Math.floor(totalCs / 100);
  const s = totalSeconds % 60;
  const m = Math.floor(totalSeconds / 60) % 60;
  const h = Math.floor(totalSeconds / 3600);
  const seconds = `${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${seconds}` : `${m}:${seconds}`;
}

export function formatRange(startMs: number, endMs: number): string {
  return `${formatPrecise(startMs)} – ${formatPrecise(endMs)}`;
}

/** 1.88 s for a short fragment, 1:23.4 for a longer one. */
export function formatSpan(ms: number): string {
  const safe = Math.max(0, ms);
  if (safe < 60_000) return `${(safe / 1000).toFixed(2)} с`;
  return formatClock(safe, 1);
}

export function formatCount(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} КБ`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;
}

const TIME_PART = /^\d+(?:\.\d+)?$/;

/**
 * Parse a human-entered time. Accepted forms:
 *   18.88, 0:18.88, 1:02:03.45, 18880ms, 18.88s
 * The result is rounded to whole milliseconds.
 */
export function parseTimeInput(input: string): number | null {
  const text = input.trim().replace(/,/g, '.');
  if (!text) return null;

  const milliseconds = /^(\d+(?:\.\d+)?)\s*ms$/i.exec(text);
  if (milliseconds) return Math.round(Number(milliseconds[1]));

  const secondsWithUnit = /^(\d+(?:\.\d+)?)\s*s$/i.exec(text);
  if (secondsWithUnit) return Math.round(Number(secondsWithUnit[1]) * 1000);

  const parts = text.split(':');
  if (parts.length > 3 || !parts.every((part) => TIME_PART.test(part))) return null;

  let hours = 0;
  let minutes = 0;
  let seconds = 0;
  if (parts.length === 1) {
    seconds = Number(parts[0]);
  } else if (parts.length === 2) {
    minutes = Number(parts[0]);
    seconds = Number(parts[1]);
    if (!Number.isInteger(minutes) || seconds >= 60) return null;
  } else {
    hours = Number(parts[0]);
    minutes = Number(parts[1]);
    seconds = Number(parts[2]);
    if (!Number.isInteger(hours) || !Number.isInteger(minutes) || minutes >= 60 || seconds >= 60) {
      return null;
    }
  }

  const total = ((hours * 60 + minutes) * 60 + seconds) * 1000;
  if (!Number.isFinite(total) || total < 0) return null;
  return Math.round(total);
}
