/**
 * Isolated Developer Feature Flags for Phase 4 Full-Hand Gesture Intelligence.
 * Preserves legacy thumb-index pinch behavior by default (FULL_HAND_GESTURES_ENABLED = false).
 * Stored separately from user settings (rammem_settings_v1) and saved sessions.
 */

export const FULL_HAND_GESTURES_ENABLED_DEFAULT = false;
const DEV_FLAGS_STORAGE_KEY = 'rammem_dev_flags_v1';

interface DevFlagsState {
  fullHandGesturesEnabled: boolean;
}

const listeners = new Set<(enabled: boolean) => void>();
let inMemoryOverride: boolean | null = null;

function readDevFlags(): DevFlagsState {
  try {
    if (typeof window === 'undefined') {
      return {
        fullHandGesturesEnabled:
          inMemoryOverride ?? FULL_HAND_GESTURES_ENABLED_DEFAULT,
      };
    }
    const params = new URLSearchParams(window.location.search);
    const urlOverride = params.get('fullHand');
    if (urlOverride === '1' || urlOverride === 'true') {
      return { fullHandGesturesEnabled: true };
    }
    if (urlOverride === '0' || urlOverride === 'false') {
      return { fullHandGesturesEnabled: false };
    }
    const raw = window.localStorage.getItem(DEV_FLAGS_STORAGE_KEY);
    if (!raw) {
      return {
        fullHandGesturesEnabled:
          inMemoryOverride ?? FULL_HAND_GESTURES_ENABLED_DEFAULT,
      };
    }
    const parsed = JSON.parse(raw) as Partial<DevFlagsState>;
    return {
      fullHandGesturesEnabled:
        typeof parsed.fullHandGesturesEnabled === 'boolean'
          ? parsed.fullHandGesturesEnabled
          : FULL_HAND_GESTURES_ENABLED_DEFAULT,
    };
  } catch {
    return {
      fullHandGesturesEnabled:
        inMemoryOverride ?? FULL_HAND_GESTURES_ENABLED_DEFAULT,
    };
  }
}

export function isFullHandGesturesEnabled(): boolean {
  return readDevFlags().fullHandGesturesEnabled;
}

export function setFullHandGesturesEnabled(enabled: boolean): boolean {
  const next = Boolean(enabled);
  inMemoryOverride = next;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(
        DEV_FLAGS_STORAGE_KEY,
        JSON.stringify({ fullHandGesturesEnabled: next })
      );
    }
  } catch {
    // Ignore storage quota errors safely
  }
  listeners.forEach((cb) => {
    try {
      cb(next);
    } catch {
      // Ignore subscriber errors safely
    }
  });
  return next;
}

export function resetFullHandFeatureFlags(): void {
  inMemoryOverride = null;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(DEV_FLAGS_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
  listeners.forEach((cb) => {
    try {
      cb(FULL_HAND_GESTURES_ENABLED_DEFAULT);
    } catch {
      // Ignore subscriber errors
    }
  });
}

export function onFullHandFlagChange(cb: (enabled: boolean) => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}
