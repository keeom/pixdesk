import React, { useRef } from 'react';
import TextCanvas from './TextCanvas';
import { clampOverlay, normalizeRotation, overlayHeight, scaleAroundCenter } from '../lib/videoProject';

const NUDGE = {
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

/** Images placed on top of a page. Positions are fractions of the canvas. */
function OverlayLayer({ overlays, canvasRatio, selectedId, onSelect, onChange, onRemove, onEditText }) {
  const layerRef = useRef(null);
  const dragRef = useRef(null);

  function startDrag(e, overlay, mode) {
    if (e.button !== 0) return;
    e.stopPropagation();
    onSelect(overlay.id);
    e.currentTarget.setPointerCapture(e.pointerId);
    const rect = layerRef.current.getBoundingClientRect();
    dragRef.current = {
      mode,
      overlay,
      rect,
      startX: e.clientX,
      startY: e.clientY,
      centerX: rect.left + (overlay.x + overlay.w / 2) * rect.width,
      centerY: rect.top + (overlay.y + overlayHeight(overlay, canvasRatio) / 2) * rect.height,
    };
  }

  function dragPatch(drag, e) {
    const { overlay, rect, centerX, centerY } = drag;
    if (drag.mode === 'move') {
      return {
        x: overlay.x + (e.clientX - drag.startX) / rect.width,
        y: overlay.y + (e.clientY - drag.startY) / rect.height,
      };
    }
    // Resize and rotate work around the centre, so they behave the same at any angle.
    const from = [drag.startX - centerX, drag.startY - centerY];
    const to = [e.clientX - centerX, e.clientY - centerY];
    if (drag.mode === 'rotate') {
      const turned = ((Math.atan2(to[1], to[0]) - Math.atan2(from[1], from[0])) * 180) / Math.PI;
      return { rotation: normalizeRotation(snapRotation(overlay.rotation + turned, e.shiftKey)) };
    }
    return scaleAroundCenter(overlay, (overlay.w * Math.hypot(...to)) / Math.max(1, Math.hypot(...from)), canvasRatio);
  }

  function onMove(e) {
    const drag = dragRef.current;
    if (!drag) return;
    onChange(drag.overlay.id, clampOverlay({ ...drag.overlay, ...dragPatch(drag, e) }, canvasRatio));
  }

  function endDrag() {
    dragRef.current = null;
  }

  return (
    <div ref={layerRef} className="absolute inset-0 pointer-events-none">
      {overlays.map((overlay) => {
        const isSelected = overlay.id === selectedId;
        return (
          <div
            key={overlay.id}
            role="button"
            tabIndex={0}
            aria-label={`${overlay.text ? 'Text' : 'Image'} ${overlay.name}`}
            className={`absolute pointer-events-auto touch-none cursor-move outline-none ${
              isSelected ? 'ring-2 ring-violet-500' : 'hover:ring-1 hover:ring-violet-300 focus-visible:ring-2'
            }`}
            style={{
              left: `${overlay.x * 100}%`,
              top: `${overlay.y * 100}%`,
              width: `${overlay.w * 100}%`,
              aspectRatio: `1 / ${overlay.ratio}`,
              transform: `rotate(${overlay.rotation}deg)`,
            }}
            onPointerDown={(e) => startDrag(e, overlay, 'move')}
            onPointerMove={onMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            onDoubleClick={() => overlay.text && onEditText(overlay.id)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && overlay.text) {
                e.preventDefault();
                onSelect(overlay.id);
                onEditText(overlay.id);
              } else if (e.key === 'Delete' || e.key === 'Backspace') {
                e.preventDefault();
                onRemove(overlay.id);
              } else if (NUDGE[e.key]) {
                e.preventDefault();
                const [dx, dy] = NUDGE[e.key];
                onChange(
                  overlay.id,
                  clampOverlay({ ...overlay, x: overlay.x + dx, y: overlay.y + dy }, canvasRatio),
                );
              }
            }}
          >
            {overlay.text ? (
              <TextCanvas text={overlay.text} pixelWidth={textPixels(overlay)} className="block w-full h-full" />
            ) : (
              <img src={overlay.url} alt="" draggable={false} className="block w-full h-full select-none" />
            )}
            {isSelected && (
              <>
                {CORNERS.map((corner) => (
                  <span
                    key={corner}
                    aria-hidden="true"
                    data-testid="overlay-resize"
                    className={`absolute w-3 h-3 bg-violet-500 border border-white touch-none ${corner}`}
                    onPointerDown={(e) => startDrag(e, overlay, 'resize')}
                  />
                ))}
                <span
                  aria-hidden="true"
                  data-testid="overlay-rotate"
                  title="Rotate (Shift = 15° steps)"
                  className="absolute top-0.5 left-1/2 -translate-x-1/2 w-5 h-5 rounded-full bg-violet-500 border border-white text-white text-xs leading-none grid place-items-center cursor-grab active:cursor-grabbing touch-none select-none"
                  onPointerDown={(e) => startDrag(e, overlay, 'rotate')}
                >
                  ↻
                </span>
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}

export default OverlayLayer;
