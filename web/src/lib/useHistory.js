import { useCallback, useEffect, useRef, useState } from 'react';

const MAX_STEPS = 100;
/** Changes closer than this are one step, such as typing or moving with the arrow keys. */
const IDLE_MS = 500;

const same = (a, b) => a.aspect === b.aspect && a.pages === b.pages && a.music === b.music;

/** Everything a person can change. Posters are only a preview, made again when needed. */
const content = (state) => JSON.stringify(state, (key, value) => (key === 'posterUrl' ? undefined : value));

function mediaUrls({ pages, music }) {
  const urls = [music?.url];
  for (const page of pages) urls.push(page.url, page.posterUrl, ...page.overlays.map((o) => o.url));
  return urls.filter((url) => url?.startsWith('blob:'));
}

/**
 * Undo and redo for { aspect, pages, music }, which are replaced and never
 * modified. A drag, or a pause after some changes, makes a step.
 *
 * It also owns the object URLs of the media: what is deleted in the editor can
 * come back, so they are freed when no step needs them any more.
 */
export function useHistory(state, onRestore) {
  const latest = useRef(state);
  latest.current = state;
  const restore = useRef(onRestore);
  restore.current = onRestore;
  const steps = useRef(null);
  steps.current ??= { past: [], present: state, future: [] };
  const urls = useRef(new Set());
  const timer = useRef(0);
  const held = useRef(false);
  const silent = useRef(false);
  const [can, setCan] = useState({ undo: false, redo: false });

  const update = useCallback(() => {
    const { past, present, future } = steps.current;
    setCan((prev) =>
      prev.undo === past.length > 0 && prev.redo === future.length > 0
        ? prev
        : { undo: past.length > 0, redo: future.length > 0 },
    );
    const used = new Set([...past, present, ...future, latest.current].flatMap(mediaUrls));
    for (const url of urls.current) {
      if (used.has(url)) continue;
      URL.revokeObjectURL(url);
      urls.current.delete(url);
    }
  }, []);

  /** Close the step in progress, if anything changed. */
  const commit = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = 0;
    const { past, present } = steps.current;
    const next = latest.current;
    if (same(present, next)) return;
    if (content(present) === content(next)) {
      steps.current.present = next;
      return;
    }
    steps.current = { past: [...past, present].slice(-MAX_STEPS), present: next, future: [] };
    update();
  }, [update]);

  const { aspect, pages, music } = state;
  useEffect(() => {
    mediaUrls(latest.current).forEach((url) => urls.current.add(url));
    const isSilent = silent.current;
    silent.current = false;
    if (same(steps.current.present, latest.current)) return;
    if (isSilent && !timer.current) {
      steps.current.present = latest.current;
      return;
    }
    clearTimeout(timer.current);
    const check = () => {
      if (held.current) timer.current = setTimeout(check, IDLE_MS);
      else commit();
    };
    timer.current = setTimeout(check, IDLE_MS);
  }, [aspect, pages, music, commit]);

  // Each click, drag or shortcut starts a new step.
  useEffect(() => {
    const press = () => {
      commit();
      held.current = true;
    };
    const release = () => {
      held.current = false;
    };
    const key = (e) => {
      const isTyping = e.target.closest?.('input, textarea, select');
      if (!e.repeat && !isTyping && !e.key.startsWith('Arrow')) commit();
    };
    const releases = ['pointerup', 'pointercancel', 'dragend', 'drop'];
    document.addEventListener('pointerdown', press, true);
    document.addEventListener('click', commit, true);
    document.addEventListener('keydown', key, true);
    releases.forEach((type) => document.addEventListener(type, release, true));
    window.addEventListener('blur', release);
    return () => {
      document.removeEventListener('pointerdown', press, true);
      document.removeEventListener('click', commit, true);
      document.removeEventListener('keydown', key, true);
      releases.forEach((type) => document.removeEventListener(type, release, true));
      window.removeEventListener('blur', release);
      clearTimeout(timer.current);
      timer.current = 0;
    };
  }, [commit]);

  const travel = useCallback(
    (from, to) => {
      commit();
      const target = steps.current[from].at(-1);
      if (!target) return false;
      const { present } = steps.current;
      steps.current = {
        ...steps.current,
        [from]: steps.current[from].slice(0, -1),
        [to]: [...steps.current[to], present],
        present: target,
      };
      restore.current(target, present);
      latest.current = target;
      update();
      return true;
    },
    [commit, update],
  );

  return {
    canUndo: can.undo,
    canRedo: can.redo,
    undo: useCallback(() => travel('past', 'future'), [travel]),
    redo: useCallback(() => travel('future', 'past'), [travel]),
    /** The next change is made by the editor, not by the person: it is not a step. */
    silently: useCallback(() => {
      silent.current = true;
    }, []),
    /** Free all the media. Only when the editor is gone. */
    dispose: useCallback(() => {
      urls.current.forEach((url) => URL.revokeObjectURL(url));
      urls.current.clear();
    }, []),
  };
}
