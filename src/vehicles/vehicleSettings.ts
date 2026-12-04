import { isRecord } from './navigation';

export type VehicleSettings = { color: string };
export type VehicleSettingsById = Record<string, VehicleSettings>;
const STORAGE_KEY = 'polar-vehicle-settings-v1';

export function validVehicleColor(value: unknown): value is string {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
}

export function loadVehicleSettings(): VehicleSettingsById {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
    if (!isRecord(saved)) return {};
    const entries: [string, VehicleSettings][] = [];
    for (const [id, value] of Object.entries(saved)) {
      if (isRecord(value) && validVehicleColor(value.color)) entries.push([id, { color: value.color }]);
    }
    return Object.fromEntries(entries);
  } catch { return {}; }
}

export function saveVehicleSettings(settings: VehicleSettingsById): boolean {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(settings)); return true; }
  catch { return false; }
}
