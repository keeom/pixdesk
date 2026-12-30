import React, { useRef, useState } from 'react';
import { IMAGE_ACCEPT } from '../lib/videoProject';

const SOURCES = [
  { kind: 'video', label: 'Video', accept: 'video/*,.mkv', multiple: true, icon: 'M4 6h10v12H4zM14 10l6-3v10l-6-3z' },
  { kind: 'image', label: 'Image', accept: IMAGE_ACCEPT, multiple: true, icon: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15 9h.01' },
  { kind: 'music', label: 'Music', accept: 'audio/*,video/*', multiple: false, icon: 'M9 18V6l10-2v12M9 18a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zM19 16a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z' },
];

function SourceButton({ source, label, disabled, onFiles }) {
  const inputRef = useRef(null);
  return (
    <>
      <button
        type="button"
        disabled={disabled}
        onClick={() => inputRef.current?.click()}
        className="flex-1 flex flex-col items-center gap-1 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 px-1 py-2 text-xs text-gray-700 dark:text-gray-200 hover:border-violet-400 disabled:opacity-50 transition"
      >
        <svg
          viewBox="0 0 24 24"
          className="w-5 h-5 text-violet-500"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d={source.icon} />
        </svg>
        {label}
      </button>
      <input
        ref={inputRef}
        type="file"
        accept={source.accept}
        multiple={source.multiple}
        className="hidden"
        data-media={source.kind}
        onChange={(e) => {
          // Copy first: clearing the input empties its live FileList.
          const files = Array.from(e.target.files || []);
          e.target.value = '';
          if (files.length) onFiles(files);
        }}
      />
    </>
  );
}

function ClipdeskList({ clipdesk, disabled, onImport, onRefresh }) {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2 text-[11px] text-gray-400">
        <span className="truncate" title={clipdesk.outputHint}>
          {clipdesk.available
            ? clipdesk.outputHint
            : clipdesk.reason || 'Start Clipdesk on :8765 to import downloads.'}
        </span>
        <button
          type="button"
          className="text-violet-500 shrink-0 disabled:opacity-50"
          disabled={clipdesk.loading || disabled}
          onClick={onRefresh}
        >
          {clipdesk.loading ? 'Loading…' : 'Refresh'}
        </button>
      </div>
      {clipdesk.available && !clipdesk.files.length && (
        <p className="text-[11px] text-gray-400">No videos in the Clipdesk folder yet.</p>
      )}
      <div className="max-h-56 overflow-y-auto space-y-1">
        {clipdesk.files.map((file) => (
          <button
            key={file.name}
            type="button"
            disabled={disabled}
            onClick={() => onImport(file.name)}
            title={file.name}
            className="w-full text-left rounded-lg border border-gray-200 dark:border-gray-700 px-2 py-1.5 hover:border-violet-400 disabled:opacity-50"
          >
            <span className="block text-[11px] text-gray-800 dark:text-gray-100 truncate">{file.name}</span>
            <span className="block text-[10px] text-gray-400">{file.size_label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function MediaPanel({
  adding,
  hasMusic,
  imagesOnly,
  clipdesk,
  targetPage,
  imagesOnTop,
  onImagesOnTop,
  onAddFiles,
  onAddMusic,
  onAddBlank,
  onImportClipdesk,
  onRefreshClipdesk,
}) {
  const [dragging, setDragging] = useState(false);
  const busy = adding || Boolean(clipdesk?.importing);
  const sources = imagesOnly ? SOURCES.filter((source) => source.kind === 'image') : SOURCES;

  return (
    <div className="space-y-4">
      {targetPage && !imagesOnly && (
        <div>
          <p className="text-[11px] text-gray-500 dark:text-gray-400 mb-1">Place images</p>
          <div className="flex gap-1 rounded-lg bg-gray-100 dark:bg-gray-900/40 p-0.5">
            {[
              [false, 'As a new page'],
              [true, `On top of page ${targetPage}`],
            ].map(([value, label]) => (
              <button
                key={label}
                type="button"
                aria-pressed={imagesOnTop === value}
                onClick={() => onImagesOnTop(value)}
                className={`flex-1 rounded-md px-2 py-1 text-[11px] font-medium transition ${
                  imagesOnTop === value
                    ? 'bg-violet-500 text-white shadow-sm'
                    : 'text-gray-500 dark:text-gray-400'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      )}
      <div
        data-testid="media-drop"
        className={`rounded-xl border-2 border-dashed p-3 transition ${
          dragging
            ? 'border-violet-500 bg-violet-500/10'
            : 'border-gray-300 dark:border-gray-600 bg-gray-50 dark:bg-gray-900/40'
        }`}
        onDragOver={(e) => {
          e.preventDefault();
          if (!busy) setDragging(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) setDragging(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          const files = Array.from(e.dataTransfer.files || []);
          if (!busy && files.length) onAddFiles(files);
        }}
      >
        <p className="text-xs text-center text-gray-500 dark:text-gray-400 mb-2" aria-live="polite">
          {busy ? 'Adding media…' : 'Drop files here or choose'}
        </p>
        <div className="flex gap-2">
          {sources.map((source) => (
            <SourceButton
              key={source.kind}
              source={source}
              label={source.kind === 'music' && hasMusic ? 'Replace music' : source.label}
              disabled={busy}
              onFiles={source.kind === 'music' ? onAddMusic : onAddFiles}
            />
          ))}
        </div>
      </div>

      {!imagesOnly && (
        <>
          <button
            type="button"
            className="btn w-full border border-gray-200 dark:border-gray-700 text-xs hover:border-violet-400"
            onClick={onAddBlank}
          >
            + Blank page
          </button>
          {clipdesk && (
            <div>
              <p className="text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1">Your Clipdesk downloads</p>
              <ClipdeskList
                clipdesk={clipdesk}
                disabled={busy}
                onImport={onImportClipdesk}
                onRefresh={onRefreshClipdesk}
              />
            </div>
          )}
        </>
      )}
    </div>
  );
}

export default MediaPanel;
