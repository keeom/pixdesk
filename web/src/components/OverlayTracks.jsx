import React, { useEffect, useMemo, useRef, useState } from 'react';
import TextCanvas from './TextCanvas';
import { OVERLAY_MIN_DURATION, overlayRange, pageDuration } from '../lib/videoProject';

const ROW = 26;
const DRAG_DISTANCE = 3;
/** Screen pixels at which a bar sticks to the start or end of another. */
const SNAP_DISTANCE = 6;

/**
 * Row of each item, by id. The top item goes first; the ones that are never
 * visible at the same time share a row.
 */
function packRows(overlays, pageDur) {
  const rows = [];
  const byId = new Map();
  for (const overlay of [...overlays].reverse()) {
    const { start, end } = overlayRange(overlay, pageDur);
    const free = (row) => row.every((other) => start >= other.end - 0.005 || end <= other.start + 0.005);
    let index = rows.findIndex(free);
    if (index < 0) index = rows.push([]) - 1;
    rows[index].push({ start, end });
    byId.set(overlay.id, index);
  }
  return byId;
}

/** New times of an item after dragging its bar by `delta` seconds. end = null: until the page ends. */
function retimed({ start, end }, mode, delta, pageDur) {
  let next;
  if (mode === 'start') next = { start: Math.max(0, Math.min(end - OVERLAY_MIN_DURATION, start + delta)), end };
  else if (mode === 'end') next = { start, end: Math.min(pageDur, Math.max(start + OVERLAY_MIN_DURATION, end + delta)) };
  else next = { start: start + delta, end: end + delta };
  return { start: next.start, end: next.end >= pageDur - 0.005 ? null : next.end };
}

