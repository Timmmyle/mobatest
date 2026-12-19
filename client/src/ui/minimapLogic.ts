export interface MiniGeom {
  /** Minimap size in screen px. */
  w: number;
  h: number;
  /** World size in px. */
  worldW: number;
  worldH: number;
}

/** World px -> minimap-local px. */
export function worldToMini(g: MiniGeom, x: number, y: number): { x: number; y: number } {
  return { x: (x / g.worldW) * g.w, y: (y / g.worldH) * g.h };
}

/** Minimap-local px -> world px, clamped to the map. */
export function miniToWorld(g: MiniGeom, mx: number, my: number): { x: number; y: number } {
  const cl = (v: number, max: number): number => Math.min(max, Math.max(0, v));
  return { x: (cl(mx, g.w) / g.w) * g.worldW, y: (cl(my, g.h) / g.h) * g.worldH };
}

/** Minimap size for a target width, keeping the world aspect ratio. */
export function miniSize(worldW: number, worldH: number, width: number): { w: number; h: number } {
  return { w: width, h: Math.round((width * worldH) / worldW) };
}
