import { elementUrl } from './elements';
import { DEFAULT_TEXT, layoutText } from './textOverlay';

export const ASPECTS = {
  '16:9': { label: '16:9 Landscape', width: 1920, height: 1080, className: 'aspect-video' },
  '9:16': { label: '9:16 Shorts', width: 1080, height: 1920, className: 'aspect-[9/16]' },
};

export const EXPORT_QUALITIES = [
  {
    id: 'high',
    label: 'High',
    hint: '1080p · best quality',
    sizes: { '16:9': '1920×1080', '9:16': '1080×1920' },
  },
  {
    id: 'medium',
    label: 'Medium',
    hint: '720p · balanced',
    sizes: { '16:9': '1280×720', '9:16': '720×1280' },
  },
  {
    id: 'low',
    label: 'Low',
    hint: '480p · faster / smaller',
    sizes: { '16:9': '854×480', '9:16': '480×854' },
  },
];

/** Formats that both the browser preview and the server export (sharp) can decode. */
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/avif'];
export const IMAGE_ACCEPT = IMAGE_TYPES.join(',');
/** Drag-and-drop payload type for pages of the timeline. */
export const PAGE_DRAG_TYPE = 'application/x-pixdesk-page';
export const IMAGE_DEFAULT_DURATION = 5;
export const IMAGE_MAX_DURATION = 300;

const VIDEO_EXTENSIONS = /\.(mp4|m4v|mov|webm|mkv)$/i;

/** 'video' | 'image' | 'audio' | null (unsupported) */
export function mediaKind(file) {
  if (IMAGE_TYPES.includes(file.type)) return 'image';
  if (file.type.startsWith('video/')) return 'video';
  if (file.type.startsWith('audio/')) return 'audio';
  // Some browsers report no type for containers such as .mkv.
  if (!file.type && VIDEO_EXTENSIONS.test(file.name)) return 'video';
  return null;
}

export function uid(prefix = 'id') {
  return `${prefix}-${Math.random().toString(36).slice(2, 9)}`;
}

export function formatTime(seconds) {
  const s = Math.max(0, Number(seconds) || 0);
  const m = Math.floor(s / 60);
  const rem = s - m * 60;
  return `${m}:${rem.toFixed(1).padStart(4, '0')}`;
}

export function pageDuration(page) {
  const start = Math.max(0, Number(page.trimIn) || 0);
  const end = Math.min(Number(page.duration) || start, Number(page.trimOut) || start);
  return Math.max(0.1, end - start);
}

export function totalDuration(pages) {
  return pages.reduce((sum, page) => sum + pageDuration(page), 0);
}

export function pageAtTime(pages, time) {
  let cursor = 0;
  for (let i = 0; i < pages.length; i += 1) {
    const dur = pageDuration(pages[i]);
    if (time < cursor + dur) {
      return { index: i, page: pages[i], localTime: time - cursor, start: cursor, duration: dur };
    }
    cursor += dur;
  }
  if (!pages.length) return null;
  const last = pages.length - 1;
  const dur = pageDuration(pages[last]);
  return { index: last, page: pages[last], localTime: dur, start: cursor - dur, duration: dur };
}

export function readMediaDuration(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const isAudio = file.type.startsWith('audio/');
    const el = document.createElement(isAudio ? 'audio' : 'video');
    el.preload = 'metadata';
    el.onloadedmetadata = () => {
      const duration = Number(el.duration) || 0;
      URL.revokeObjectURL(url);
      if (!duration || !Number.isFinite(duration)) reject(new Error('Could not read duration'));
      else resolve(duration);
    };
    el.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not load media'));
    };
    el.src = url;
  });
}

