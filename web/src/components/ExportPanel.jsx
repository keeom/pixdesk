import React, { useEffect, useRef, useState } from 'react';
import { EXPORT_QUALITIES } from '../lib/videoProject';

const FILE_TYPES = [
  { id: 'mp4', label: 'MP4', hint: 'Video with sound', videoOnly: true },
  { id: 'png', label: 'PNG', hint: 'Best quality image' },
  { id: 'jpg', label: 'JPG', hint: 'Small image file' },
];
const SCALES = [0.5, 1, 2];

/** Everything about a download in one place. `progress` is 0…1, or null when it is unknown. */
function ExportPanel({ pages, currentId, aspect, size, isThumbnail, isLocal, exporting, progress, status, error, onExport, onClose }) {
  const types = FILE_TYPES.filter((item) => !(isThumbnail && item.videoOnly));
  const [type, setType] = useState(types[0].id);
  const [resolution, setResolution] = useState('high');
  const [scale, setScale] = useState(1);
  const [quality, setQuality] = useState(92);
  const [transparent, setTransparent] = useState(false);
  /** 'all' | 'current' | 'some'; null follows the file type. */
  const [range, setRange] = useState(null);
  const [picked, setPicked] = useState(() => new Set([currentId]));
  /** Messages from before opening the panel do not belong here. */
  const [started, setStarted] = useState(false);
  const ref = useRef(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const outside = (e) => !e.target.closest?.('[data-export]') && closeRef.current();
    const escape = (e) => e.key === 'Escape' && closeRef.current();
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    ref.current.querySelector('select')?.focus();
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, []);

  const isVideo = type === 'mp4';
  const activeRange = range || (isVideo ? 'all' : 'current');
  const chosen = pages.filter(
    (page) => activeRange === 'all' || (activeRange === 'current' ? page.id === currentId : picked.has(page.id)),
  );

  const field =
    'form-select w-full rounded-lg border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 text-sm text-gray-800 dark:text-gray-100';
  const caption = 'block text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1';

  function start() {
    setStarted(true);
    onExport({ type, resolution, scale, quality: quality / 100, transparent, pageIds: chosen.map((page) => page.id) });
  }

  return (
    <div
      ref={ref}
      role="dialog"
      aria-label="Download"
      className="absolute right-0 top-full mt-2 w-80 max-w-[calc(100vw-1.5rem)] max-h-[calc(100dvh-5rem)] overflow-y-auto rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 shadow-lg p-4"
    >
      <fieldset disabled={exporting} className="space-y-3 min-w-0">
        <p className="text-sm font-semibold text-gray-800 dark:text-gray-100">Download</p>
        <label className="block">
          <span className={caption}>File type</span>
          <select className={field} value={type} onChange={(e) => setType(e.target.value)}>
            {types.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label} · {item.hint}
              </option>
            ))}
          </select>
        </label>

        {isVideo ? (
          <label className="block">
            <span className={caption}>Size and quality</span>
            <select className={field} value={resolution} onChange={(e) => setResolution(e.target.value)}>
              {EXPORT_QUALITIES.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.sizes[aspect]} · {item.label}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <label className="block">
            <span className={caption}>Size</span>
            <select className={field} value={scale} onChange={(e) => setScale(Number(e.target.value))}>
              {SCALES.map((value) => (
                <option key={value} value={value}>
                  {size.width * value}×{size.height * value} · {value}x
                </option>
              ))}
            </select>
          </label>
        )}

        {type === 'jpg' && (
          <label className="block">
            <span className={`${caption} flex justify-between`}>
              Quality <span className="font-normal tabular-nums">{quality}</span>
            </span>
            <input
              type="range"
              min={10}
              max={100}
              value={quality}
              onChange={(e) => setQuality(Number(e.target.value))}
              className="w-full accent-violet-500"
            />
          </label>
        )}

        {type === 'png' && (
          <label className="flex items-start gap-2 cursor-pointer">
            <input
              type="checkbox"
              className="form-checkbox mt-0.5"
              checked={transparent}
              onChange={(e) => setTransparent(e.target.checked)}
            />
            <span className="text-sm text-gray-800 dark:text-gray-100">
              Transparent background
              <span className="block text-[11px] text-gray-400">
                Removes the background color. Background images and videos stay.
              </span>
            </span>
          </label>
        )}

        {pages.length > 1 && (
          <div>
            <label className="block">
              <span className={caption}>Pages</span>
              <select className={field} value={activeRange} onChange={(e) => setRange(e.target.value)}>
                <option value="all">All pages ({pages.length})</option>
                <option value="current">
                  Current page ({pages.findIndex((page) => page.id === currentId) + 1})
                </option>
                <option value="some">Choose pages…</option>
              </select>
            </label>
            {activeRange === 'some' && (
              <div role="group" aria-label="Pages to download" className="mt-2 flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                {pages.map((page, index) => (
                  <button
                    key={page.id}
                    type="button"
                    title={page.name}
                    aria-label={`Page ${index + 1}`}
                    aria-pressed={picked.has(page.id)}
                    onClick={() =>
                      setPicked((prev) => {
                        const next = new Set(prev);
                        if (!next.delete(page.id)) next.add(page.id);
                        return next;
                      })
                    }
                    className={`min-w-8 h-8 px-1 rounded-md border text-xs ${
                      picked.has(page.id)
                        ? 'border-violet-500 bg-violet-500/15 text-violet-700 dark:text-violet-300'
                        : 'border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300'
                    }`}
                  >
                    {index + 1}
                  </button>
                ))}
              </div>
            )}
            {!isVideo && chosen.length > 1 && (
              <p className="mt-1 text-[11px] text-gray-400">You get a ZIP with {chosen.length} images.</p>
            )}
          </div>
        )}

        <button
          type="button"
          disabled={!chosen.length}
          onClick={start}
          className="btn w-full bg-violet-500 hover:bg-violet-600 text-white disabled:opacity-50"
        >
          {exporting ? 'Exporting…' : 'Download'}
        </button>
      </fieldset>

      {exporting && (
        <div
          role="progressbar"
          aria-label="Export"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progress === null ? undefined : Math.round(progress * 100)}
          className="mt-3 h-1.5 rounded-full bg-gray-200 dark:bg-gray-700 overflow-hidden"
        >
          <div
            className={`h-full rounded-full bg-violet-500 transition-[width] ${progress === null ? 'w-full animate-pulse' : ''}`}
            style={progress === null ? undefined : { width: `${progress * 100}%` }}
          />
        </div>
      )}
      {started && (error || status) && (
        <p aria-live="polite" className={`mt-2 text-xs break-words ${error ? 'text-red-500' : 'text-gray-500 dark:text-gray-400'}`}>
          {error || status}
        </p>
      )}
      {isVideo && !isLocal && (
        <p className="mt-2 text-[11px] text-gray-400">
          Videos are made on our server. We delete your files when it finishes and the video after a day.
        </p>
      )}
    </div>
  );
}

export default ExportPanel;
