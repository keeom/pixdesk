import React, { useRef } from 'react';
import { formatTime, musicClipDuration } from '../lib/videoProject';
import VolumeSlider from './VolumeSlider';

function NumberField({ label, value, max, onChange }) {
  return (
    <label className="block text-xs text-gray-500">
      {label}
      <input
        type="number"
        min="0"
        max={max}
        step="0.1"
        value={Number(value.toFixed(2))}
        onChange={(e) => onChange(Number(e.target.value) || 0)}
        className="mt-1 form-input w-full"
      />
    </label>
  );
}

function MusicPanel({ music, disabled, onAdd, onChange, onRemove }) {
  const inputRef = useRef(null);
  const picker = (
    <>
      <button
        type="button"
        disabled={disabled}
        onClick={() => inputRef.current?.click()}
        className="btn w-full border border-gray-200 dark:border-gray-700 text-xs hover:border-violet-400 disabled:opacity-50"
      >
        {music ? 'Replace music' : '+ Add background music'}
      </button>
      <input
        ref={inputRef}
        type="file"
        accept="audio/*,video/*"
        className="hidden"
        data-media="music"
        onChange={(e) => {
          const files = Array.from(e.target.files || []);
          e.target.value = '';
          if (files.length) onAdd(files);
        }}
      />
    </>
  );
  if (!music) return picker;

  const trimIn = music.trimIn || 0;
  const trimOut = music.trimOut ?? music.duration;
  return (
    <div className="space-y-3">
      <p className="text-xs text-gray-600 dark:text-gray-300 truncate" title={music.name}>
        {music.name}
      </p>
      {picker}
      <VolumeSlider label="Volume" value={music.volume} onChange={(volume) => onChange({ volume })} />
      <div className="grid grid-cols-2 gap-2">
        <NumberField
          label="Cut start (s)"
          value={trimIn}
          max={music.duration}
          onChange={(value) => {
            const next = Math.min(Math.max(0, value), music.duration - 0.1);
            onChange({ trimIn: next, trimOut: Math.min(Math.max(next + 0.1, trimOut), music.duration) });
          }}
        />
        <NumberField
          label="Cut end (s)"
          value={trimOut}
          max={music.duration}
          onChange={(value) => {
            const next = Math.max(0.1, Math.min(music.duration, value));
            onChange({ trimOut: next, trimIn: Math.max(0, Math.min(trimIn, next - 0.1)) });
          }}
        />
      </div>
      <NumberField
        label="Starts in the video at (s)"
        value={music.offset || 0}
        onChange={(value) => onChange({ offset: Math.max(0, value) })}
      />
      <p className="text-[11px] text-gray-400">
        Plays {formatTime(musicClipDuration(music))} of {formatTime(music.duration)}. To fade it in or out, click the
        music layer in the timeline and drag the points.
      </p>
      <button type="button" className="text-xs text-red-500" onClick={onRemove}>
        Remove music
      </button>
    </div>
  );
}

export default MusicPanel;
