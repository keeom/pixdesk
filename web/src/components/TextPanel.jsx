import React, { useEffect, useMemo, useRef, useState } from 'react';
import ColorPicker from './ColorPicker';
import TextCanvas from './TextCanvas';
import { DEFAULT_TEXT, TEXT_FONTS, TEXT_PRESETS, loadTextFont, textFontFamily } from '../lib/textOverlay';

const STYLES = [
  ['bold', 'B', 'Bold', 'font-bold'],
  ['italic', 'I', 'Italic', 'italic'],
  ['underline', 'U', 'Underline', 'underline'],
  ['uppercase', 'AA', 'Uppercase', ''],
];
const ALIGNMENTS = [
  ['left', 'M4 6h16M4 12h10M4 18h13'],
  ['center', 'M4 6h16M7 12h10M5.5 18h13'],
  ['right', 'M4 6h16M10 12h10M7 18h13'],
];

function toggleClass(on) {
  return `h-7 min-w-7 px-1.5 rounded-md text-xs grid place-items-center border transition ${
    on
      ? 'border-violet-500 bg-violet-500/15 text-violet-700 dark:text-violet-300'
      : 'border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300'
  }`;
}

function Slider({ label, value, display, min, max, step, onChange }) {
  return (
    <label className="block text-xs text-gray-500">
      <span className="flex justify-between">
        <span>{label}</span>
        <span>{display}</span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-violet-500"
      />
    </label>
  );
}

/** Checkbox that reveals its settings when on. */
function Effect({ label, on, onToggle, children }) {
  return (
    <div className="space-y-1.5">
      <label className="flex items-center gap-2 text-xs text-gray-600 dark:text-gray-300">
        <input type="checkbox" className="form-checkbox" checked={on} onChange={(e) => onToggle(e.target.checked)} />
        {label}
      </label>
      {on && <div className="pl-6 space-y-1.5">{children}</div>}
    </div>
  );
}

function PresetTile({ preset, disabled, onAdd }) {
  const [text, setText] = useState(() => ({ ...DEFAULT_TEXT, ...preset.text }));
  useEffect(() => {
    let live = true;
    // A new object makes the canvas draw again with the loaded font.
    loadTextFont(text).then((loaded) => loaded && live && setText((t) => ({ ...t })));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => onAdd(preset)}
      title={preset.label}
      aria-label={`Add ${preset.label}`}
      className="h-12 rounded-lg bg-gray-700 p-1.5 border border-transparent hover:border-violet-400 disabled:opacity-50"
    >
      <TextCanvas text={text} pixelWidth={220} className="w-full h-full object-contain" />
    </button>
  );
}

