import { THUMBNAIL_FONTS } from './thumbnailFonts';

/** Fonts for video text. `regular` / `bold` are the weights loaded in style.css. */
const REGULAR_WEIGHTS = { inter: 400, oswald: 500, montserrat: 600, poppins: 600, roboto: 600, playfair: 700 };
export const TEXT_FONTS = [
  ...THUMBNAIL_FONTS.map((font) => ({
    ...font,
    regular: REGULAR_WEIGHTS[font.id] || 400,
    bold: REGULAR_WEIGHTS[font.id] ? Number(font.weight) : 700,
  })),
  { id: 'pacifico', label: 'Pacifico', family: 'Pacifico, cursive', regular: 400, bold: 700 },
  { id: 'lobster', label: 'Lobster', family: 'Lobster, cursive', regular: 400, bold: 700 },
  { id: 'caveat', label: 'Caveat', family: 'Caveat, cursive', regular: 500, bold: 700 },
  { id: 'marker', label: 'Permanent Marker', family: '"Permanent Marker", cursive', regular: 400, bold: 700 },
  { id: 'courier', label: 'Courier Prime', family: '"Courier Prime", monospace', regular: 400, bold: 700 },
];

/** Lengths are relative to the font size (1 = one em). */
export const DEFAULT_TEXT = {
  content: 'Your text',
  fontId: 'inter',
  bold: true,
  italic: false,
  underline: false,
  uppercase: false,
  align: 'center',
  color: '#ffffff',
  gradient: false,
  color2: '#8b5cf6',
  strokeWidth: 0,
  strokeColor: '#000000',
  shadow: false,
  shadowColor: '#000000',
  background: false,
  backgroundColor: '#000000',
  backgroundOpacity: 0.7,
  letterSpacing: 0,
  lineHeight: 1.2,
  wrap: 14,
  opacity: 1,
};

/** `size` is the font size as a fraction of the width of a landscape video. */
export const TEXT_PRESETS = [
  { id: 'heading', label: 'Heading', size: 0.07, text: { content: 'Heading' } },
  { id: 'subheading', label: 'Subheading', size: 0.045, text: { content: 'Subheading', bold: false } },
  { id: 'body', label: 'Body text', size: 0.03, text: { content: 'Body text', bold: false } },
  {
    id: 'subtitle',
    label: 'Subtitle',
    size: 0.035,
    text: { content: 'Subtitle', background: true, backgroundOpacity: 0.75 },
  },
  {
    id: 'impact',
    label: 'Outline',
    size: 0.08,
    text: { content: 'Outline', fontId: 'anton', bold: false, uppercase: true, strokeWidth: 0.08 },
  },
  {
    id: 'comic',
    label: 'Comic',
    size: 0.08,
    text: { content: 'Wow!', fontId: 'bangers', bold: false, color: '#facc15', strokeWidth: 0.07, shadow: true },
  },
  {
    id: 'neon',
    label: 'Neon',
    size: 0.07,
    text: { content: 'Neon', fontId: 'pacifico', bold: false, color: '#fdf4ff', shadow: true, shadowColor: '#e879f9' },
  },
  {
    id: 'gradient',
    label: 'Gradient',
    size: 0.075,
    text: { content: 'Gradient', fontId: 'poppins', gradient: true, color: '#f472b6', color2: '#8b5cf6' },
  },
  {
    id: 'label',
    label: 'Label',
    size: 0.045,
    text: {
      content: 'Label',
      fontId: 'montserrat',
      uppercase: true,
      color: '#111827',
      background: true,
      backgroundColor: '#facc15',
      backgroundOpacity: 1,
    },
  },
];

/** Layout happens at this font size; drawing scales it. */
const EM = 100;
const MAX_SIDE = 4096;

export function textFontFamily(fontId) {
  return (TEXT_FONTS.find((font) => font.id === fontId) || TEXT_FONTS[0]).family;
}

function cssFont(text) {
  const font = TEXT_FONTS.find((f) => f.id === text.fontId) || TEXT_FONTS[0];
  return `${text.italic ? 'italic ' : ''}${text.bold ? font.bold : font.regular} ${EM}px ${font.family}`;
}

function displayText(text) {
  return text.uppercase ? text.content.toLocaleUpperCase() : text.content;
}

function applyFont(ctx, text) {
  ctx.font = cssFont(text);
  if ('letterSpacing' in ctx) ctx.letterSpacing = `${text.letterSpacing * EM}px`;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
}

/** Resolves to true if the font had to be fetched, so the text must be measured again. */
export async function loadTextFont(text) {
  if (!document.fonts?.load) return false;
  const sample = displayText(text) || 'A';
  if (document.fonts.check(cssFont(text), sample)) return false;
  try {
    await document.fonts.load(cssFont(text), sample);
    return true;
  } catch {
    return false; // offline: the fallback font is used in the preview and in the export
  }
}

