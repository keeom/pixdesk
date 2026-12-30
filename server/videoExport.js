import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import ffmpegPath from 'ffmpeg-static';
import sharp from 'sharp';

const ASPECTS = {
  '16:9': { width: 1920, height: 1080 },
  '9:16': { width: 1080, height: 1920 },
};

/** Export quality presets: resolution + encode speed/size. */
const QUALITIES = {
  high: {
    id: 'high',
    crf: 18,
    preset: 'fast',
    audioBitrate: '192k',
    sizes: { '16:9': [1920, 1080], '9:16': [1080, 1920] },
  },
  medium: {
    id: 'medium',
    crf: 23,
    preset: 'veryfast',
    audioBitrate: '160k',
    sizes: { '16:9': [1280, 720], '9:16': [720, 1280] },
  },
  low: {
    id: 'low',
    crf: 28,
    preset: 'veryfast',
    audioBitrate: '128k',
    sizes: { '16:9': [854, 480], '9:16': [480, 854] },
  },
};

function resolveQuality(quality, aspect) {
  const q = QUALITIES[quality] || QUALITIES.high;
  const aspectKey = ASPECTS[aspect] ? aspect : '16:9';
  const [width, height] = q.sizes[aspectKey] || q.sizes['16:9'];
  return { ...q, width, height };
}

/** Longest that one ffmpeg step may take. */
const STEP_TIMEOUT_MS = 30 * 60 * 1000;

/**
 * Options before `-i` for files that people upload. ffmpeg guesses the format
 * from the content, and some formats are lists that make it open other files or
 * addresses. Only plain media is accepted.
 */
const UPLOADED = [
  '-protocol_whitelist', 'file',
  '-format_whitelist', 'mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,avi,mpegts,flv,asf,mp3,aac,wav,flac,ogg,aiff',
];

/** `message` is for the person; what ffmpeg said goes in `cause`, for the log. */
function run(cmd, args, cwd, message) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, ['-nostdin', ...args], {
      cwd,
      stdio: ['ignore', 'ignore', 'pipe'],
      timeout: STEP_TIMEOUT_MS,
      killSignal: 'SIGKILL',
    });
    let stderr = '';
    child.stderr.on('data', (chunk) => {
      stderr = (stderr + chunk).slice(-4000);
    });
    child.on('error', (err) => reject(new Error(message, { cause: err })));
    child.on('close', (code, signal) => {
      if (code === 0) resolve();
      else if (signal) reject(new Error('The export took too long', { cause: new Error(signal) }));
      else reject(new Error(message, { cause: new Error(stderr || `ffmpeg exited ${code}`) }));
    });
  });
}

/** Longest a still image can stay on screen (matches the editor). */
const IMAGE_MAX_DURATION = 300;

const MAX_OVERLAY_PIXELS = 64_000_000;