function TextEditor({ text, fontSize, focusRequest, handledFocus, onChange, onFontSize }) {
  const inputRef = useRef(null);
  const [sizeDraft, setSizeDraft] = useState(null);

  useEffect(() => {
    // Only for new requests: selecting another text must not take the focus.
    if (focusRequest === handledFocus.current) return;
    handledFocus.current = focusRequest;
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [focusRequest, handledFocus]);

  function commitSize() {
    const size = Number(sizeDraft);
    if (sizeDraft !== null && size > 0) onFontSize(size);
    setSizeDraft(null);
  }

  return (
    <div className="space-y-2.5 pt-3 border-t border-gray-100 dark:border-gray-700/60">
      <textarea
        ref={inputRef}
        rows={3}
        value={text.content}
        aria-label="Text content"
        onChange={(e) => onChange({ content: e.target.value })}
        className="form-textarea w-full text-sm"
      />
      <div className="flex gap-2">
        <select
          value={text.fontId}
          aria-label="Font"
          onChange={(e) => onChange({ fontId: e.target.value })}
          className="form-select grow min-w-0 text-xs py-1"
          style={{ fontFamily: textFontFamily(text.fontId) }}
        >
          {TEXT_FONTS.map((font) => (
            <option key={font.id} value={font.id} style={{ fontFamily: font.family }}>
              {font.label}
            </option>
          ))}
        </select>
        <input
          type="number"
          min="1"
          step="1"
          aria-label="Font size"
          title="Font size in pixels (1080p video)"
          value={sizeDraft ?? Math.round(fontSize)}
          onChange={(e) => setSizeDraft(e.target.value)}
          onBlur={commitSize}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commitSize();
          }}
          className="form-input w-16 text-xs py-1 px-2"
        />
      </div>
      <div className="flex flex-wrap gap-1">
        {STYLES.map(([key, short, label, className]) => (
          <button
            key={key}
            type="button"
            title={label}
            aria-label={label}
            aria-pressed={text[key]}
            onClick={() => onChange({ [key]: !text[key] })}
            className={`${toggleClass(text[key])} ${className}`}
          >
            {short}
          </button>
        ))}
        <span className="w-1" />
        {ALIGNMENTS.map(([align, path]) => (
          <button
            key={align}
            type="button"
            title={`Align ${align}`}
            aria-label={`Align ${align}`}
            aria-pressed={text.align === align}
            onClick={() => onChange({ align })}
            className={toggleClass(text.align === align)}
          >
            <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d={path} />
            </svg>
          </button>
        ))}
      </div>
      <ColorPicker label="Text color" value={text.color} onChange={(color) => onChange({ color })} />

      <Effect label="Gradient" on={text.gradient} onToggle={(gradient) => onChange({ gradient })}>
        <ColorPicker label="Second color" value={text.color2} onChange={(color2) => onChange({ color2 })} />
      </Effect>
      <Effect
        label="Outline"
        on={text.strokeWidth > 0}
        onToggle={(on) => onChange({ strokeWidth: on ? 0.06 : 0 })}
      >
        <ColorPicker label="Outline color" value={text.strokeColor} onChange={(strokeColor) => onChange({ strokeColor })} />
        <Slider
          label="Thickness"
          display={`${Math.round(text.strokeWidth * 100)}%`}
          min={0.01}
          max={0.25}
          step={0.01}
          value={text.strokeWidth}
          onChange={(strokeWidth) => onChange({ strokeWidth })}
        />
      </Effect>
      <Effect label="Shadow / glow" on={text.shadow} onToggle={(shadow) => onChange({ shadow })}>
        <ColorPicker label="Shadow color" value={text.shadowColor} onChange={(shadowColor) => onChange({ shadowColor })} />
      </Effect>
      <Effect label="Background" on={text.background} onToggle={(background) => onChange({ background })}>
        <ColorPicker
          label="Background color"
          value={text.backgroundColor}
          onChange={(backgroundColor) => onChange({ backgroundColor })}
        />
        <Slider
          label="Opacity"
          display={`${Math.round(text.backgroundOpacity * 100)}%`}
          min={0.05}
          max={1}
          step={0.05}
          value={text.backgroundOpacity}
          onChange={(backgroundOpacity) => onChange({ backgroundOpacity })}
        />
      </Effect>

      <Slider
        label="Letter spacing"
        display={`${Math.round(text.letterSpacing * 100)}%`}
        min={-0.1}
        max={0.5}
        step={0.01}
        value={text.letterSpacing}
        onChange={(letterSpacing) => onChange({ letterSpacing })}
      />
      <Slider
        label="Line height"
        display={text.lineHeight.toFixed(1)}
        min={0.8}
        max={2.5}
        step={0.1}
        value={text.lineHeight}
        onChange={(lineHeight) => onChange({ lineHeight })}
      />
      <Slider
        label="Line length (when to wrap)"
        display={text.wrap.toFixed(0)}
        min={2}
        max={40}
        step={1}
        value={text.wrap}
        onChange={(wrap) => onChange({ wrap })}
      />
      <Slider
        label="Text opacity"
        display={`${Math.round(text.opacity * 100)}%`}
        min={0.05}
        max={1}
        step={0.05}
        value={text.opacity}
        onChange={(opacity) => onChange({ opacity })}
      />
    </div>
  );
}

function TextPanel({ targetPage, overlay, fontSize, focusRequest, onAdd, onChange, onFontSize }) {
  // Built once: the editor re-renders on every playback frame.
  const handledFocus = useRef(0);
  const onAddRef = useRef(onAdd);
  useEffect(() => {
    onAddRef.current = onAdd;
  });
  const presets = useMemo(
    () => (
      <div className="grid grid-cols-3 gap-1.5">
        {TEXT_PRESETS.map((preset) => (
          <PresetTile key={preset.id} preset={preset} disabled={!targetPage} onAdd={(p) => onAddRef.current(p)} />
        ))}
      </div>
    ),
    [targetPage],
  );

  return (
    <div className="space-y-3 pt-3">
      {!targetPage && (
        <p className="text-[11px] text-gray-400">Add a video or image page first, then place text on it.</p>
      )}
      {presets}
      {overlay ? (
        <TextEditor
          key={overlay.id}
          text={overlay.text}
          fontSize={fontSize}
          focusRequest={focusRequest}
          handledFocus={handledFocus}
          onChange={onChange}
          onFontSize={onFontSize}
        />
      ) : (
        targetPage && <p className="text-[11px] text-gray-400">Pick a style to add text, or select a text to edit it.</p>
      )}
    </div>
  );
}

export default TextPanel;
