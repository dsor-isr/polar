export type WindowRect = { x: number; y: number; width: number; height: number };
export type ResizeEdge = 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'nw';
export type ResizeBounds = { width: number; height: number; minWidth: number; minHeight: number; padding?: number };

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max));

// Anchor the opposite edge. Limit each moving edge independently so resizing
// never moves the entire window or flips it when the pointer crosses an edge.
export function resizeWindow(rect: WindowRect, edge: ResizeEdge, deltaX: number, deltaY: number, bounds: ResizeBounds): WindowRect {
  const padding = bounds.padding ?? 0;
  let left = rect.x, right = rect.x + rect.width, top = rect.y, bottom = rect.y + rect.height;
  if (edge.includes('w')) left = clamp(left + deltaX, padding, right - Math.min(bounds.minWidth, right - padding));
  if (edge.includes('e')) right = clamp(right + deltaX, left + Math.min(bounds.minWidth, bounds.width - padding - left), bounds.width - padding);
  if (edge.includes('n')) top = clamp(top + deltaY, padding, bottom - Math.min(bounds.minHeight, bottom - padding));
  if (edge.includes('s')) bottom = clamp(bottom + deltaY, top + Math.min(bounds.minHeight, bounds.height - padding - top), bounds.height - padding);
  return { x: left, y: top, width: right - left, height: bottom - top };
}