/** One bar per item of the page: when it shows, and a place to select it. */
function OverlayTracks({ page, left, scale, playheadTime, selectedIds, onSelect, onRetime, onMenu }) {
  const listRef = useRef(null);
  const dragRef = useRef(null);
  const pageDur = pageDuration(page);
  const packed = useMemo(() => packRows(page.overlays, pageDur), [page.overlays, pageDur]);
  /** Rows at the start of a drag: they stay until it ends, so bars do not jump under the cursor. */
  const [heldRows, setHeldRows] = useState(null);
  const rowOf = (id) => heldRows?.get(id) ?? packed.get(id);
  const rowCount = Math.max(...page.overlays.map((o) => rowOf(o.id))) + 1;
  const lastId = selectedIds[selectedIds.length - 1];

  // Show the row of what gets selected on the canvas.
  useEffect(() => {
    const index = packed.get(lastId);
    const list = listRef.current;
    if (index === undefined || dragRef.current) return;
    if (index * ROW < list.scrollTop) list.scrollTop = index * ROW;
    else if ((index + 1) * ROW > list.scrollTop + list.clientHeight) list.scrollTop = (index + 1) * ROW - list.clientHeight;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastId]);

  function startDrag(e, overlay, mode) {
    if (e.button !== 0) return;
    e.stopPropagation();
    const isSelected = selectedIds.includes(overlay.id);
    if (e.shiftKey || e.metaKey || e.ctrlKey) {
      onSelect(isSelected ? selectedIds.filter((id) => id !== overlay.id) : [...selectedIds, overlay.id], overlay);
      return;
    }
    const ids = isSelected ? selectedIds : [overlay.id];
    if (!isSelected) onSelect(ids, overlay);
    e.currentTarget.setPointerCapture(e.pointerId);
    const items = page.overlays.filter((o) => ids.includes(o.id)).map((o) => ({ id: o.id, ...overlayRange(o, pageDur) }));
    const others = page.overlays.filter((o) => !ids.includes(o.id)).flatMap((o) => Object.values(overlayRange(o, pageDur)));
    const stops = [0, pageDur, ...others, ...(playheadTime === null ? [] : [playheadTime])];
    dragRef.current = { mode, items, stops, id: overlay.id, startX: e.clientX, moved: false };
  }

  function onMove(e) {
    const drag = dragRef.current;
    if (!drag) return;
    if (!drag.moved) {
      if (Math.abs(e.clientX - drag.startX) < DRAG_DISTANCE) return;
      drag.moved = true;
      setHeldRows(packed);
    }
    let delta = (e.clientX - drag.startX) / scale;
    if (!e.metaKey && !e.ctrlKey) {
      const grabbed = drag.items.find((item) => item.id === drag.id);
      const edges = drag.mode === 'move' ? [grabbed.start, grabbed.end] : [grabbed[drag.mode]];
      const gaps = edges.flatMap((edge) => drag.stops.map((stop) => stop - edge - delta));
      const gap = gaps.reduce((best, value) => (Math.abs(value) < Math.abs(best) ? value : best));
      if (Math.abs(gap) * scale <= SNAP_DISTANCE) delta += gap;
    }
    if (drag.mode === 'move') {
      // The items stop together, so they keep their distance.
      delta = Math.max(-Math.min(...drag.items.map((item) => item.start)), delta);
      delta = Math.min(pageDur - Math.max(...drag.items.map((item) => item.end)), delta);
    }
    const next = drag.items.map((item) => ({ id: item.id, ...retimed(item, drag.mode, delta, pageDur) }));
    const own = next.find((item) => item.id === drag.id);
    onRetime(next, drag.mode === 'end' ? (own.end ?? pageDur) - 0.02 : own.start + 0.01);
  }

  function endDrag(e, overlay) {
    const drag = dragRef.current;
    dragRef.current = null;
    setHeldRows(null);
    // A plain click on one of several selected items keeps only that one.
    if (e.type === 'pointerup' && drag && !drag.moved && selectedIds.length > 1) onSelect([overlay.id], overlay);
  }

  return (
    <div
      ref={listRef}
      data-testid="overlay-tracks"
      className="mb-1.5 overflow-y-auto overflow-x-hidden max-h-[min(8.125rem,20vh)]"
    >
      <div className="relative" style={{ height: rowCount * ROW }}>
        {[...page.overlays].reverse().map((overlay) => {
          const { start, end } = overlayRange(overlay, pageDur);
          const isSelected = selectedIds.includes(overlay.id);
          const handlers = (mode) => ({
            onPointerDown: (e) => startDrag(e, overlay, mode),
            onPointerMove: onMove,
            onPointerUp: (e) => endDrag(e, overlay),
            onPointerCancel: (e) => endDrag(e, overlay),
          });
          return (
            <div
              key={overlay.id}
              className={`absolute rounded-md overflow-hidden border ${
                isSelected
                  ? 'border-violet-500 bg-violet-500/30 ring-1 ring-violet-500'
                  : 'border-gray-300 dark:border-gray-600 bg-gray-100 dark:bg-gray-700/60 hover:border-violet-400'
              }`}
              style={{
                top: rowOf(overlay.id) * ROW + 1,
                height: ROW - 4,
                left: left + start * scale,
                width: Math.max(6, (end - start) * scale),
              }}
              onContextMenu={(e) => {
                e.stopPropagation();
                dragRef.current = null;
                setHeldRows(null);
                onMenu(e, overlay);
              }}
            >
              <button
                type="button"
                aria-pressed={isSelected}
                aria-label={`Timing of ${overlay.name}`}
                title={`${overlay.name} · drag to move in time · drag the edges to change when it shows`}
                className="absolute inset-0 flex items-center gap-1.5 px-2.5 text-left cursor-grab active:cursor-grabbing touch-none"
                onClick={(e) => e.detail === 0 && onSelect([overlay.id], overlay) /* keyboard */}
                {...handlers('move')}
              >
                <span className="shrink-0 w-4 h-4 rounded-sm bg-gray-500 overflow-hidden">
                  {overlay.text ? (
                    <TextCanvas text={overlay.text} pixelWidth={48} className="w-full h-full object-contain" />
                  ) : (
                    <img src={overlay.url} alt="" draggable={false} className="w-full h-full object-contain" />
                  )}
                </span>
                <span className="truncate text-[11px] text-gray-700 dark:text-gray-200">{overlay.name}</span>
              </button>
              {['start', 'end'].map((edge) => (
                <span
                  key={edge}
                  aria-hidden="true"
                  data-testid={`track-${edge}`}
                  className={`absolute inset-y-0 ${edge === 'start' ? 'left-0' : 'right-0'} w-1.5 cursor-ew-resize touch-none ${
                    isSelected ? 'bg-violet-500' : 'hover:bg-violet-400/70'
                  }`}
                  {...handlers(edge)}
                />
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default OverlayTracks;