/** Grab a small JPEG poster from a video object URL at `atTime` seconds. */
export function captureVideoFrame(url, atTime = 0.15) {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    video.preload = 'auto';
    video.muted = true;
    video.playsInline = true;
    let settled = false;

    const fail = (err) => {
      if (settled) return;
      settled = true;
      video.removeAttribute('src');
      video.load();
      reject(err instanceof Error ? err : new Error('Could not capture frame'));
    };

    const finish = (posterUrl) => {
      if (settled) return;
      settled = true;
      video.removeAttribute('src');
      video.load();
      resolve(posterUrl);
    };

    video.onerror = () => fail(new Error('Could not load video for thumbnail'));
    video.onloadeddata = () => {
      const dur = Number(video.duration) || 1;
      const t = Math.min(Math.max(0.05, Number(atTime) || 0.15), Math.max(0.05, dur - 0.05));
      try {
        video.currentTime = t;
      } catch (err) {
        fail(err);
      }
    };
    video.onseeked = () => {
      try {
        const w = video.videoWidth || 320;
        const h = video.videoHeight || 180;
        if (!w || !h) {
          fail(new Error('Empty video frame'));
          return;
        }
        const maxW = 320;
        const scale = Math.min(1, maxW / w);
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(w * scale));
        canvas.height = Math.max(1, Math.round(h * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          fail(new Error('No canvas'));
          return;
        }
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(
          (blob) => {
            if (!blob) {
              fail(new Error('Could not encode thumbnail'));
              return;
            }
            finish(URL.createObjectURL(blob));
          },
          'image/jpeg',
          0.72,
        );
      } catch (err) {
        fail(err);
      }
    };
    video.src = url;
  });
}

async function loadImage(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    if (!img.naturalWidth || !img.naturalHeight) throw new Error('Empty image');
    return { url, width: img.naturalWidth, height: img.naturalHeight };
  } catch {
    URL.revokeObjectURL(url);
    throw new Error('Could not read image');
  }
}

export const OVERLAY_MIN_WIDTH = 0.03;
export const OVERLAY_MAX_WIDTH = 2;

/** Overlay height as a fraction of the canvas height. */
export function overlayHeight(overlay, canvasRatio) {
  return overlay.w * overlay.ratio * canvasRatio;
}

/** Keep the size in range and the centre inside the canvas, so it can always be grabbed. */
export function clampOverlay(overlay, canvasRatio) {
  const w = Math.min(OVERLAY_MAX_WIDTH, Math.max(OVERLAY_MIN_WIDTH, overlay.w));
  const h = overlayHeight({ ...overlay, w }, canvasRatio);
  return {
    ...overlay,
    w,
    x: Math.min(1 - w / 2, Math.max(-w / 2, overlay.x)),
    y: Math.min(1 - h / 2, Math.max(-h / 2, overlay.y)),
  };
}

/** Copy with its own id and object URL, so removing one does not break the other. */
export function cloneOverlay(overlay) {
  return {
    ...overlay,
    id: uid('overlay'),
    url: overlay.file ? URL.createObjectURL(overlay.file) : overlay.url,
  };
}

/** Copy of a page with its own ids and object URLs. Videos need a new poster. */
export function clonePage(page) {
  const url = page.file ? URL.createObjectURL(page.file) : null;
  return {
    ...page,
    id: uid('page'),
    url,
    posterUrl: page.kind === 'image' ? url : null,
    overlays: page.overlays.map(cloneOverlay),
  };
}

/** Position and width after resizing to `width` without moving the centre. */
export function scaleAroundCenter(overlay, width, canvasRatio) {
  const w = Math.min(OVERLAY_MAX_WIDTH, Math.max(OVERLAY_MIN_WIDTH, width));
  const dw = w - overlay.w;
  return {
    w,
    x: overlay.x - dw / 2,
    y: overlay.y - (dw * overlay.ratio * canvasRatio) / 2,
  };
}

/**
 * Image placed on top of a page. x, y (top-left) and w are fractions of the
 * canvas; ratio is the image's height / width. canvasRatio is width / height.
 * rotation is in degrees, clockwise around the centre. start / end are seconds
 * from the start of the page; end = null means until the page ends.
 */
export async function makeOverlayFromFile(file, canvasRatio) {
  const { url, width, height } = await loadImage(file);
  return createOverlay({ name: file.name, file, url, ratio: height / width }, canvasRatio);
}

