import type { PlotSample } from '../../shared/telemetry';

export type PlotField = 'state' | 'reference';
export type PlotFrame = { left: number; right: number; top: number; bottom: number };
export function plotRange(samples: PlotSample[], startMs: number, endMs: number) {
  let min = Infinity, max = -Infinity;
  for (const sample of samples) {
    if (sample.receivedAtMs < startMs || sample.receivedAtMs > endMs) continue;
    const values = [sample.state, sample.reference];
    for (const value of values) if (value !== null) { min = Math.min(min, value); max = Math.max(max, value); }
  }
  if (!Number.isFinite(min)) return { min: -1, max: 1 };
  const padding = Math.max((max - min) * .12, Math.abs(max) * .02, .01);
  return { min: min - padding, max: max + padding };
}

export function plotPath(samples: PlotSample[], field: PlotField, startMs: number, endMs: number, min: number, max: number, frame: PlotFrame = { left: 56, right: 620, top: 24, bottom: 174 }): string {
  const x = (time: number) => frame.left + (time - startMs) / (endMs - startMs) * (frame.right - frame.left);
  const y = (value: number) => frame.bottom - (value - min) / (max - min) * (frame.bottom - frame.top);
  const paths: string[] = [];
  let segment: PlotSample[] = [];
  const flush = () => {
    if (!segment.length) return;
    if (segment[0].receivedAtMs > endMs || segment[segment.length - 1].receivedAtMs < startMs) { segment = []; return; }
    let first = 0, last = segment.length - 1;
    while (first < last && segment[first + 1].receivedAtMs < startMs) first++;
    while (last > first && segment[last - 1].receivedAtMs > endMs) last--;
    // Keep each pixel bucket's first, last and extrema, preserving spikes without
    // turning an hour of history into tens of thousands of SVG vertices.
    const buckets = new Map<number, PlotSample[]>();
    // Keep a neighbor at each edge so a zoom between two samples still shows
    // their connecting line. The inspector clips paths to its plotting area.
    for (const sample of segment.slice(first, last + 1)) {
      const key = Math.floor(x(sample.receivedAtMs));
      const bucket = buckets.get(key);
      if (bucket) bucket.push(sample); else buckets.set(key, [sample]);
    }
    const points: PlotSample[] = [];
    for (const bucket of buckets.values()) {
      let low = bucket[0], high = bucket[0];
      for (const sample of bucket) {
        if (sample[field]! < low[field]!) low = sample;
        if (sample[field]! > high[field]!) high = sample;
      }
      points.push(...[...new Set([bucket[0], low, high, bucket[bucket.length - 1]])].sort((a, b) => a.sequence - b.sequence));
    }
    if (points.length) paths.push(points.map((sample, index) => `${index ? 'L' : 'M'}${x(sample.receivedAtMs).toFixed(2)},${y(sample[field]!).toFixed(2)}`).join(''));
    segment = [];
  };
  for (const sample of samples) {
    if (sample.startsSegment || sample[field] === null) flush();
    if (sample[field] !== null) segment.push(sample);
  }
  flush();
  return paths.join('');
}
