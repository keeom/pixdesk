import http from 'node:http';
import https from 'node:https';

const VIDEO_EXT = new Set(['.mp4', '.webm', '.mkv', '.mov', '.m4v']);

export function clipdeskBaseUrl() {
  return (process.env.CLIPDESK_URL || 'http://127.0.0.1:8765').replace(/\/$/, '');
}

function isVideoName(name) {
  const lower = String(name || '').toLowerCase();
  const dot = lower.lastIndexOf('.');
  return dot >= 0 && VIDEO_EXT.has(lower.slice(dot));
}

function clipdeskUrl(path, search = {}) {
  const url = new URL(path, `${clipdeskBaseUrl()}/`);
  for (const [key, value] of Object.entries(search)) {
    if (value != null && value !== '') url.searchParams.set(key, String(value));
  }
  return url;
}

async function clipdeskFetch(path, search) {
  const url = clipdeskUrl(path, search);
  const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  return { url, response };
}

export async function clipdeskStatus() {
  try {
    const { response } = await clipdeskFetch('/api/meta');
    if (!response.ok) {
      return { available: false, reason: `Clipdesk responded ${response.status}` };
    }
    const meta = await response.json();
    return {
      available: true,
      url: clipdeskBaseUrl(),
      output_dir: meta.output_dir,
      output_hint: meta.output_hint,
    };
  } catch (err) {
    return {
      available: false,
      url: clipdeskBaseUrl(),
      reason: err.cause?.code === 'ECONNREFUSED'
        ? 'Clipdesk is not running (start it on :8765)'
        : err.message || 'Clipdesk unreachable',
    };
  }
}

export async function listClipdeskVideos(output = '') {
  const { response } = await clipdeskFetch('/api/files', { output });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    const error = new Error(body.error || `Clipdesk files failed (${response.status})`);
    error.status = response.status;
    throw error;
  }
  const data = await response.json();
  const files = (data.files || []).filter((file) => isVideoName(file.name));
  return {
    output_dir: data.output_dir,
    output_hint: data.output_hint,
    files,
  };
}

/**
 * GET as a Node stream. Not fetch: when the browser reads slower than Clipdesk
 * sends, Node's fetch can fail an internal assertion and take the server down.
 */
function openStream(url) {
  return new Promise((resolve, reject) => {
    const client = url.protocol === 'https:' ? https : http;
    const request = client.get(url, resolve);
    request.on('error', reject);
    // Only until the response starts: a large file may take long to transfer.
    const timer = setTimeout(() => request.destroy(new Error('Clipdesk did not respond')), 30_000);
    request.on('close', () => clearTimeout(timer));
    request.on('response', () => clearTimeout(timer));
  });
}

export async function streamClipdeskFile(name, output = '') {
  const safe = String(name || '').trim();
  if (!safe || safe.includes('..') || safe.includes('/') || safe.includes('\\')) {
    const error = new Error('Invalid file name');
    error.status = 400;
    throw error;
  }
  const response = await openStream(clipdeskUrl(`/files/${encodeURIComponent(safe)}`, { output }));
  if (response.statusCode !== 200) {
    response.resume();
    const missing = response.statusCode === 404;
    const error = new Error(missing ? 'File not found in Clipdesk' : 'Clipdesk file failed');
    error.status = missing ? 404 : 502;
    throw error;
  }
  return {
    contentType: response.headers['content-type'] || 'application/octet-stream',
    body: response,
    filename: safe,
  };
}
