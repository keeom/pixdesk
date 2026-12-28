import { useCallback, useEffect, useRef, useState } from 'react';
import { canvasToBlob, composeFrame } from './composeFrame';
import { putProject, serializeProject } from './projects';
import { ASPECTS, totalDuration } from './videoProject';

const DELAY_MS = 800;
const THUMB_WIDTH = 480;

async function makeThumb(page, aspect) {
  const { width, height } = ASPECTS[aspect];
  const scale = THUMB_WIDTH / Math.max(width, height);
  const canvas = await composeFrame({
    page,
    width: Math.round(width * scale),
    height: Math.round(height * scale),
    quick: true,
  });
  return canvasToBlob(canvas, 'image/jpeg', 0.8);
}

/**
 * Save the project shortly after each change.
 * Returns the state ('saved' | 'saving' | 'error'), the error text and flush(),
 * which saves pending changes right away.
 */
export function useProjectAutosave(project, { name, aspect, pages, music }) {
  const [state, setState] = useState('saved');
  const [message, setMessage] = useState('');
  const latest = useRef(null);
  latest.current = { name, aspect, pages, music };
  const record = useRef(project.record);
  const savedJson = useRef(null);
  if (savedJson.current === null) {
    savedJson.current = JSON.stringify([project.name, project.aspect, serializeProject(project).doc]);
  }
  const timer = useRef(0);
  const queue = useRef(Promise.resolve(true));
  const dirty = useRef(false);

  const save = useCallback(async () => {
    const current = latest.current;
    const { doc, files } = serializeProject(current);
    const json = JSON.stringify([current.name, current.aspect, doc]);
    if (json === savedJson.current) {
      dirty.current = false;
      setState('saved');
      return true;
    }
    try {
      const [first] = current.pages;
      let { thumb } = record.current;
      if (!first) thumb = null;
      else if (first.kind !== 'video' || first.posterUrl) {
        // A missing thumbnail must not stop the project from being saved.
        thumb = await makeThumb(first, current.aspect).catch(() => thumb);
      }
      const next = {
        ...record.current,
        name: current.name,
        aspect: current.aspect,
        updatedAt: Date.now(),
        duration: totalDuration(current.pages),
        thumb,
        doc,
      };
      await putProject(next, files);
      record.current = next;
      savedJson.current = json;
      // Something may have changed while saving; its own timer will save it.
      const settled = !timer.current;
      if (settled) dirty.current = false;
      setState(settled ? 'saved' : 'saving');
      setMessage('');
      return true;
    } catch (err) {
      setState('error');
      setMessage(
        err?.name === 'QuotaExceededError'
          ? 'Not saved: this browser has no space left. Delete a project you no longer need.'
          : `Not saved: ${err?.message || 'unknown error'}`,
      );
      return false;
    }
  }, []);

  const flush = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = 0;
    queue.current = queue.current.then(save);
    return queue.current;
  }, [save]);

  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    dirty.current = true;
    setState('saving');
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, DELAY_MS);
  }, [name, aspect, pages, music, flush]);

  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden' && dirty.current) flush();
    };
    const onUnload = (e) => {
      if (!dirty.current) return;
      flush();
      e.preventDefault();
    };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('beforeunload', onUnload);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('beforeunload', onUnload);
      if (dirty.current) flush(); // left with the browser's back button
    };
  }, [flush]);

  return { state, message, flush };
}
