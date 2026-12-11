import type { WindowRect } from './windowResize';

export type WindowSize = { width: number; height: number };
export type WindowPlacement = 'left' | 'bottom-left' | 'right' | 'center';
export const windowGap = 12;

export function fitWindow(rect: WindowRect, area: WindowRect, minimum: WindowSize, inset = windowGap): WindowRect {
  const margin = Math.min(inset, area.width / 4, area.height / 4);
  const availableWidth = Math.max(0, area.width - margin * 2), availableHeight = Math.max(0, area.height - margin * 2);
  const width = Math.min(availableWidth, Math.max(minimum.width, rect.width));
  const height = Math.min(availableHeight, Math.max(minimum.height, rect.height));
  return { x: Math.max(area.x + margin, Math.min(rect.x, area.x + area.width - margin - width)),
    y: Math.max(area.y + margin, Math.min(rect.y, area.y + area.height - margin - height)), width, height };
}

export function windowsOverlap(a: WindowRect, b: WindowRect, gap = windowGap): boolean {
  return a.x < b.x + b.width + gap && a.x + a.width + gap > b.x && a.y < b.y + b.height + gap && a.y + a.height + gap > b.y;
}

// Rectangles describe unoccupied parts of the window workspace. They can
// overlap each other, but each is wholly free; contained duplicates are pruned.
export function freeWindowSpace(area: WindowRect, occupied: WindowRect[], inset = windowGap): WindowRect[] {
  const margin = Math.min(inset, area.width / 4, area.height / 4);
  let free = [{ x: area.x + margin, y: area.y + margin, width: Math.max(0, area.width - margin * 2), height: Math.max(0, area.height - margin * 2) }];
  for (const window of occupied) {
    const obstacle = { x: window.x - windowGap, y: window.y - windowGap, width: window.width + windowGap * 2, height: window.height + windowGap * 2 };
    const next: WindowRect[] = [];
    for (const space of free) {
      if (!windowsOverlap(space, obstacle, 0)) { next.push(space); continue; }
      const right = space.x + space.width, bottom = space.y + space.height;
      if (obstacle.x > space.x) next.push({ ...space, width: obstacle.x - space.x });
      if (obstacle.x + obstacle.width < right) next.push({ ...space, x: obstacle.x + obstacle.width, width: right - obstacle.x - obstacle.width });
      if (obstacle.y > space.y) next.push({ ...space, height: obstacle.y - space.y });
      if (obstacle.y + obstacle.height < bottom) next.push({ ...space, y: obstacle.y + obstacle.height, height: bottom - obstacle.y - obstacle.height });
    }
    free = next.filter((space, index) => !next.some((other, otherIndex) => otherIndex !== index
      && other.x <= space.x && other.y <= space.y && other.x + other.width >= space.x + space.width && other.y + other.height >= space.y + space.height
      && (other.width * other.height > space.width * space.height || otherIndex < index)));
  }
  return free;
}

export function placeWindow(size: WindowSize, area: WindowRect, occupied: WindowRect[], minimum: WindowSize, placement: WindowPlacement, preferred?: { x: number; y: number } | null): WindowRect | null {
  const fitted = fitWindow({ x: area.x, y: area.y, ...size }, area, minimum);
  if (preferred) {
    const candidate = fitWindow({ ...size, ...preferred }, area, minimum, 0);
    if (!occupied.some(other => windowsOverlap(candidate, other, 0))) return candidate;
  }
  const candidates: WindowRect[] = [];
  for (const space of freeWindowSpace(area, occupied)) {
    const width = Math.min(fitted.width, space.width), height = Math.min(fitted.height, space.height);
    if (width < Math.min(minimum.width, fitted.width) || height < Math.min(minimum.height, fitted.height)) continue;
    for (const x of placement === 'center' ? [space.x + (space.width - width) / 2] : [space.x, space.x + space.width - width]) for (const y of [space.y, space.y + space.height - height]) candidates.push({ x, y, width, height });
  }
  const score = (rect: WindowRect): number[] => {
    const resize = fitted.width * fitted.height - rect.width * rect.height;
    const horizontal = placement === 'right' ? area.x + area.width - rect.x - rect.width : placement === 'center' ? Math.abs(rect.x + rect.width / 2 - area.x - area.width / 2) : rect.x - area.x;
    const vertical = placement === 'bottom-left' ? area.y + area.height - rect.y - rect.height : Math.min(rect.y - area.y, area.y + area.height - rect.y - rect.height);
    if (placement === 'right') {
      // Prefer real screen corners before filling columns across the centre.
      const horizontalEdge = Math.min(rect.x - area.x, area.x + area.width - rect.x - rect.width);
      return [resize, horizontalEdge + vertical, horizontal, rect.y];
    }
    return [resize, horizontal, vertical, rect.y];
  };
  candidates.sort((a, b) => { const left=score(a),right=score(b);for(let i=0;i<left.length;i++)if(left[i]!==right[i])return left[i]-right[i];return 0; });
  return candidates[0] ?? null;
}

// Arrange is a docked layout, distinct from opening an individual floating
// window: fill the available height with equal rows and no gaps between tiles.
export function tileTelemetryWindows(count: number, area: WindowRect, occupied: WindowRect[]): WindowRect[] | null {
  if (!count) return [];
  if (area.width <= 0 || area.height <= 0) return null;
  const candidates: { tiles: WindowRect[]; rightInset: number; shortfall: number; width: number }[] = [];
  for (const space of freeWindowSpace(area, occupied, 0)) {
    const width = Math.min(370, space.width);
    if (width < Math.min(370, area.width)) continue;
    const maxRows = Math.floor(space.height / Math.min(180, area.height));
    const maxColumns = Math.floor(space.width / width);
    if (maxRows < 1 || maxColumns < 1 || maxRows * maxColumns < count) continue;
    // Roughly 420 px retains useful navigation detail. Increase row count when
    // a narrow screen requires it, while keeping all tiles at usable heights.
    const rows = Math.min(count, maxRows, Math.max(1, Math.round(space.height / 420), Math.ceil(count / maxColumns)));
    const columns = Math.ceil(count / rows), height = space.height / rows;
    const tiles = Array.from({ length: count }, (_, index) => ({
      x: space.x + space.width - (Math.floor(index / rows) + 1) * width,
      y: space.y + index % rows * height, width, height,
    }));
    candidates.push({ tiles, rightInset: area.x + area.width - space.x - space.width, shortfall: Math.max(0, 340 - height), width: columns * width });
  }
  candidates.sort((a,b) => a.shortfall - b.shortfall || a.rightInset - b.rightInset || a.width - b.width || a.tiles[0].y - b.tiles[0].y);
  return candidates[0]?.tiles ?? null;
}
