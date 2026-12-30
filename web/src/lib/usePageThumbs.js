import { useEffect, useRef, useState } from 'react';
import { composeFrame } from './composeFrame';
import { ASPECTS, fullestMoment } from './videoProject';

const HEIGHT = 144; // twice the timeline track, for sharp screens
const DELAY_MS = 300;

/** Small pictures of the pages with everything on them, by page id. Redrawn after each change. */
export function usePageThumbs(pages, aspect) {
  const [thumbs, setThumbs] = useState({});
  /** What each picture was made from: pages are replaced, never modified. */
  const drawn = useRef(new Map());

  useEffect(() => {
    let live = true;
    const timer = setTimeout(async () => {
      const { width, height } = ASPECTS[aspect];
      for (const page of pages) {
        const last = drawn.current.get(page.id);
        if (last?.page === page && last.aspect === aspect) continue;
        try {
          const canvas = await composeFrame({
            page,
            width: Math.round((HEIGHT * width) / height),
            height: HEIGHT,
            localTime: fullestMoment(page),
            quick: true,
          });
          if (!live) return;
          const url = canvas.toDataURL('image/jpeg', 0.8);
          setThumbs((prev) => ({ ...prev, [page.id]: url }));
        } catch {
          // Its media changed while drawing: the next change draws it again.
          if (!live) return;
        }
        drawn.current.set(page.id, { page, aspect });
      }
      const ids = new Set(pages.map((page) => page.id));
      for (const id of drawn.current.keys()) if (!ids.has(id)) drawn.current.delete(id);
      setThumbs((prev) =>
        Object.keys(prev).every((id) => ids.has(id))
          ? prev
          : Object.fromEntries(Object.entries(prev).filter(([id]) => ids.has(id))),
      );
    }, DELAY_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [pages, aspect]);

  return thumbs;
}
