import { io, Socket } from 'socket.io-client';
import {
  HighlightDTO,
  MeetingDTO,
  MeetingDetailDTO,
  MeetingMemoryAnswer,
  MeetingNoteDTO,
  ShareLinkDTO,
  SharedMeetingPayload,
  SpeakerDTO,
  SystemCapabilities,
  UserDTO,
} from '@meetmind/shared';

export const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';
export const WS_BASE = process.env.NEXT_PUBLIC_WS_URL || API_BASE;

const TOKEN_KEY = 'meetmind_token';
const USER_KEY = 'meetmind_user';

export function getStoredToken(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem(TOKEN_KEY);
}

export function getStoredUser(): UserDTO | null {
  if (typeof window === 'undefined') return null;
  const raw = localStorage.getItem(USER_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as UserDTO;
  } catch {
    return null;
  }
}

export function setAuthSession(token: string, user: UserDTO): void {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearAuthSession(): void {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(init.headers);
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (!(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(`${API_BASE}${path}`, { ...init, headers });
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error((errBody as { error?: string }).error || `Request failed (${res.status})`);
  }
  return res.json() as Promise<T>;
}

export function createMeetingSocket(token: string): Socket {
  return io(WS_BASE, {
    auth: { token },
    transports: ['websocket', 'polling'],
  });
}

export const api = {
  getCapabilities: () => apiFetch<SystemCapabilities>('/api/system/capabilities'),

  register: (payload: { name: string; email: string; password: string }) =>
    apiFetch<{ token: string; user: UserDTO }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  login: (payload: { email: string; password: string }) =>
    apiFetch<{ token: string; user: UserDTO }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  demoLogin: () =>
    apiFetch<{ token: string; user: UserDTO }>('/api/auth/demo', {
      method: 'POST',
    }),

  me: () => apiFetch<{ user: UserDTO }>('/api/auth/me'),

  listMeetings: () => apiFetch<{ meetings: MeetingDTO[] }>('/api/meetings'),

  createMeeting: (payload: { title?: string; language?: string }) =>
    apiFetch<{ meeting: MeetingDTO }>('/api/meetings', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getMeeting: (id: string) => apiFetch<MeetingDetailDTO>(`/api/meetings/${id}`),

  updateMeeting: (id: string, payload: { title?: string; language?: string }) =>
    apiFetch<{ meeting: MeetingDTO }>(`/api/meetings/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteMeeting: (id: string) =>
    apiFetch<{ deleted: boolean }>(`/api/meetings/${id}`, {
      method: 'DELETE',
    }),

  uploadAudio: (id: string, blob: Blob) => {
    const form = new FormData();
    form.append('audio', blob, `meeting-${id}.webm`);
    return apiFetch<{ meeting: MeetingDTO }>(`/api/meetings/${id}/audio`, {
      method: 'POST',
      body: form,
    });
  },

  stopMeeting: (id: string, durationSeconds: number) =>
    apiFetch<{ meeting: MeetingDTO; notes: MeetingNoteDTO }>(`/api/meetings/${id}/stop`, {
      method: 'POST',
      body: JSON.stringify({ durationSeconds }),
    }),

  addHighlight: (id: string, payload: { timestamp: number; note?: string; segmentId?: string }) =>
    apiFetch<{ highlight: HighlightDTO }>(`/api/meetings/${id}/highlights`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  renameSpeaker: (id: string, speakerKey: string, displayName: string) =>
    apiFetch<{ speaker: SpeakerDTO }>(`/api/meetings/${id}/speakers/${encodeURIComponent(speakerKey)}`, {
      method: 'PATCH',
      body: JSON.stringify({ displayName }),
    }),

  createShare: (id: string, payload: { includeAudio: boolean; expiresInHours: number | null }) =>
    apiFetch<{ share: ShareLinkDTO; token: string; sharePath: string }>(`/api/meetings/${id}/share`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  revokeShare: (id: string) =>
    apiFetch<{ revoked: boolean }>(`/api/meetings/${id}/share`, {
      method: 'DELETE',
    }),

  exportWebhook: (
    id: string,
    payload: { webhookUrl: string; target: 'jira' | 'azure-devops' | 'generic'; itemIds?: string[] }
  ) =>
    apiFetch<{ result: { exportedCount: number; target: string; webhookStatus: number }; notes: MeetingNoteDTO }>(
      `/api/meetings/${id}/export-webhook`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  askMeetings: (question: string) =>
    apiFetch<MeetingMemoryAnswer>('/api/meetings/ask', {
      method: 'POST',
      body: JSON.stringify({ question }),
    }),

  getSharedMeeting: (token: string) => apiFetch<SharedMeetingPayload>(`/api/share/${token}`),

  getAuthorizedAudioUrl: (meetingId: string) => {
    const token = getStoredToken();
    return `${API_BASE}/api/meetings/${meetingId}/audio${token ? `?token=${encodeURIComponent(token)}` : ''}`;
  },
};
