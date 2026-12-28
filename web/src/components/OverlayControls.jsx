import React from 'react';
import { OVERLAY_MAX_WIDTH, OVERLAY_MIN_WIDTH, overlayRange } from '../lib/videoProject';
import ColorPicker from './ColorPicker';
import SecondsField from './SecondsField';

const linkClass = 'text-xs text-violet-600 dark:text-violet-300 disabled:opacity-40';

function Range({ label, ...props }) {
  return (
    <label className="block text-xs text-gray-500">
      {label}
      <input type="range" className="w-full accent-violet-500" {...props} />
    </label>
  );
}

/** Settings shared by everything placed on a page: images, elements and text. */
function OverlayControls({
  overlay,
  pageDur,
  showTiming,
  playheadTime,
  canMoveBack,
  canMoveForward,
  cutout,
  onTime,
  onColor,
  onSize,
  onRotate,
  onReorder,
  onRemove,
  onRemoveBackground,
  onRestoreOriginal,
}) {
  return (
    <div className="space-y-3">
      {overlay.file && (
        <div className="space-y-1">
          {overlay.original ? (
            <button
              type="button"
              className="btn w-full border border-gray-200 dark:border-gray-700 text-xs"
              onClick={onRestoreOriginal}
            >
              Restore background
            </button>
          ) : (
            <button
              type="button"
              disabled={Boolean(cutout)}
              className="btn w-full bg-violet-500 hover:bg-violet-600 text-white text-xs disabled:opacity-60"
              onClick={onRemoveBackground}
            >
              {cutout || 'Remove background'}
            </button>
          )}
          {cutout && (
            <p className="text-[11px] text-gray-400">
              The first time it downloads the model, which can take a minute. You can keep editing.
            </p>
          )}
        </div>
      )}
      {overlay.element?.recolor && <ColorPicker label="Color" value={overlay.color} onChange={onColor} />}
      {showTiming && (
        <div className="grid grid-cols-2 gap-2">
          {['start', 'end'].map((edge) => (
            <div key={`${overlay.id}-${edge}`}>
              <SecondsField
                label={edge === 'start' ? 'Appears (s)' : 'Disappears (s)'}
                min={0}
                max={pageDur}
                value={overlayRange(overlay, pageDur)[edge]}
                onCommit={(seconds) => onTime(edge, seconds)}
              />
              <button
                type="button"
                disabled={playheadTime === null}
                className={`mt-0.5 ${linkClass}`}
                onClick={() => onTime(edge, playheadTime)}
              >
                Use playhead
              </button>
            </div>
          ))}
        </div>
      )}
      <Range
        label={`Size ${Math.round(overlay.w * 100)}%`}
        min={OVERLAY_MIN_WIDTH}
        max={OVERLAY_MAX_WIDTH}
        step="0.01"
        value={overlay.w}
        onChange={(e) => onSize(Number(e.target.value))}
      />
      <Range
        label={`Rotation ${Math.round(overlay.rotation)}°`}
        min="-180"
        max="180"
        step="1"
        value={overlay.rotation}
        onChange={(e) => onRotate(Number(e.target.value))}
      />
      <div className="flex justify-between">
        <button type="button" className={linkClass} onClick={() => onRotate(0)}>
          Straighten
        </button>
        <button type="button" disabled={!canMoveBack} className={linkClass} onClick={() => onReorder(-1)}>
          Backward
        </button>
        <button type="button" disabled={!canMoveForward} className={linkClass} onClick={() => onReorder(1)}>
          Forward
        </button>
        <button type="button" className="text-xs text-red-500" onClick={onRemove}>
          Remove
        </button>
      </div>
    </div>
  );
}

export default OverlayControls;
