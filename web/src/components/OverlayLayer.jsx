import React, { useImperativeHandle, useRef, useState } from 'react';
import TextCanvas from './TextCanvas';
import {
  boxContains,
  boxesTouch,
  coversPage,
  groupBox,
  itemBox,
  moveBox,
  moveItems,
  scaleItems,
  snapBox,
} from '../lib/arrange';
import { normalizeRotation, overlayHeight } from '../lib/videoProject';

/** Arrow keys: how far they move what is selected. */
export const NUDGE = {
  ArrowLeft: [-0.01, 0],
  ArrowRight: [0.01, 0],
  ArrowUp: [0, -0.01],
  ArrowDown: [0, 0.01],
};

const CORNERS = [
  'top-0 left-0 cursor-nwse-resize',
  'top-0 right-0 cursor-nesw-resize',
  'bottom-0 left-0 cursor-nesw-resize',
  'bottom-0 right-0 cursor-nwse-resize',
];

/** Screen pixels: how close things must be to line up, and to tell a drag from a click. */
const SNAP_DISTANCE = 6;
const DRAG_DISTANCE = 3;

/** Resolution of text in the preview: that of the full-size video, within reason. */
function textPixels(overlay) {
  return Math.min(2048, Math.max(64, Math.round(overlay.w * 1920)));
}

/** Shift snaps to 15°; otherwise only stick to straight angles. */
function snapRotation(degrees, shiftKey) {
  if (shiftKey) return Math.round(degrees / 15) * 15;
  const straight = Math.round(degrees / 90) * 90;
  return Math.abs(degrees - straight) < 3 ? straight : degrees;
}

const percent = (value) => `${value * 100}%`;

/**
 * Items placed on top of a page. Positions are fractions of the canvas.
 * onSelect gets the ids of the new selection; onChange, the changed items.
 * ref.startMarquee(event) starts selecting from outside the canvas.
 */
