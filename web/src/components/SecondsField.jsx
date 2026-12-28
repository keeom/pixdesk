import React, { useState } from 'react';

/** Commits on blur/Enter so the field can be cleared while typing. */
function SecondsField({ label, value, min, max, onCommit }) {
  const [draft, setDraft] = useState(null);
  function commit() {
    const seconds = Number(draft);
    if (draft !== null && draft.trim() !== '' && Number.isFinite(seconds)) {
      onCommit(Math.min(max, Math.max(min, seconds)));
    }
    setDraft(null);
  }
  return (
    <label className="block text-xs text-gray-500">
      {label}
      <input
        type="number"
        min={min}
        max={max}
        step="0.1"
        value={draft ?? Number(value.toFixed(2))}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit();
        }}
        className="mt-1 form-input w-full"
      />
    </label>
  );
}

export default SecondsField;
