import React from 'react';
import { ELEMENT_COLORS } from '../lib/elements';

function ColorPicker({ label, value, onChange }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap items-center gap-1.5">
      {ELEMENT_COLORS.map((color) => (
        <button
          key={color}
          type="button"
          aria-label={`${label} ${color}`}
          aria-pressed={value === color}
          onClick={() => onChange(color)}
          style={{ backgroundColor: color }}
          className={`w-5 h-5 rounded-full border ${
            value === color ? 'border-white ring-2 ring-violet-500' : 'border-gray-300 dark:border-gray-600'
          }`}
        />
      ))}
      <input
        type="color"
        aria-label={`Custom ${label.toLowerCase()}`}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-7 h-6 p-0 bg-transparent cursor-pointer"
      />
    </div>
  );
}

export default ColorPicker;
