/**
 * Cut out the subject of an image, in the browser.
 * The library and its model are large, so they load on first use.
 */
export async function removeImageBackground(file, onProgress) {
  const { removeBackground } = await import('@imgly/background-removal');
  const blob = await removeBackground(file, {
    progress: (key, current, total) => {
      const step = key.startsWith('fetch') ? 'Downloading model' : 'Removing background';
      onProgress(total ? `${step} ${Math.round((current / total) * 100)}%` : step);
    },
  });
  return new File([blob], `${file.name.replace(/\.[^.]+$/, '')}-cutout.png`, { type: 'image/png' });
}
