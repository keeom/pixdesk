import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ELEMENT_CATEGORIES,
  ELEMENT_DRAG_TYPE,
  elementUrl,
  loadLibrary,
  searchElements,
} from '../lib/elements';

const PAGE_SIZE = 60;

/** Memoised: the editor re-renders on every drag and playback frame, and building the SVG URLs is costly. */
const ElementTile = memo(function ElementTile({ element, color, disabled, onAdd }) {
  return (
    <button
      type="button"
      disabled={disabled}
      draggable={!disabled}
      onDragStart={(e) => e.dataTransfer.setData(ELEMENT_DRAG_TYPE, element.id)}
      onClick={() => onAdd(element)}
      title={element.label}
      aria-label={`Add ${element.label}`}
      className="aspect-square rounded-lg p-1.5 bg-gray-100 dark:bg-gray-900/40 border border-transparent hover:border-violet-400 disabled:opacity-50"
    >
      <img
        src={elementUrl(element, color || '#000000')}
        alt=""
        draggable={false}
        loading="lazy"
        className="w-full h-full object-contain"
      />
    </button>
  );
});

function ElementsPanel({ targetPage, color, onAdd }) {
  // Stable callback, so the tiles only re-render when their element or colour changes.
  const onAddRef = useRef(onAdd);
  useEffect(() => {
    onAddRef.current = onAdd;
  });
  const add = useCallback((element) => onAddRef.current(element), []);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [library, setLibrary] = useState([]);
  const [loadState, setLoadState] = useState('loading');

  function load() {
    setLoadState('loading');
    loadLibrary()
      .then((entries) => {
        setLibrary(entries);
        setLoadState('ready');
      })
      .catch(() => setLoadState('error'));
  }
  useEffect(load, []);

  const results = useMemo(() => searchElements(library, query, category), [library, query, category]);
  const visible = results.slice(0, limit);

  return (
    <div className="space-y-2 pt-3">
      <input
        type="search"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setLimit(PAGE_SIZE);
        }}
        placeholder="Search: cuadro, México, youtube…"
        aria-label="Search elements"
        className="form-input w-full text-xs py-1.5"
      />
      <div className="flex flex-wrap gap-1">
        {ELEMENT_CATEGORIES.map(([key, label]) => (
          <button
            key={key}
            type="button"
            aria-pressed={category === key}
            onClick={() => {
              setCategory(key);
              setLimit(PAGE_SIZE);
            }}
            className={`rounded-full px-2 py-0.5 text-[11px] font-medium transition ${
              category === key
                ? 'bg-violet-500 text-white'
                : 'bg-gray-100 dark:bg-gray-900/40 text-gray-500 dark:text-gray-400'
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      {!targetPage && (
        <p className="text-[11px] text-gray-400">Add a video or image page first, then place elements on it.</p>
      )}
      <div className="max-h-60 overflow-y-auto" data-testid="elements-grid">
        <div className="grid grid-cols-5 gap-1.5">
          {visible.map((element) => (
            <ElementTile
              key={element.id}
              element={element}
              color={element.recolor ? color : null}
              disabled={!targetPage}
              onAdd={add}
            />
          ))}
        </div>
        {results.length > limit && (
          <button
            type="button"
            className="w-full py-2 text-[11px] text-violet-500"
            onClick={() => setLimit((n) => n + PAGE_SIZE)}
          >
            Show more ({results.length - limit})
          </button>
        )}
        {!results.length && loadState === 'ready' && (
          <p className="py-2 text-[11px] text-gray-400">Nothing found. Try another word, in Spanish or English.</p>
        )}
        {loadState === 'loading' && <p className="py-2 text-[11px] text-gray-400">Loading more elements…</p>}
        {loadState === 'error' && (
          <button type="button" className="py-2 text-[11px] text-red-500" onClick={load}>
            Could not load the other elements. Retry
          </button>
        )}
      </div>
      <p className="text-[10px] text-gray-400">Phosphor · Flag Icons · Circle Flags · Fluent Emoji (MIT) · SVG Logos (CC0). Logos are trademarks of their owners.</p>
    </div>
  );
}

export default ElementsPanel;
