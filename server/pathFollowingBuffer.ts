import { randomUUID } from 'node:crypto';
import { parseMissionStatus, parsePfDebug } from '../shared/pathFollowing.js';
import type { PfRun, PfSample, PfSnapshot } from '../shared/pathFollowing.js';
import type { CollectorState } from '../shared/telemetry.js';

type History = {
  missionStatus: number | null; revision: number; method: string | null; debugReceivedAtMs: number | null;
  debugError: string | null;
  run: PfRun | null; samples: PfSample[]; crossCount: number; breakNext: boolean;
};
export type PfQuery = { generation?: string | null; after?: number; runId?: string | null; version?: number; metadataOnly?: boolean };

// Latest mission per vehicle, collected on the host even when no panel is open.
// Long missions retain their whole time span at progressively coarser resolution.
export class PathFollowingBuffer {
  private vehicles = new Map<string, History>();
  private generation = randomUUID();
  private sequence = 0;
  private count = 0;
  private services = new Set<string>();
  serviceError: string | null = 'Discovering PF services…';
  connection: CollectorState = 'connecting';
  constructor(private readonly maxPerMission = 36_000, private readonly maxSamples = 250_000) {}
  get generationId() { return this.generation; }
  clear() { this.vehicles.clear(); this.count = 0; this.sequence = 0; this.generation = randomUUID(); this.services.clear(); }
  private vehicle(id: string) {
    let value = this.vehicles.get(id);
    if (!value) {
      if (this.vehicles.size >= 256) { const oldest = this.vehicles.keys().next().value; if (oldest) { this.count -= this.vehicles.get(oldest)!.samples.length; this.vehicles.delete(oldest); } }
      value = { missionStatus: null, revision: 0, method: null, debugReceivedAtMs: null, debugError: null, run: null, samples: [], crossCount: 0, breakNext: true };
      this.vehicles.set(id, value);
    }
    return value;
  }
  setServices(services: string[] | null) { this.services = new Set(services ?? []); this.serviceError = services ? null : 'PF service discovery unavailable.'; }
  hasService(id: string, suffix: string) { return this.services.has(`/${id}/path_following/${suffix}`); }
  missionUnavailable(id: string, nowMs = Date.now()) {
    const vehicle = this.vehicles.get(id);
    if (!vehicle) return;
    if (vehicle.missionStatus !== null) vehicle.revision++;
    vehicle.missionStatus = null; vehicle.debugReceivedAtMs = null; vehicle.breakNext = true;
    if (vehicle.run && vehicle.run.endedAtMs === null) { vehicle.run.endedAtMs = nowMs; vehicle.run.interrupted = true; }
  }
  disconnect(nowMs = Date.now()) { this.connection = 'disconnected'; this.setServices(null); for (const id of this.vehicles.keys()) this.missionUnavailable(id, nowMs); }
  addMissionStatus(id: string, input: unknown, nowMs = Date.now()) {
    const status = parseMissionStatus(input);
    if (status === null) return;
    const vehicle = this.vehicle(id);
    const previous = vehicle.missionStatus;
    if (previous === status) return;
    vehicle.revision++;
    if (status === 6) {
      this.count -= vehicle.samples.length;
      vehicle.samples = []; vehicle.crossCount = 0; vehicle.debugReceivedAtMs = null; vehicle.breakNext = true;
      vehicle.run = { id: randomUUID(), startedAtMs: nowMs, startObserved: previous !== null, endedAtMs: null, interrupted: false, version: 0, downsampled: false, sampleCount: 0, crossTrackRms: null };
    } else if (vehicle.run && vehicle.run.endedAtMs === null) vehicle.run.endedAtMs = nowMs;
    vehicle.missionStatus = status;
  }
  setMethod(id: string, method: string) {
    const vehicle = this.vehicle(id);
    if (vehicle.method !== method) { vehicle.method = method; vehicle.revision++; vehicle.breakNext = true; }
  }
  breakTrace(id: string) { const value = this.vehicles.get(id); if (value) { value.breakNext = true; value.debugReceivedAtMs = null; } }
  setDebugError(id: string, message: string) { this.vehicle(id).debugError = message.slice(0, 1000); }
  addDebug(id: string, input: unknown, nowMs = Date.now()) {
    const debug = parsePfDebug(input);
    const vehicle = this.vehicles.get(id);
    if (!debug || !vehicle?.run || vehicle.missionStatus !== 6) return;
    this.setMethod(id, debug.algorithm);
    const previous = vehicle.samples.at(-1);
    const startsSegment = vehicle.breakNext || !previous || nowMs < previous.receivedAtMs || nowMs - previous.receivedAtMs > 1500
      || (debug.yaw !== null && previous.yaw !== null && Math.abs(debug.yaw - previous.yaw) > Math.PI)
      || (debug.psi !== null && previous.psi !== null && Math.abs(debug.psi - previous.psi) > Math.PI);
    vehicle.samples.push({ ...debug, sequence: ++this.sequence, receivedAtMs: Math.max(nowMs, vehicle.run.startedAtMs, previous?.receivedAtMs ?? 0), startsSegment });
    vehicle.breakNext = false; vehicle.debugReceivedAtMs = nowMs; vehicle.debugError = null; this.count++;
    const run = vehicle.run;
    run.sampleCount++;
    if (debug.cross_track_error !== null) {
      const count = ++vehicle.crossCount;
      // Running RMS avoids squaring large but finite external values.
      run.crossTrackRms = Math.hypot((run.crossTrackRms ?? 0) * Math.sqrt((count - 1) / count), debug.cross_track_error / Math.sqrt(count));
    }
    if (vehicle.samples.length > this.maxPerMission) this.compact(vehicle);
    while (this.count > this.maxSamples) {
      const largest = [...this.vehicles.values()].sort((a, b) => b.samples.length - a.samples.length)[0];
      if (!largest || largest.samples.length < 3) break;
      this.compact(largest);
    }
  }
  private compact(vehicle: History) {
    const samples = vehicle.samples;
    // Keep boundary points and trace breaks; use a gap if a discarded point
    // started a new segment so downsampling never bridges an outage/reset.
    const kept: PfSample[] = [];
    for (let index = 0; index < samples.length; index += 2) kept.push({ ...samples[index], startsSegment: samples[index].startsSegment || (index > 0 && samples[index - 1].startsSegment) });
    if (kept.at(-1)?.sequence !== samples.at(-1)?.sequence) kept.push(samples.at(-1)!);
    this.count -= samples.length - kept.length; vehicle.samples = kept;
    if (vehicle.run) { vehicle.run.version++; vehicle.run.downsampled = true; }
  }
  snapshot(id: string, query: PfQuery = {}, nowMs = Date.now()): PfSnapshot {
    const vehicle = this.vehicles.get(id);
    const run = vehicle?.run ?? null;
    const reset = query.generation !== this.generation || query.runId !== run?.id || query.version !== run?.version || (query.after ?? 0) > this.sequence;
    return { generation: this.generation, cursor: this.sequence, reset, nowMs, connection: this.connection, missionStatus: vehicle?.missionStatus ?? null,
      revision: vehicle?.revision ?? 0, method: vehicle?.method ?? null, debugReceivedAtMs: vehicle?.debugReceivedAtMs ?? null, debugError: vehicle?.debugError ?? null,
      services: [...this.services].filter((service) => service.startsWith(`/${id}/path_following/`)).map((service) => service.slice(service.lastIndexOf('/') + 1)), serviceError: this.serviceError,
      run: run ? { ...run } : null, samples: query.metadataOnly ? [] : vehicle?.samples.filter((sample) => reset || sample.sequence > (query.after ?? 0)) ?? [] };
  }
}
