import React from 'react';

function VolumeSlider({ label, value, onChange }) {
  return (
    <label className="block text-xs text-gray-500 dark:text-gray-400">
      <span className="flex justify-between mb-1">
        <span>{label}</span>
        <span>{Math.round(value * 100)}%</span>
      </span>
      <input
        type="range"
        min="0"
        max="2"
        step="0.05"
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-violet-500"
      />
    </label>
  );
}

export default VolumeSlider;