/** Shape, icon or emoji. It has no file: it is drawn at its final size on export. */
export function makeOverlayFromElement(element, color, canvasRatio) {
  return createOverlay(
    {
      name: element.label,
      element,
      color,
      url: elementUrl(element, color),
      ratio: element.height / element.width,
    },
    canvasRatio,
  );
}

/** Layout units per font size, see textOverlay.js */
const TEXT_UNITS = 100;
const DEFAULT_TEXT_WIDTH = 0.85;

/** Font size as a fraction of the canvas width. */
export function textFontSize(overlay) {
  return (overlay.w / overlay.textWidth) * TEXT_UNITS;
}

/** Overlay width that gives a font size (fraction of the canvas width). */
export function textOverlayWidth(overlay, fontSize) {
  return (fontSize * overlay.textWidth) / TEXT_UNITS;
}

/** Apply text changes and measure again, keeping the font size and the centre. */
export function updateTextOverlay(overlay, patch, canvasRatio) {
  const text = { ...overlay.text, ...patch };
  const { width, height } = layoutText(text);
  const w = (overlay.w * width) / overlay.textWidth;
  const ratio = height / width;
  const next = {
    ...overlay,
    name: text.content.trim().slice(0, 40) || 'Text',
    text,
    textWidth: width,
    ratio,
    w,
    x: overlay.x + (overlay.w - w) / 2,
    y: overlay.y + (overlayHeight(overlay, canvasRatio) - w * ratio * canvasRatio) / 2,
  };
  return clampOverlay(next, canvasRatio);
}

export function makeOverlayFromText(preset, canvasRatio) {
  // Portrait videos are narrower, so the same text needs a larger share of the width.
  const fontSize = canvasRatio < 1 ? preset.size * 1.6 : preset.size;
  const text = { ...DEFAULT_TEXT, ...preset.text, wrap: Math.max(4, Math.round(DEFAULT_TEXT_WIDTH / fontSize)) };
  const { width, height } = layoutText(text);
  const overlay = createOverlay({ name: text.content, text, textWidth: width, ratio: height / width }, canvasRatio);
  return { ...overlay, ...scaleAroundCenter(overlay, textOverlayWidth(overlay, fontSize), canvasRatio) };
}

function createOverlay(source, canvasRatio) {
  const { ratio } = source;
  const w = Math.max(OVERLAY_MIN_WIDTH, Math.min(0.4, 0.4 / (ratio * canvasRatio)));
  const h = w * ratio * canvasRatio;
  return {
    id: uid('overlay'),
    ...source,
    w,
    x: (1 - w) / 2,
    y: (1 - h) / 2,
    rotation: 0,
    start: 0,
    end: null,
  };
}

export const OVERLAY_MIN_DURATION = 0.1;

/** Seconds the overlay is shown, limited to the current length of its page. */
export function overlayRange(overlay, pageDur) {
  const start = Math.min(Math.max(0, overlay.start), Math.max(0, pageDur - OVERLAY_MIN_DURATION));
  const end = overlay.end === null ? pageDur : Math.min(pageDur, overlay.end);
  return { start, end: Math.max(start + OVERLAY_MIN_DURATION, end) };
}

export function overlayVisibleAt(overlay, localTime, pageDur) {
  const { start, end } = overlayRange(overlay, pageDur);
  return localTime >= start && (localTime < end || end >= pageDur);
}

/** Degrees in (-180, 180]. */
export function normalizeRotation(degrees) {
  const d = ((degrees % 360) + 360) % 360;
  return d > 180 ? d - 360 : d;
}

/** Second at which a page starts on the timeline. */
export function pageStart(pages, id) {
  const index = pages.findIndex((page) => page.id === id);
  return totalDuration(pages.slice(0, Math.max(0, index)));
}

/** Whether white text would be hard to read on this `#rrggbb` color. */
export function isLightColor(color) {
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16));
  return 0.299 * r + 0.587 * g + 0.114 * b > 170;
}

/** Images and plain colours have no length of their own: trimOut is how long they show. */
export function isStill(page) {
  return page.kind !== 'video';
}

