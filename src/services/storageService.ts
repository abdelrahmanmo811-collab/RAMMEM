import type { GameSettings, SessionRecord } from '../types/game';

const SESSIONS_KEY = 'rammem_sessions_v1';
const SETTINGS_KEY = 'rammem_settings_v1';

const DEFAULT_SETTINGS: GameSettings = {
  language: 'ar',
  voiceEnabled: true,
  sfxEnabled: true,
  musicEnabled: true,
  wristRotationEnabled: true,
  preferredControlMode: 'camera',
};

export function loadSettings(): GameSettings {
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<GameSettings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: GameSettings): void {
  try {
    window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors safely
  }
}

export function loadSessions(): SessionRecord[] {
  try {
    const raw = window.localStorage.getItem(SESSIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed as SessionRecord[];
  } catch {
    return [];
  }
}

export function saveSessionRecord(session: SessionRecord): SessionRecord[] {
  const existing = loadSessions();
  const idx = existing.findIndex((s) => s.id === session.id);
  const updated =
    idx >= 0
      ? existing.map((s, i) => (i === idx ? session : s))
      : [session, ...existing].slice(0, 25);

  try {
    window.localStorage.setItem(SESSIONS_KEY, JSON.stringify(updated));
  } catch {
    // Ignore storage quota errors safely
  }
  return updated;
}

export function clearAllSessions(): void {
  try {
    window.localStorage.removeItem(SESSIONS_KEY);
  } catch {
    // Ignore storage errors
  }
}
