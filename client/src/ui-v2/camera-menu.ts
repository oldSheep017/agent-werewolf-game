type Bounds = { left: number; top: number; right: number; bottom: number };

/** DOM rectangles are viewport pixels, but CSS offsets inside the zoomed
 * theatre are unscaled pixels. Resolve collision before painting the menu. */
export function cameraMenuPlacement({
  viewport, anchor, panelWidth, panelHeight, zoom = 1,
}: {
  viewport: Bounds; anchor: Bounds; panelWidth: number; panelHeight: number; zoom?: number;
}) {
  const scale = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
  const margin = 8 * scale, gap = 8 * scale;
  const leftEdge = viewport.left + margin;
  const rightEdge = Math.max(leftEdge, viewport.right - margin);
  const left = Math.max(leftEdge, Math.min(anchor.left, rightEdge - panelWidth));
  const above = Math.max(0, anchor.top - viewport.top - margin - gap);
  const below = Math.max(0, viewport.bottom - anchor.bottom - margin - gap);
  // Prefer the existing upward-opening control, only flip if there's more
  // usable space below and the entire menu cannot fit above.
  const side = above >= panelHeight || above >= below ? "above" : "below";
  const room = side === "above" ? above : below;
  return {
    side,
    offset: (left - anchor.left) / scale,
    maxHeight: Math.max(0, Math.floor(room / scale)),
  } as const;
}