/** What is behind the image or video of a page, `#rrggbb`. */
export function pageColor(page) {
  return page.color || '#000000';
}

/** Changes that put an image behind the items of a page, or take it away. Free the old URLs after. */
export async function imageBackground(file) {
  const { url } = await loadImage(file);
  return { kind: 'image', name: file.name, file, url, posterUrl: url, fit: 'cover' };
}

export function plainBackground(page) {
  return { kind: 'color', name: 'Blank page', color: page.color || '#ffffff', file: null, url: null, posterUrl: null };
}

/** Second of the page at which most of its items are visible: the best one for a single picture. */
export function fullestMoment(page) {
  const pageDur = pageDuration(page);
  const visible = (time) => page.overlays.filter((o) => overlayVisibleAt(o, time, pageDur)).length;
  return page.overlays
    .map((o) => overlayRange(o, pageDur).start)
    .sort((a, b) => a - b)
    .reduce((best, time) => (visible(time) > visible(best) ? time : best), 0);
}

export function makeColorPage(color) {
  return {
    id: uid('page'),
    kind: 'color',
    name: 'Blank page',
    color,
    file: null,
    url: null,
    posterUrl: null,
    duration: IMAGE_MAX_DURATION,
    trimIn: 0,
    trimOut: IMAGE_DEFAULT_DURATION,
    volume: 1,
    overlays: [],
  };
}

/** Still image page: `duration` is only the upper limit; trimOut is how long it shows. */
export async function makeImagePageFromFile(file) {
  const { url } = await loadImage(file);
  return {
    id: uid('page'),
    kind: 'image',
    name: file.name,
    file,
    url,
    posterUrl: url,
    duration: IMAGE_MAX_DURATION,
    trimIn: 0,
    trimOut: IMAGE_DEFAULT_DURATION,
    volume: 1,
    overlays: [],
  };
}

export async function makePageFromFile(file) {
  const duration = await readMediaDuration(file);
  const url = URL.createObjectURL(file);
  let posterUrl = null;
  try {
    posterUrl = await captureVideoFrame(url, Math.min(0.25, Math.max(0.05, duration * 0.02)));
  } catch {
    posterUrl = null;
  }
  return {
    id: uid('page'),
    kind: 'video',
    name: file.name,
    file,
    url,
    posterUrl,
    duration,
    trimIn: 0,
    trimOut: duration,
    volume: 1,
    overlays: [],
  };
}

export async function makeMusicFromFile(file) {
  const duration = await readMediaDuration(file);
  const url = URL.createObjectURL(file);
  return {
    id: uid('music'),
    name: file.name,
    file,
    url,
    duration,
    trimIn: 0,
    trimOut: duration,
    /** Where the music clip starts on the project timeline (seconds). */
    offset: 0,
    /** Overall music gain (multiplies the envelope). */
    volume: 0.35,
    /**
     * Envelope shape along the clip (t = 0…clipDuration).
     * Defaults to 1 so Base volume alone sets the level; drag points to automate.
     */
    volumeKeyframes: defaultVolumeKeyframes(duration, 1),
  };
}

export function musicClipDuration(music) {
  if (!music) return 0;
  const start = Math.max(0, Number(music.trimIn) || 0);
  const end = Math.min(Number(music.duration) || start, Number(music.trimOut) || start);
  return Math.max(0.1, end - start);
}

export function defaultVolumeKeyframes(clipDuration, volume = 0.35) {
  const dur = Math.max(0.1, Number(clipDuration) || 0.1);
  const v = clampVolume(volume);
  return [
    { id: uid('vk'), t: 0, volume: v },
    { id: uid('vk'), t: dur, volume: v },
  ];
}

export function clampVolume(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 1;
  return Math.min(2, Math.max(0, n));
}

