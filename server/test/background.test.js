import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import ffmpegPath from 'ffmpeg-static';
import sharp from 'sharp';
import { exportVideoProject } from '../videoExport.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'keeframe-background-'));
const image = path.join(dir, 'square.png');
const video = path.join(dir, 'square.mp4');
const GREEN = [22, 163, 74];
const color = '#16a34a';
const BLACK = [0, 0, 0];
const RED = [255, 0, 0];

before(async () => {
  await sharp({ create: { width: 200, height: 200, channels: 3, background: '#ff0000' } }).png().toFile(image);
  execFileSync(ffmpegPath, ['-loglevel', 'error', '-f', 'lavfi', '-i', 'color=red:s=200x200:d=1', '-pix_fmt', 'yuv420p', video]);
});
after(() => fs.rmSync(dir, { recursive: true, force: true }));

/** Colors at the left edge and in the middle of the exported video. */
async function sample(page, name) {
  const workDir = path.join(dir, name);
  const pages = [{ trimIn: 0, trimOut: 0.5, volume: 1, overlays: [], ...page }];
  const result = await exportVideoProject({ workDir, aspect: '16:9', quality: 'low', pages, music: null });
  const args = ['-loglevel', 'error', '-i', result.path, '-frames:v', '1', '-vf', 'scale=in_color_matrix=bt709', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'];
  const frame = execFileSync(ffmpegPath, args, { maxBuffer: 1e8 });
  const at = (x, y) => [...frame.subarray((y * 854 + x) * 3, (y * 854 + x) * 3 + 3)];
  return { edge: at(20, 240), middle: at(427, 240) };
}

function near(actual, expected) {
  assert.ok(actual.every((v, i) => Math.abs(v - expected[i]) <= 6), `${actual} is not ${expected}`);
}

test('an image shows whole, over the page color', async () => {
  const { edge, middle } = await sample({ kind: 'image', path: image, color }, 'contain');
  near(edge, GREEN);
  near(middle, RED);
});

test('an image can fill the page', async () => {
  near((await sample({ kind: 'image', path: image, color, fit: 'cover' }, 'cover')).edge, RED);
});

test('images without a color keep the black bars', async () => {
  near((await sample({ kind: 'image', path: image }, 'plain')).edge, BLACK);
});

test('the color goes around a video', async () => {
  near((await sample({ kind: 'video', path: video, color }, 'video')).edge, GREEN);
  near((await sample({ kind: 'video', path: video, color: '#000000' }, 'video-black')).edge, BLACK);
});

test('rejects colors that are not #rrggbb', async () => {
  await assert.rejects(sample({ kind: 'video', path: video, color: 'red,movie=/etc/hosts' }, 'bad'), /Invalid color/);
});
