import { randomUUID } from 'node:crypto';
import { loopChannels, parseLoopStatus } from '../shared/telemetry.js';
import type { CollectorState, LoopChannel, LoopStatus, PlotSample, TelemetryConfig, TelemetrySnapshot } from '../shared/telemetry.js';

type Series = { samples: PlotSample[]; head: number; breakNext: boolean; available: boolean };
type VehicleHistory = { status: { receivedAtMs: number; value: LoopStatus } | null; series: Map<LoopChannel, Series> };

export class TelemetryBuffer {
  private vehicles = new Map<string, VehicleHistory>();
  private sequence = 0;
  private generation = randomUUID();
  private count = 0;
  private limited = false;
  connection: CollectorState = 'connecting';
  constructor(public config: TelemetryConfig, private readonly maxSamples = 250_000) {}
  get generationId() { return this.generation; }

  clear() { this.vehicles.clear(); this.count = 0; this.sequence = 0; this.limited = false; this.generation = randomUUID(); }
  private vehicle(id: string) {
    let vehicle = this.vehicles.get(id);
    if (!vehicle) {
      vehicle = { status: null, series: new Map(loopChannels.map(({ id: channel }) => [channel, { samples: [], head: 0, breakNext: true, available: false }])) };
      this.vehicles.set(id, vehicle);
    }
    return vehicle;
  }
  setAvailable(id: string, channel: LoopChannel, available: boolean) {
    const series = this.vehicle(id).series.get(channel)!;
    if (series.available !== available) series.breakNext = true;
    series.available = available;
  }
  disconnect() {
    this.connection = 'disconnected';
    for (const vehicle of this.vehicles.values()) {
      vehicle.status = null;
      for (const series of vehicle.series.values()) { series.breakNext = true; series.available = false; }
    }
  }
  addStatus(id: string, input: unknown, nowMs = Date.now()) {
    const value = parseLoopStatus(input);
    if (!value) return;
    const vehicle = this.vehicle(id);
    // Break only when the plotted feedback changes, not for unrelated activity/reason updates.
    if (vehicle.status) {
      if (vehicle.status.value.velocity_mode !== value.velocity_mode) {
        for (const channel of ['surge', 'sway', 'heave'] as const) vehicle.series.get(channel)!.breakNext = true;
      }
      if (vehicle.status.value.attitude_reference_mode !== value.attitude_reference_mode) vehicle.series.get('yaw')!.breakNext = true;
    }
    vehicle.status = { receivedAtMs: nowMs, value };
  }
  breakTraces(id: string) {
    for (const series of this.vehicle(id).series.values()) series.breakNext = true;
  }
  addValues(id: string, channel: LoopChannel, parsed: Omit<PlotSample, 'sequence' | 'receivedAtMs' | 'startsSegment'>, nowMs = Date.now()) {
    const series = this.vehicle(id).series.get(channel)!;
    const previous = series.samples.at(-1);
    const startsSegment = series.breakNext || !previous || nowMs < previous.receivedAtMs || nowMs - previous.receivedAtMs > 1500
      || (parsed.stampMs !== null && previous.stampMs !== null && (parsed.stampMs < previous.stampMs || parsed.stampMs - previous.stampMs > 1500));
    series.samples.push({ ...parsed, sequence: ++this.sequence, receivedAtMs: nowMs, startsSegment });
    series.breakNext = false; this.count++;
    this.prune(nowMs);
  }
  prune(nowMs = Date.now()) {
    const cutoff = nowMs - this.config.retentionSeconds * 1000;
    for (const [id, vehicle] of this.vehicles) {
      if (vehicle.status && vehicle.status.receivedAtMs < cutoff) vehicle.status = null;
      for (const series of vehicle.series.values()) {
        while (series.head < series.samples.length && series.samples[series.head].receivedAtMs < cutoff) { series.head++; this.count--; }
        if (series.head > 1024 || series.head === series.samples.length) { series.samples = series.samples.slice(series.head); series.head = 0; }
      }
      if (!vehicle.status && [...vehicle.series.values()].every((series) => !series.available && series.samples.length === series.head)) this.vehicles.delete(id);
    }
    // A global bound also protects memory if many vehicles or unexpectedly fast publishers appear.
    while (this.count > this.maxSamples) {
      let oldest: Series | undefined;
      for (const vehicle of this.vehicles.values()) for (const series of vehicle.series.values()) {
        const first = series.samples[series.head];
        if (first && (!oldest || first.sequence < oldest.samples[oldest.head].sequence)) oldest = series;
      }
      if (!oldest) break;
      oldest.head++; this.count--; this.limited = true;
    }
  }
  snapshot(id: string, seconds: number, after: number, generation: string | null, nowMs = Date.now()): TelemetrySnapshot {
    this.prune(nowMs);
    const vehicle = this.vehicles.get(id);
    const reset = generation !== this.generation || after > this.sequence;
    const cutoff = nowMs - Math.min(seconds, this.config.retentionSeconds) * 1000;
    return { generation: this.generation, cursor: this.sequence, reset, nowMs, config: { ...this.config }, connection: this.connection, limited: this.limited,
      status: vehicle?.status ?? null, channels: loopChannels.map(({ id: channel }) => {
        const series = vehicle?.series.get(channel);
        return { channel, available: series?.available ?? false,
          samples: series ? series.samples.slice(series.head).filter((sample) => sample.receivedAtMs >= cutoff && (reset || sample.sequence > after)) : [] };
      }) };
  }
}