/** Resize, rotate and crop one overlay to the part inside the canvas (null if none). */
async function renderOverlay(overlay, width, height) {
  const [x, y, w, rotation] = [overlay.x, overlay.y, overlay.w, overlay.rotation ?? 0].map(Number);
  if (![x, y, w, rotation].every(Number.isFinite) || w <= 0 || w > 2) throw new Error('invalid position');

  // Bake EXIF orientation first so the size below is the visible one.
  const upright = await sharp(overlay.path)
    .rotate()
    .toColourspace('srgb')
    .png()
    .toBuffer({ resolveWithObject: true });
  const boxW = Math.max(1, Math.round(w * width));
  const boxH = Math.max(1, Math.round((boxW * upright.info.height) / upright.info.width));
  if (boxW * boxH > MAX_OVERLAY_PIXELS) throw new Error('image is too large');
  let image = await sharp(upright.data)
    .resize(boxW, boxH, { fit: 'fill' })
    .ensureAlpha()
    .png()
    .toBuffer({ resolveWithObject: true });
  if (rotation % 360 !== 0) {
    // Grows to the rotated bounding box; the centre stays the same.
    image = await sharp(image.data)
      .rotate(rotation, { background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png()
      .toBuffer({ resolveWithObject: true });
  }
  const { width: imgW, height: imgH } = image.info;
  const left = Math.round(x * width + boxW / 2 - imgW / 2);
  const top = Math.round(y * height + boxH / 2 - imgH / 2);
  // Keep only what falls inside the canvas: sharp cannot composite larger images.
  const cropW = Math.min(width, left + imgW) - Math.max(0, left);
  const cropH = Math.min(height, top + imgH) - Math.max(0, top);
  if (cropW <= 0 || cropH <= 0) return null;
  const input = await sharp(image.data)
    .extract({ left: Math.max(0, -left), top: Math.max(0, -top), width: cropW, height: cropH })
    .png()
    .toBuffer();
  return { input, left: Math.max(0, left), top: Math.max(0, top) };
}

/**
 * Turn a page's overlays into transparent canvas-sized PNGs, bottom to top.
 * Neighbours shown during the same seconds share one PNG.
 * Returns [{ path, start, end }]; end is null when it lasts until the page ends.
 */
async function renderOverlayLayers({ overlays, index, duration, workDir, width, height }) {
  const groups = [];
  for (const overlay of overlays || []) {
    const start = Math.max(0, Number(overlay.start) || 0);
    const rawEnd = Number(overlay.end ?? duration);
    if (!Number.isFinite(rawEnd)) throw new Error(`Invalid image time on page ${index + 1}`);
    const end = rawEnd >= duration - 0.005 ? null : rawEnd;
    if (start >= duration || (end !== null && end <= start)) continue;
    let image;
    try {
      image = await renderOverlay(overlay, width, height);
    } catch (err) {
      throw new Error(`Could not place image on page ${index + 1}`, { cause: err });
    }
    if (!image) continue;
    const last = groups[groups.length - 1];
    if (last && last.start === start && last.end === end) last.images.push(image);
    else groups.push({ start, end, images: [image] });
  }

  const layers = [];
  for (const [n, group] of groups.entries()) {
    const out = path.join(workDir, `overlay-${String(index).padStart(3, '0')}-${n}.png`);
    await sharp({ create: { width, height, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
      .composite(group.images)
      .png()
      .toFile(out);
    layers.push({ path: out, start: group.start, end: group.end });
  }
  return layers;
}

/** Filter chain that ends in [v]: `base` with each layer (inputs 1…n) on top at its time. */
function withOverlays(base, layers) {
  let chain = `${base}[base0]`;
  layers.forEach((layer, n) => {
    const until = layer.end === null ? '' : `*lt(t,${layer.end})`;
    const enable = layer.start > 0 || until ? `:enable='gte(t,${layer.start})${until}'` : '';
    chain +=
      `;[${n + 1}:v]scale=out_color_matrix=bt709:out_range=tv,format=yuva420p[top${n}]` +
      `;[base${n}][top${n}]overlay=0:0${enable}[base${n + 1}]`;
  });
  return `${chain};[base${layers.length}]format=yuv420p[v]`;
}

/** Color behind the image or video of a page. */
function pageColor(page, index) {
  if (page.color === undefined || page.color === null) return '#000000';
  if (!/^#[0-9a-f]{6}$/i.test(page.color)) throw new Error(`Invalid color on page ${index + 1}`);
  return page.color;
}

/** Still image or plain color → clip with silent audio, same stream layout as the video clips. */
async function renderImageClip({ page, layers, index, duration, out, workDir, quality }) {
  const { width, height } = quality;
  const frame = path.join(workDir, `image-${String(index).padStart(3, '0')}.png`);
  const background = pageColor(page, index);
  if (page.kind === 'color') {
    await sharp({ create: { width, height, channels: 3, background } }).png().toFile(frame);
    return renderStill({ frame, layers, duration, out, workDir, quality });
  }
  try {
    await sharp(page.path)
      .rotate() // honour EXIF orientation, like the browser preview
      .toColourspace('srgb')
      .flatten({ background })
      .resize(width, height, { fit: page.fit === 'cover' ? 'cover' : 'contain', background })
      .png()
      .toFile(frame);
  } catch (err) {
    throw new Error(`Could not read image on page ${index + 1}`, { cause: err });
  }
  return renderStill({ frame, layers, duration, out, workDir, quality });
}

async function renderStill({ frame, layers, duration, out, workDir, quality }) {
  const { crf, preset, audioBitrate } = quality;
  await run(
    ffmpegPath,
    [
      '-y',
      '-loop', '1',
      '-framerate', '30',
      '-t', String(duration),
      '-i', frame,
      ...layers.flatMap((layer) => ['-i', layer.path]),
      '-f', 'lavfi',
      '-t', String(duration),
      '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100',
      '-filter_complex',
      withOverlays('[0:v]scale=out_color_matrix=bt709:out_range=tv,setsar=1,fps=30,format=yuv420p', layers),
      '-map', '[v]',
      '-map', `${layers.length + 1}:a`,
      '-c:v', 'libx264',
      '-preset', preset,
      '-crf', String(crf),
      '-colorspace', 'bt709',
      '-color_primaries', 'bt709',
      '-color_trc', 'bt709',
      '-c:a', 'aac',
      '-b:a', audioBitrate,
      '-movflags', '+faststart',
      out,
    ],
    workDir,
    'Could not export an image page',
  );
}

function clampVolume(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 1;
  return Math.min(2, Math.max(0, n));
}

function normalizeKeyframes(keyframes, clipDuration, fallbackVolume = 0.35) {
  const dur = Math.max(0.1, Number(clipDuration) || 0.1);
  let points = Array.isArray(keyframes) ? keyframes.map((k) => ({ ...k })) : [];
  points = points
    .map((k) => ({
      t: Math.min(dur, Math.max(0, Number(k.t) || 0)),
      volume: clampVolume(k.volume),
    }))
    .sort((a, b) => a.t - b.t);
  if (!points.length) {
    return [
      { t: 0, volume: clampVolume(fallbackVolume) },
      { t: dur, volume: clampVolume(fallbackVolume) },
    ];
  }
  if (points[0].t > 0.001) points.unshift({ t: 0, volume: points[0].volume });
  const last = points[points.length - 1];
  if (last.t < dur - 0.001) points.push({ t: dur, volume: last.volume });
  const byT = new Map();
  for (const p of points) byT.set(Number(p.t.toFixed(3)), p);
  return [...byT.values()].sort((a, b) => a.t - b.t);
}

/** ffmpeg volume expr; commas escaped for filtergraph. */
function volumeExpression(keyframes, clipDuration, fallbackVolume = 0.35) {
  const points = normalizeKeyframes(keyframes, clipDuration, fallbackVolume);
  if (points.length === 1) return String(Number(points[0].volume.toFixed(4)));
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

function ensureAspect(aspect) {
  return ASPECTS[aspect] ? aspect : '16:9';
}

/** Seconds of video that a project asks for, with the rules used to export it. */
export function projectSeconds(pages) {
  return pages.reduce((total, page) => total + pageTimes(page).duration, 0);
}

function pageTimes(page) {
  const still = page.kind !== 'video';
  const trimIn = still ? 0 : Math.max(0, Number(page.trimIn) || 0);
  const trimOut = Math.max(trimIn + 0.1, Number(page.trimOut) || trimIn + 0.1);
  return { trimIn, duration: still ? Math.min(IMAGE_MAX_DURATION, trimOut) : trimOut - trimIn };
}

/**
 * Build an MP4 from ordered page clips + optional background music.
 * pages: [{ path, kind: 'video' | 'image' | 'color', color, fit: 'contain' | 'cover', trimIn, trimOut, volume, overlays }]
 * overlays: [{ path, x, y, w, rotation, start, end }] — see renderOverlay
 * music: { path, volume, trimIn } | null
 */
export async function exportVideoProject({ workDir, aspect, pages, music, quality = 'high' }) {
  if (!ffmpegPath) throw new Error('ffmpeg binary missing');
  if (!pages?.length) throw new Error('Add at least one video or image');

  const aspectKey = ensureAspect(aspect);
  const q = resolveQuality(quality, aspectKey);
  const { width, height, crf, preset, audioBitrate } = q;
  fs.mkdirSync(workDir, { recursive: true });

  const clipPaths = [];
  for (let i = 0; i < pages.length; i += 1) {
    const page = pages[i];
    const isImage = page.kind !== 'video';
    const { trimIn, duration } = pageTimes(page);
    const volume = clampVolume(page.volume);
    const out = path.join(workDir, `clip-${String(i).padStart(3, '0')}.mp4`);

    const layers = await renderOverlayLayers({
      overlays: page.overlays,
      index: i,
      duration,
      workDir,
      width,
      height,
    });

    if (isImage) {
      await renderImageClip({ page, layers, index: i, duration, out, workDir, quality: q });
      clipPaths.push(out);
      continue;
    }

    // Scale + pad to canvas, then put the overlay layers on top.
    // Generate silent audio if the source has none.
    // Colored bars are painted in RGB, so they match the color of other pages.
    const color = pageColor(page, i);
    const colored = color !== '#000000';
    const fitFilter =
      `[0:v]scale=${width}:${height}:force_original_aspect_ratio=decrease,` +
      (colored ? 'format=gbrp,' : '') +
      `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2${colored ? `:color=0x${color.slice(1)}` : ''},` +
      (colored ? 'scale=out_color_matrix=bt709:out_range=tv,' : '') +
      'setsar=1,fps=30,format=yuv420p';
    const colorTags = colored
      ? ['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709']
      : [];
    const videoFilter = withOverlays(fitFilter, layers);
    const overlayInputs = layers.flatMap((layer) => ['-i', layer.path]);
    const silentIndex = layers.length + 1;
    const filter = `${videoFilter};[0:a]aformat=sample_rates=44100:channel_layouts=stereo,volume=${volume}[a]`;

    try {
      await run(
        ffmpegPath,
        [
          '-y',
          '-ss', String(trimIn),
          '-t', String(duration),
          ...UPLOADED,
          '-i', page.path,
          ...overlayInputs,
          '-filter_complex', filter,
          '-map', '[v]',
          '-map', '[a]',
          '-c:v', 'libx264',
          '-preset', preset,
          '-crf', String(crf),
          ...colorTags,
          '-c:a', 'aac',
          '-b:a', audioBitrate,
          '-movflags', '+faststart',
          out,
        ],
        workDir,
        `Could not read the video on page ${i + 1}`,
      );
    } catch {
      // Retry without relying on source audio (muted clips).
      const silentFilter = `${videoFilter};[${silentIndex}:a]aformat=sample_rates=44100:channel_layouts=stereo,volume=${volume}[a]`;
      await run(
        ffmpegPath,
        [
          '-y',
          '-ss', String(trimIn),
          '-t', String(duration),
          ...UPLOADED,
          '-i', page.path,
          ...overlayInputs,
          '-f', 'lavfi',
          // Bounded: -shortest alone does not stop an endless source here.
          '-t', String(duration),
          '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100',
          '-filter_complex', silentFilter,
          '-map', '[v]',
          '-map', '[a]',
          '-c:v', 'libx264',
          '-preset', preset,
          '-crf', String(crf),
          ...colorTags,
          '-c:a', 'aac',
          '-b:a', audioBitrate,
          '-shortest',
          '-movflags', '+faststart',
          out,
        ],
        workDir,
        `Could not read the video on page ${i + 1}`,
      );
    }
    clipPaths.push(out);
  }

  const listFile = path.join(workDir, 'concat.txt');
  fs.writeFileSync(
    listFile,
    clipPaths.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join('\n'),
  );

  const concatOut = path.join(workDir, 'concat.mp4');
  await run(
    ffmpegPath,
    ['-y', '-f', 'concat', '-safe', '0', '-i', listFile, '-c', 'copy', concatOut],
    workDir,
    'Could not join the pages',
  );

  const finalName = `keeframe-video-${randomUUID().slice(0, 8)}.mp4`;
  const finalPath = path.join(workDir, finalName);

  if (!music?.path) {
    fs.copyFileSync(concatOut, finalPath);
    return { name: finalName, path: finalPath };
  }

  const musicTrimIn = Math.max(0, Number(music.trimIn) || 0);
  const musicTrimOut = Math.max(musicTrimIn + 0.1, Number(music.trimOut) || musicTrimIn + 0.1);
  const musicOffset = Math.max(0, Number(music.offset) || 0);
  const clipDur = musicTrimOut - musicTrimIn;
  const delayMs = Math.round(musicOffset * 1000);
  // Envelope is relative (default 1); base volume multiplies it.
  const baseGain = clampVolume(music.volume ?? 1);
  const envExpr = volumeExpression(music.volumeKeyframes, clipDur, 1);
  const volExpr = `(${envExpr})*${baseGain}`;
  const mixFilter = [
    '[0:a]aformat=sample_rates=44100:channel_layouts=stereo[va]',
    `;[1:a]atrim=start=${musicTrimIn}:end=${musicTrimOut},asetpts=PTS-STARTPTS,`,
    `aformat=sample_rates=44100:channel_layouts=stereo,`,
    `volume='${volExpr}':eval=frame,`,
    `adelay=${delayMs}|${delayMs},apad[ma]`,
    ';[va][ma]amix=inputs=2:duration=first:dropout_transition=0[a]',
  ].join('');

  await run(
    ffmpegPath,
    [
      '-y',
      '-i', concatOut,
      ...UPLOADED,
      '-i', music.path,
      '-filter_complex', mixFilter,
      '-map', '0:v',
      '-map', '[a]',
      '-c:v', 'copy',
      '-c:a', 'aac',
      '-b:a', '192k',
      '-shortest',
      '-movflags', '+faststart',
      finalPath,
    ],
    workDir,
    'Could not add the music',
  );

  return { name: finalName, path: finalPath };
}

export { ASPECTS, QUALITIES, ensureAspect, resolveQuality };
