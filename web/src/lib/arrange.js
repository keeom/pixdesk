import { OVERLAY_MAX_WIDTH, OVERLAY_MIN_WIDTH, overlayHeight } from './videoProject';

/**
 * Position of one or more items on the canvas, as fractions of it. A box is
 * { x: [left, centre, right], y: [top, centre, bottom] }.
 */

/** Smallest upright box around an item. */
export function itemBox(overlay, canvasRatio) {
  const h = overlayHeight(overlay, canvasRatio);
  const angle = (overlay.rotation * Math.PI) / 180;
  const [cos, sin] = [Math.abs(Math.cos(angle)), Math.abs(Math.sin(angle))];
  // Rotate in canvas heights, where both axes have the same scale.
  const boxW = (overlay.w * canvasRatio * cos + h * sin) / canvasRatio;
  const boxH = overlay.w * canvasRatio * sin + h * cos;
  const cx = overlay.x + overlay.w / 2;
  const cy = overlay.y + h / 2;
  return { x: [cx - boxW / 2, cx, cx + boxW / 2], y: [cy - boxH / 2, cy, cy + boxH / 2] };
}

/** Smallest box around several items. */
export function groupBox(overlays, canvasRatio) {
  const boxes = overlays.map((overlay) => itemBox(overlay, canvasRatio));
  const span = (axis) => {
    const from = Math.min(...boxes.map((box) => box[axis][0]));
    const to = Math.max(...boxes.map((box) => box[axis][2]));
    return [from, (from + to) / 2, to];
  };
  return { x: span('x'), y: span('y') };
}

export function moveBox(box, dx, dy) {
  return { x: box.x.map((v) => v + dx), y: box.y.map((v) => v + dy) };
}

export function boxesTouch(a, b) {
  return ['x', 'y'].every((axis) => a[axis][0] <= b[axis][2] && a[axis][2] >= b[axis][0]);
}

/** Whether `outer` has all of `inner` inside. */
export function boxContains(outer, inner) {
  return ['x', 'y'].every((axis) => outer[axis][0] <= inner[axis][0] && outer[axis][2] >= inner[axis][2]);
}

/** Whether an item covers practically the whole page, like a background. */
export function coversPage(overlay, canvasRatio) {
  return boxContains(itemBox(overlay, canvasRatio), { x: [0.05, 0.5, 0.95], y: [0.05, 0.5, 0.95] });
}

/** Move items together. Their common centre stays inside the canvas, so they can always be grabbed. */
export function moveItems(overlays, dx, dy, canvasRatio) {
  const box = groupBox(overlays, canvasRatio);
  const within = (centre, delta) => Math.min(1, Math.max(0, centre + delta)) - centre;
  const [mx, my] = [within(box.x[1], dx), within(box.y[1], dy)];
  return overlays.map((o) => ({ ...o, x: o.x + mx, y: o.y + my }));
}

/** Resize items together around their common centre, as far as the size limits of all of them allow. */
export function scaleItems(overlays, factor, canvasRatio) {
  const box = groupBox(overlays, canvasRatio);
  const widths = overlays.map((o) => o.w);
  const scale = Math.min(
    OVERLAY_MAX_WIDTH / Math.max(...widths),
    Math.max(OVERLAY_MIN_WIDTH / Math.min(...widths), factor),
  );
  return overlays.map((o) => {
    const h = overlayHeight(o, canvasRatio);
    const cx = box.x[1] + (o.x + o.w / 2 - box.x[1]) * scale;
    const cy = box.y[1] + (o.y + h / 2 - box.y[1]) * scale;
    return { ...o, w: o.w * scale, x: cx - (o.w * scale) / 2, y: cy - (h * scale) / 2 };
  });
}

const PAGE = { x: [0, 0.5, 1], y: [0, 0.5, 1] };

/** Shortest move, up to `limit`, that lines up an edge or the centre with one of `boxes`. */
function nearest(own, boxes, axis, limit) {
  let best = null;
  for (const box of boxes) {
    for (const line of box[axis]) {
      for (const point of own[axis]) {
        const delta = line - point;
        if (Math.abs(delta) <= limit && (best === null || Math.abs(delta) < Math.abs(best))) best = delta;
      }
    }
  }
  return best;
}

/** Lines to draw for everything that is aligned with `own` on this axis. */
function alignedLines(own, boxes, axis) {
  const across = axis === 'x' ? 'y' : 'x';
  const lines = new Map();
  for (const box of boxes) {
    for (const at of box[axis]) {
      if (!own[axis].some((point) => Math.abs(point - at) < 0.0005)) continue;
      const key = at.toFixed(3);
      const line = lines.get(key) || { axis, at, from: own[across][0], to: own[across][2] };
      line.from = Math.max(0, Math.min(line.from, box[across][0]));
      line.to = Math.min(1, Math.max(line.to, box[across][2]));
      lines.set(key, line);
    }
  }
  return [...lines.values()];
}

/** Extra move { dx, dy } that lines up `own` with the page and the other boxes, and the guides to draw. */
export function snapBox(own, others, limitX, limitY) {
  const boxes = [PAGE, ...others];
  const dx = nearest(own, boxes, 'x', limitX);
  const dy = nearest(own, boxes, 'y', limitY);
  const moved = moveBox(own, dx || 0, dy || 0);
  return {
    dx: dx || 0,
    dy: dy || 0,
    guides: [
      ...(dx === null ? [] : alignedLines(moved, boxes, 'x')),
      ...(dy === null ? [] : alignedLines(moved, boxes, 'y')),
    ],
  };
}
