import type {
  PeaksResponse,
  SaveResponse,
  TimelineResponse,
  TimelineSummary,
} from '../types';

class ApiError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

async function requestJson<T>(input: string, init?: RequestInit): Promise<T> {
  const response = await fetch(input, {
    ...init,
    headers: {
      Accept: 'application/json',
      ...(init?.headers ?? {}),
    },
  });
  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    // The server may be down and return an HTML error page.
  }
  if (!response.ok) {
    const message =
      payload && typeof payload === 'object' && 'error' in payload
        ? String((payload as { error: unknown }).error)
        : `Request failed with HTTP ${response.status}`;
    const code =
      payload && typeof payload === 'object' && 'code' in payload
        ? String((payload as { code: unknown }).code)
        : undefined;
    throw new ApiError(message, response.status, code);
  }
  return payload as T;
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

export async function fetchTimelines(): Promise<TimelineSummary[]> {
  const data = await requestJson<{ files: TimelineSummary[] }>('/api/timelines');
  return data.files;
}

export async function fetchTimeline(file: string): Promise<TimelineResponse> {
  return requestJson<TimelineResponse>(`/api/timelines/${encodeURIComponent(file)}`);
}

export async function saveTimeline(
  file: string,
  timeline: unknown,
  baseHash: string,
): Promise<SaveResponse> {
  return requestJson<SaveResponse>(`/api/timelines/${encodeURIComponent(file)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ baseHash, timeline }),
  });
}

export function audioUrl(file: string): string {
  return `/api/audio/${encodeURIComponent(file)}`;
}

export async function fetchPeaks(file: string): Promise<PeaksResponse> {
  return requestJson<PeaksResponse>(`/api/peaks/${encodeURIComponent(file)}`);
}