let measureCtx = null;

/** Lines, positions and box size in layout units (EM = one font size). */
export function layoutText(text) {
  if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d');
  const ctx = measureCtx;
  applyFont(ctx, text);
  const measure = (value) => ctx.measureText(value).width;

  const maxWidth = text.wrap * EM;
  const lines = [];
  for (const paragraph of displayText(text).split('\n')) {
    let line = '';
    for (const word of paragraph.split(' ')) {
      const candidate = line ? `${line} ${word}` : word;
      if (line && measure(candidate) > maxWidth) {
        lines.push(line);
        line = word;
      } else {
        line = candidate;
      }
    }
    lines.push(line);
  }

  const { fontBoundingBoxAscent: ascent = 0.9 * EM, fontBoundingBoxDescent: descent = 0.25 * EM } =
    ctx.measureText('Mg');
  const lineHeight = text.lineHeight * EM;
  // Room for whatever is drawn outside the letters.
  const padding =
    0.1 * EM + text.strokeWidth * EM + (text.shadow ? 0.25 * EM : 0) + (text.background ? 0.15 * EM : 0);
  // Tall fonts can stick out of a tight line height.
  const overflow = Math.max(0, (ascent + descent - lineHeight) / 2);
  const widths = lines.map(measure);
  const textWidth = Math.max(0.3 * EM, ...widths);
  const width = textWidth + padding * 2;
  const free = { left: 0, center: 0.5, right: 1 }[text.align] ?? 0.5;

  return {
    width,
    height: lines.length * lineHeight + (padding + overflow) * 2,
    lines: lines.map((value, i) => ({
      value,
      width: widths[i],
      x: padding + (textWidth - widths[i]) * free,
      y: padding + overflow + i * lineHeight + (lineHeight + ascent - descent) / 2,
    })),
  };
}

function drawLines(ctx, text, layout, method) {
  for (const { value, width, x, y } of layout.lines) {
    ctx[`${method}Text`](value, x, y);
    if (text.underline && value) ctx[`${method}Rect`](x, y + 0.1 * EM, width, 0.06 * EM);
  }
}

/** Draw the text on `canvas`, `pixelWidth` wide. Used by the preview and by the export. */
export function drawText(canvas, text, pixelWidth) {
  const layout = layoutText(text);
  const scale = Math.min(pixelWidth / layout.width, MAX_SIDE / layout.width, MAX_SIDE / layout.height);
  canvas.width = Math.max(1, Math.round(layout.width * scale));
  canvas.height = Math.max(1, Math.round(layout.height * scale));
  const ctx = canvas.getContext('2d');
  ctx.scale(canvas.width / layout.width, canvas.height / layout.height);

  if (text.background) {
    ctx.globalAlpha = text.backgroundOpacity;
    ctx.fillStyle = text.backgroundColor;
    ctx.beginPath();
    ctx.roundRect(0, 0, layout.width, layout.height, 0.2 * EM);
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  applyFont(ctx, text);
  if (text.shadow) {
    // Shadow values ignore the canvas transform.
    ctx.shadowColor = text.shadowColor;
    ctx.shadowBlur = 0.18 * EM * scale;
    ctx.shadowOffsetY = 0.04 * EM * scale;
  }
  if (text.strokeWidth > 0) {
    ctx.lineJoin = 'round';
    ctx.lineWidth = text.strokeWidth * EM * 2; // half of it is hidden behind the letters
    ctx.strokeStyle = text.strokeColor;
    drawLines(ctx, text, layout, 'stroke');
    ctx.shadowColor = 'transparent';
  }
  if (text.gradient) {
    const gradient = ctx.createLinearGradient(0, 0, layout.width, layout.height);
    gradient.addColorStop(0, text.color);
    gradient.addColorStop(1, text.color2);
    ctx.fillStyle = gradient;
  } else {
    ctx.fillStyle = text.color;
  }
  drawLines(ctx, text, layout, 'fill');

  if (text.opacity < 1) {
    // Fade the finished drawing, so overlapping parts do not show through.
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.shadowColor = 'transparent';
    ctx.globalCompositeOperation = 'destination-in';
    ctx.fillStyle = `rgba(0,0,0,${text.opacity})`;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
}

export async function rasterizeText(text, targetWidth) {
  await loadTextFont(text);
  const canvas = document.createElement('canvas');
  drawText(canvas, text, targetWidth);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('Could not draw text');
  return new File([blob], 'text.png', { type: 'image/png' });
}