function OverlayLayer({ ref, overlays, canvasRatio, selectedIds, onSelect, onChange, onRemove, onEditText, onMenu }) {
  const layerRef = useRef(null);
  const backgroundRef = useRef(null);
  const dragRef = useRef(null);
  /** Lines that show what the dragged items are aligned with. */
  const [guides, setGuides] = useState([]);
  /** Rectangle being drawn to select what it touches. */
  const [marquee, setMarquee] = useState(null);

  const selection = overlays.filter((overlay) => selectedIds.includes(overlay.id));
  const group = selection.length > 1 ? groupBox(selection, canvasRatio) : null;

  function beginDrag(e, mode, items, extra, target = e.currentTarget) {
    e.stopPropagation();
    target.setPointerCapture(e.pointerId);
    const rect = layerRef.current.getBoundingClientRect();
    const box = items.length ? groupBox(items, canvasRatio) : null;
    dragRef.current = {
      mode,
      items,
      box,
      rect,
      startX: e.clientX,
      startY: e.clientY,
      centerX: box && rect.left + box.x[1] * rect.width,
      centerY: box && rect.top + box.y[1] * rect.height,
      moved: false,
      ...extra,
    };
  }

  function pressItem(e, overlay) {
    if (e.button !== 0) return;
    const isSelected = selectedIds.includes(overlay.id);
    if (e.shiftKey) {
      const toggled = isSelected ? selectedIds.filter((id) => id !== overlay.id) : [...selectedIds, overlay.id];
      beginDrag(e, 'marquee', [], { kept: selectedIds, clicked: toggled });
      return;
    }
    // Something that fills the page would leave no place to start selecting: it has to be clicked before moving it.
    if (!isSelected && coversPage(overlay, canvasRatio)) {
      beginDrag(e, 'marquee', [], { kept: [], clicked: [overlay.id] });
      return;
    }
    if (!isSelected) onSelect([overlay.id]);
    beginDrag(e, 'move', isSelected ? selection : [overlay], { id: overlay.id });
  }

  function pressBackground(e) {
    if (e.button !== 0) return;
    const kept = e.shiftKey ? selectedIds : [];
    onSelect(kept);
    beginDrag(e, 'marquee', [], { kept }, backgroundRef.current);
  }

  useImperativeHandle(ref, () => ({ startMarquee: pressBackground }));

  function pressHandle(e, mode) {
    if (e.button === 0) beginDrag(e, mode, selection);
  }

  function drawMarquee(drag, e) {
    const { rect } = drag;
    const span = (a, b, from, size) => {
      const [low, high] = [(Math.min(a, b) - from) / size, (Math.max(a, b) - from) / size];
      return [low, (low + high) / 2, high];
    };
    const box = {
      x: span(drag.startX, e.clientX, rect.left, rect.width),
      y: span(drag.startY, e.clientY, rect.top, rect.height),
    };
    setMarquee(box);
    const touched = overlays.filter((o) => {
      const own = itemBox(o, canvasRatio);
      // What fills the page is always under the rectangle: only when it is all inside.
      return coversPage(o, canvasRatio) ? boxContains(box, own) : boxesTouch(box, own);
    });
    onSelect([...new Set([...drag.kept, ...touched.map((o) => o.id)])]);
  }

  function moveSelection(drag, e) {
    const { rect, items } = drag;
    let dx = (e.clientX - drag.startX) / rect.width;
    let dy = (e.clientY - drag.startY) / rect.height;
    let lines = [];
    if (!e.metaKey && !e.ctrlKey) {
      const others = overlays.filter((o) => !items.some((item) => item.id === o.id)).map((o) => itemBox(o, canvasRatio));
      const snap = snapBox(moveBox(drag.box, dx, dy), others, SNAP_DISTANCE / rect.width, SNAP_DISTANCE / rect.height);
      dx += snap.dx;
      dy += snap.dy;
      lines = snap.guides;
    }
    setGuides(lines);
    onChange(moveItems(items, dx, dy, canvasRatio));
  }

  function onMove(e) {
    const drag = dragRef.current;
    if (!drag) return;
    drag.moved ||= Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) >= DRAG_DISTANCE;
    if (!drag.moved) return;
    if (drag.mode === 'marquee') return drawMarquee(drag, e);
    if (drag.mode === 'move') return moveSelection(drag, e);
    // Resize and rotate work around the centre, so they behave the same at any angle.
    const from = [drag.startX - drag.centerX, drag.startY - drag.centerY];
    const to = [e.clientX - drag.centerX, e.clientY - drag.centerY];
    if (drag.mode === 'rotate') {
      const turned = ((Math.atan2(to[1], to[0]) - Math.atan2(from[1], from[0])) * 180) / Math.PI;
      const [item] = drag.items;
      onChange([{ ...item, rotation: normalizeRotation(snapRotation(item.rotation + turned, e.shiftKey)) }]);
    } else {
      onChange(scaleItems(drag.items, Math.hypot(...to) / Math.max(1, Math.hypot(...from)), canvasRatio));
    }
  }

  function endDrag(e) {
    const drag = dragRef.current;
    dragRef.current = null;
    setGuides([]);
    setMarquee(null);
    if (e?.type !== 'pointerup' || !drag || drag.moved) return;
    if (drag.clicked) onSelect(drag.clicked);
    // A plain click on one of several selected items keeps only that one.
    else if (drag.mode === 'move' && drag.items.length > 1) onSelect([drag.id]);
  }

  const dragEvents = { onPointerMove: onMove, onPointerUp: endDrag, onPointerCancel: endDrag };
  const corners = (testId) =>
    CORNERS.map((corner) => (
      <span
        key={corner}
        aria-hidden="true"
        data-testid={testId}
        className={`absolute w-3 h-3 bg-violet-500 border border-white touch-none pointer-events-auto ${corner}`}
        onPointerDown={(e) => pressHandle(e, 'resize')}
        {...dragEvents}
      />
    ));

  return (
    <div ref={layerRef} className="absolute inset-0">
      <div
        ref={backgroundRef}
        data-testid="canvas-background"
        className="absolute inset-0 touch-none"
        onPointerDown={pressBackground}
        {...dragEvents}
      />
      {overlays.map((overlay) => {
        const isSelected = selectedIds.includes(overlay.id);
        return (
          <div
            key={overlay.id}
            role="button"
            tabIndex={0}
            aria-pressed={isSelected}
            aria-label={`${overlay.text ? 'Text' : 'Image'} ${overlay.name}`}
            className={`absolute touch-none cursor-move outline-none ${
              isSelected ? 'ring-2 ring-violet-500' : 'hover:ring-1 hover:ring-violet-300 focus-visible:ring-2'
            }`}
            style={{
              left: percent(overlay.x),
              top: percent(overlay.y),
              width: percent(overlay.w),
              aspectRatio: `1 / ${overlay.ratio}`,
              transform: `rotate(${overlay.rotation}deg)`,
            }}
            onPointerDown={(e) => pressItem(e, overlay)}
            {...dragEvents}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              endDrag();
              onMenu(e, overlay);
            }}
            onDoubleClick={() => overlay.text && onEditText(overlay.id)}
            onKeyDown={(e) => {
              const items = isSelected ? selection : [overlay];
              if (e.key === 'Enter') {
                e.preventDefault();
                onSelect([overlay.id]);
                if (overlay.text) onEditText(overlay.id);
              } else if (e.key === 'Delete' || e.key === 'Backspace') {
                e.preventDefault();
                onRemove(isSelected ? selectedIds : [overlay.id]);
              } else if (NUDGE[e.key]) {
                e.preventDefault();
                onChange(moveItems(items, ...NUDGE[e.key], canvasRatio));
              }
            }}
          >
            {overlay.text ? (
              <TextCanvas text={overlay.text} pixelWidth={textPixels(overlay)} className="block w-full h-full" />
            ) : (
              <img src={overlay.url} alt="" draggable={false} className="block w-full h-full select-none" />
            )}
            {isSelected && !group && (
              <>
                {corners('overlay-resize')}
                <span
                  aria-hidden="true"
                  data-testid="overlay-rotate"
                  title="Rotate (Shift = 15° steps)"
                  className="absolute top-0.5 left-1/2 -translate-x-1/2 w-5 h-5 rounded-full bg-violet-500 border border-white text-white text-xs leading-none grid place-items-center cursor-grab active:cursor-grabbing touch-none select-none"
                  onPointerDown={(e) => pressHandle(e, 'rotate')}
                  {...dragEvents}
                >
                  ↻
                </span>
              </>
            )}
          </div>
        );
      })}
      {group && !marquee && (
        <div
          data-testid="group-box"
          className="absolute border border-dashed border-violet-500 pointer-events-none"
          style={{
            left: percent(group.x[0]),
            top: percent(group.y[0]),
            width: percent(group.x[2] - group.x[0]),
            height: percent(group.y[2] - group.y[0]),
          }}
        >
          {corners('group-resize')}
        </div>
      )}
      {marquee && (
        <div
          data-testid="marquee"
          className="absolute border border-violet-500 bg-violet-500/20 pointer-events-none"
          style={{
            left: percent(marquee.x[0]),
            top: percent(marquee.y[0]),
            width: percent(marquee.x[2] - marquee.x[0]),
            height: percent(marquee.y[2] - marquee.y[0]),
          }}
        />
      )}
      {guides.map(({ axis, at, from, to }) => {
        // Inside the canvas also when the line is its right or bottom edge.
        const across = `min(${percent(at)}, calc(100% - 1px))`;
        return (
          <span
            key={`${axis}${at.toFixed(3)}`}
            aria-hidden="true"
            data-testid="guide"
            className="absolute z-10 bg-pink-500 shadow-[0_0_0_0.5px_white] pointer-events-none"
            style={
              axis === 'x'
                ? { left: across, width: 1, top: percent(from), height: percent(to - from) }
                : { top: across, height: 1, left: percent(from), width: percent(to - from) }
            }
          />
        );
      })}
    </div>
  );
}

export default OverlayLayer;
