const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function readJson(res) {
  // A proxy in front of the server may answer with a page instead.
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || (res.status === 413 ? 'The files are too large' : 'Export failed'));
  return data;
}

/** Send a project to the server and wait for its MP4: { url, width, height, … }. */
export async function exportVideo(form, onStatus) {
  onStatus('Sending the files…');
  let job = await readJson(await fetch('/api/video/export', { method: 'POST', body: form }));
  let misses = 0;
  while (job.state !== 'done') {
    if (job.state === 'error') throw new Error(job.error);
    onStatus(job.state === 'queued' ? `Waiting for your turn (${job.position} in line)…` : 'Making the video…');
    await wait(1000);
    try {
      const res = await fetch(`/api/video/export/${job.id}`);
      if (res.status >= 500) throw new TypeError('unavailable');
      job = await readJson(res);
      misses = 0;
    } catch (err) {
      // A short network cut should not lose an export that is still running.
      misses += 1;
      if (!(err instanceof TypeError) || misses > 10) throw err;
    }
  }
  return job;
}
