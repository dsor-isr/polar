export type PlotView = { startMs: number; endMs: number; min: number; max: number };
export type PlotPoint = { x: number; y: number };
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

export function boxZoom(view: PlotView, from: PlotPoint, to: PlotPoint): PlotView {
  const left = clamp(Math.min(from.x, to.x), 0, 1), right = clamp(Math.max(from.x, to.x), 0, 1);
  const top = clamp(Math.min(from.y, to.y), 0, 1), bottom = clamp(Math.max(from.y, to.y), 0, 1);
  const timeSpan = view.endMs - view.startMs, valueSpan = view.max - view.min;
  if ((right - left) * timeSpan < 1 || (bottom - top) * valueSpan <= Math.max(Math.abs(view.min), Math.abs(view.max), 1) * 1e-12) return view;
  return { startMs: view.startMs + left * timeSpan, endMs: view.startMs + right * timeSpan,
    min: view.max - bottom * valueSpan, max: view.max - top * valueSpan };
}
export function panPlot(view: PlotView, dx: number, dy: number, full: PlotView): PlotView {
  const timeSpan = view.endMs - view.startMs;
  const startMs = clamp(view.startMs - dx * timeSpan, full.startMs, full.endMs - timeSpan);
  const shift = dy * (view.max - view.min);
  if (!Number.isFinite(view.min + shift) || !Number.isFinite(view.max + shift)) return view;
  return { startMs, endMs: startMs + timeSpan, min: view.min + shift, max: view.max + shift };
}
export function zoomPlot(view: PlotView, anchor: PlotPoint, factor: number, full: PlotView): PlotView {
  if (!Number.isFinite(factor) || factor <= 0) return view;
  const timeSpan = clamp((view.endMs - view.startMs) * factor, 1, full.endMs - full.startMs);
  const valueSpan = (view.max - view.min) * factor;
  if (!Number.isFinite(valueSpan) || valueSpan < Math.max(Math.abs(view.min), Math.abs(view.max), 1) * 1e-12) return view;
  const x = clamp(anchor.x, 0, 1), y = clamp(anchor.y, 0, 1);
  const time = view.startMs + x * (view.endMs - view.startMs);
  const value = view.max - y * (view.max - view.min);
  const startMs = clamp(time - x * timeSpan, full.startMs, full.endMs - timeSpan);
  const max = value + y * valueSpan;
  return { startMs, endMs: startMs + timeSpan, min: max - valueSpan, max };
}
export function plotTick(value: number, step: number): string {
  const digits = Math.min(10, Math.max(0, 1 - Math.floor(Math.log10(Math.abs(step) || 1))));
  const text = Math.abs(value) >= 1e7 || Math.abs(step) < 1e-6 ? value.toExponential(2) : value.toFixed(digits);
  return Number(text) === 0 ? (0).toFixed(digits) : text;
}