export function normalizeVolumeKeyframes(keyframes, clipDuration, fallbackVolume = 0.35) {
  const dur = Math.max(0.1, Number(clipDuration) || 0.1);
  let points = Array.isArray(keyframes) ? keyframes.map((k) => ({ ...k })) : [];
  points = points
    .map((k) => ({
      id: k.id || uid('vk'),
      t: Math.min(dur, Math.max(0, Number(k.t) || 0)),
      volume: clampVolume(k.volume),
    }))
    .sort((a, b) => a.t - b.t);

  if (!points.length) return defaultVolumeKeyframes(dur, fallbackVolume);
  if (points[0].t > 0.001) points.unshift({ id: uid('vk'), t: 0, volume: points[0].volume });
  const last = points[points.length - 1];
  if (last.t < dur - 0.001) points.push({ id: uid('vk'), t: dur, volume: last.volume });
  // Deduplicate same-time points (keep last)
  const byT = new Map();
  for (const p of points) byT.set(Number(p.t.toFixed(3)), p);
  return [...byT.values()].sort((a, b) => a.t - b.t);
}

/**
 * Envelope value at local clip time (0…clipDuration), before base gain.
 * IMPORTANT: clipDuration must be the real music clip length — not localTime.
 */
export function volumeAtLocalTime(keyframes, localTime, clipDuration, fallbackEnvelope = 1) {
  const dur = Math.max(0.1, Number(clipDuration) || 0.1);
  const points = normalizeVolumeKeyframes(keyframes, dur, fallbackEnvelope);
  const t = Math.min(dur, Math.max(0, Number(localTime) || 0));
  if (t <= points[0].t) return points[0].volume;
  const last = points[points.length - 1];
  if (t >= last.t) return last.volume;
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i];
    const b = points[i + 1];
    if (t >= a.t && t <= b.t) {
      const span = Math.max(0.0001, b.t - a.t);
      const u = (t - a.t) / span;
      return a.volume + (b.volume - a.volume) * u;
    }
  }
  return fallbackEnvelope;
}

/** The music that is left when a video starts at `time` of the project (null if it already ended). */
export function musicFrom(music, time) {
  const offset = Number(music.offset) || 0;
  const cut = time - offset;
  if (cut <= 0) return { ...music, offset: -cut };
  const clipDur = musicClipDuration(music);
  if (clipDur - cut < 0.1) return null;
  const level = volumeAtLocalTime(music.volumeKeyframes, cut, clipDur, 1);
  const later = normalizeVolumeKeyframes(music.volumeKeyframes, clipDur, 1).filter((k) => k.t > cut);
  return {
    ...music,
    offset: 0,
    trimIn: (Number(music.trimIn) || 0) + cut,
    volumeKeyframes: [{ id: uid('vk'), t: 0, volume: level }, ...later.map((k) => ({ ...k, t: k.t - cut }))],
  };
}

/** Final music level = base volume × envelope. */
export function musicGainAt(music, localTime) {
  if (!music) return 0;
  const clipDur = musicClipDuration(music);
  const env = volumeAtLocalTime(music.volumeKeyframes, localTime, clipDur, 1);
  return clampVolume(clampVolume(music.volume ?? 1) * env);
}

/** Build ffmpeg volume expression (time t starts at 0 after atrim). */
export function ffmpegVolumeExpression(keyframes, clipDuration, fallbackVolume = 0.35) {
  const points = normalizeVolumeKeyframes(keyframes, clipDuration, fallbackVolume);
  if (points.length === 1) return String(points[0].volume);
  // Nest from the end: if(lt(t,t1), lerp0, if(lt(t,t2), lerp1, …))
  let expr = String(Number(points[points.length - 1].volume.toFixed(4)));
  for (let i = points.length - 2; i >= 0; i -= 1) {
    const a = points[i];
    const b = points[i + 1];
    const span = Math.max(0.0001, b.t - a.t);
    const av = Number(a.volume.toFixed(4));
    const bv = Number(b.volume.toFixed(4));
    const at = Number(a.t.toFixed(4));
    const bt = Number(b.t.toFixed(4));
    const lerp = `${av}+(${bv}-${av})*(t-${at})/${span}`;
    expr = `if(lt(t\\,${bt})\\,${lerp}\\,${expr})`;
  }
  return expr;
}
