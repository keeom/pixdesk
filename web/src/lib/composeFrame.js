import { elementUrl } from './elements';
import { drawText, loadTextFont } from './textOverlay';
import { overlayVisibleAt, pageColor, pageDuration } from './videoProject';

async function loadImage(url) {
  const img = new Image();
  img.src = url;
  await img.decode();
  return img;
}

/** The video frame at `time` (seconds of the source), at full resolution. */
function grabVideoFrame(url, time) {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    video.preload = 'auto';
    video.muted = true;
    video.playsInline = true;
    video.onerror = () => reject(new Error('Could not read the video frame'));
    video.onloadeddata = () => {
      // Always move a little: seeking to the current position fires no event.
      video.currentTime = Math.min(Math.max(0.001, time), Math.max(0.001, video.duration - 0.05));
    };
    video.onseeked = () => {
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      canvas.getContext('2d').drawImage(video, 0, 0);
      video.removeAttribute('src');
      video.load();
      resolve(canvas);
    };
    video.src = url;
  });
}

/** Centre the source: whole ('contain') or filling the canvas ('cover'). */
function drawFitted(ctx, source, sourceWidth, sourceHeight, fit) {
  const { width, height } = ctx.canvas;
  const scale = Math[fit === 'cover' ? 'max' : 'min'](width / sourceWidth, height / sourceHeight);
  const w = sourceWidth * scale;
  const h = sourceHeight * scale;
  ctx.drawImage(source, (width - w) / 2, (height - h) / 2, w, h);
}

async function overlaySource(overlay, pixelWidth) {
  if (overlay.text) {
    await loadTextFont(overlay.text);
    const canvas = document.createElement('canvas');
    drawText(canvas, overlay.text, pixelWidth);
    return canvas;
  }
  if (overlay.element) return loadImage(elementUrl(overlay.element, overlay.color, Math.max(1, Math.round(pixelWidth))));
  const bitmap = await createImageBitmap(overlay.file, { imageOrientation: 'from-image' });
  return bitmap;
}

/**
 * Draw a page as it looks at `localTime`, on a new canvas.
 * With `quick`, videos use their small poster instead of the exact frame.
 * With `transparent`, the background color is left out.
 */
export async function composeFrame({ page, width, height, localTime = 0, quick = false, transparent = false }) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  if (!transparent) {
    ctx.fillStyle = pageColor(page);
    ctx.fillRect(0, 0, width, height);
  }

  if (page.kind === 'image') {
    const bitmap = await createImageBitmap(page.file, { imageOrientation: 'from-image' });
    drawFitted(ctx, bitmap, bitmap.width, bitmap.height, page.fit);
    bitmap.close();
  } else if (page.kind === 'video' && quick) {
    if (page.posterUrl) {
      const poster = await loadImage(page.posterUrl);
      drawFitted(ctx, poster, poster.naturalWidth, poster.naturalHeight);
    }
  } else if (page.kind === 'video') {
    const frame = await grabVideoFrame(page.url, page.trimIn + localTime);
    drawFitted(ctx, frame, frame.width, frame.height);
  }

  const pageDur = pageDuration(page);
  for (const overlay of page.overlays) {
    if (!overlayVisibleAt(overlay, localTime, pageDur)) continue;
    const w = overlay.w * width;
    const h = w * overlay.ratio;
    const source = await overlaySource(overlay, w);
    ctx.save();
    ctx.translate(overlay.x * width + w / 2, overlay.y * height + h / 2);
    ctx.rotate((overlay.rotation * Math.PI) / 180);
    ctx.drawImage(source, -w / 2, -h / 2, w, h);
    ctx.restore();
    source.close?.();
  }
  return canvas;
}

export function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Could not create the image'))), type, quality);
  });
}
