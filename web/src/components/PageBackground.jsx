import React, { useRef } from 'react';
import ColorPicker from './ColorPicker';
import { IMAGE_ACCEPT, pageColor } from '../lib/videoProject';

const FITS = [
  ['cover', 'Fill'],
  ['contain', 'Show all'],
];

/** Color and image behind everything on a page. */
function PageBackground({ page, disabled, onColor, onFit, onImage, onRemoveImage }) {
  const inputRef = useRef(null);
  const button =
    'btn-xs border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200 hover:border-violet-400 disabled:opacity-50';
  return (
    <div className="space-y-2" data-testid="page-background">
      <p className="text-xs font-semibold text-gray-600 dark:text-gray-300">
        {page.kind === 'video' ? 'Color around the video' : 'Background'}
      </p>
      <ColorPicker label="Background color" value={pageColor(page)} onChange={onColor} />
      {page.kind !== 'video' && (
        <>
          <input
            ref={inputRef}
            type="file"
            accept={IMAGE_ACCEPT}
            aria-label="Background image"
            className="hidden"
            onChange={(e) => {
              const [file] = e.target.files;
              e.target.value = ''; // so the same file can be picked again
              if (file) onImage(file);
            }}
          />
          <div className="flex flex-wrap gap-2">
            <button type="button" className={button} disabled={disabled} onClick={() => inputRef.current.click()}>
              {page.kind === 'image' ? 'Replace image' : 'Background image'}
            </button>
            {page.kind === 'image' && (
              <button type="button" className={`${button} text-red-500`} disabled={disabled} onClick={onRemoveImage}>
                Remove image
              </button>
            )}
          </div>
          {page.kind === 'image' && (
            <div role="group" aria-label="Image size" className="grid grid-cols-2 gap-2">
              {FITS.map(([fit, label]) => {
                const pressed = (page.fit || 'contain') === fit;
                return (
                  <button
                    key={fit}
                    type="button"
                    aria-pressed={pressed}
                    onClick={() => onFit(fit)}
                    className={`text-xs rounded-lg border px-2 py-1.5 ${
                      pressed
                        ? 'border-violet-500 bg-violet-500/10 text-violet-700 dark:text-violet-300'
                        : 'border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}

export default PageBackground;
