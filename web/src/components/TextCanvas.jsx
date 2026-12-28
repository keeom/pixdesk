import React, { useLayoutEffect, useRef } from 'react';
import { drawText } from '../lib/textOverlay';

/** Text drawn exactly like in the exported video. */
function TextCanvas({ text, pixelWidth, className = '' }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    drawText(ref.current, text, pixelWidth);
  }, [text, pixelWidth]);
  return <canvas ref={ref} aria-hidden="true" className={className} />;
}

export default TextCanvas;
