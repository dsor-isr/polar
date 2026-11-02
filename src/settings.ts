export type Settings = { rosbridgeUrl: string; trailPointLimit: number };
const STORAGE_KEY = 'apollo-settings-v1';

export function validRosbridgeUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (url.protocol === 'ws:' || url.protocol === 'wss:') && !!url.hostname && !url.hash && !url.username && !url.password;
  } catch { return false; }
}

export function validTrailLimit(value: number): boolean {
  return Number.isInteger(value) && value >= 100 && value <= 100000;
}

export function loadSettings(): Settings {
  const configuredLimit = Number(import.meta.env.VITE_TRAIL_MAX_POINTS ?? 3600);
  const defaults: Settings = {
    rosbridgeUrl: import.meta.env.VITE_ROSBRIDGE_URL || `${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.hostname || 'localhost'}:9090`,
    trailPointLimit: validTrailLimit(configuredLimit) ? configuredLimit : 3600,
  };
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
    if (typeof saved === 'object' && saved !== null) {
      if ('rosbridgeUrl' in saved && typeof saved.rosbridgeUrl === 'string' && validRosbridgeUrl(saved.rosbridgeUrl)) defaults.rosbridgeUrl = saved.rosbridgeUrl;
      if ('trailPointLimit' in saved && typeof saved.trailPointLimit === 'number' && validTrailLimit(saved.trailPointLimit)) defaults.trailPointLimit = saved.trailPointLimit;
    }
  } catch { /* Missing or unavailable saved settings use the configured defaults. */ }
  return defaults;
}

export function saveSettings(settings: Settings): boolean {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(settings)); return true; }
  catch { return false; }
}
