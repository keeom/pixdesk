import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import ContextMenu from '../components/ContextMenu';
import ElementsPanel from '../components/ElementsPanel';
import ExportPanel from '../components/ExportPanel';
import MediaPanel from '../components/MediaPanel';
import MusicPanel from '../components/MusicPanel';
import OverlayControls from '../components/OverlayControls';
import OverlayLayer, { NUDGE } from '../components/OverlayLayer';
import OverlayTracks from '../components/OverlayTracks';
import PageBackground from '../components/PageBackground';
import SecondsField from '../components/SecondsField';
import TextCanvas from '../components/TextCanvas';
import TextPanel, { TextEditor } from '../components/TextPanel';
import ThemeToggle from '../components/ThemeToggle';
import VolumeEnvelope from '../components/VolumeEnvelope';
import VolumeSlider from '../components/VolumeSlider';
import {
  ASPECTS,
  EXPORT_QUALITIES,
  IMAGE_MAX_DURATION,
  OVERLAY_MIN_DURATION,
  PAGE_DRAG_TYPE,
  captureVideoFrame,
  clampOverlay,
  cloneOverlay,
  clonePage,
  formatTime,
  fullestMoment,
  imageBackground,
  isLightColor,
  isStill,
  makeColorPage,
  makeImagePageFromFile,
  makeMusicFromFile,
  makeOverlayFromElement,
  makeOverlayFromFile,
  makeOverlayFromText,
  makePageFromFile,
  mediaKind,
  defaultVolumeKeyframes,
  musicClipDuration,
  musicFrom,
  musicGainAt,
  normalizeVolumeKeyframes,
  overlayRange,
  overlayVisibleAt,
  pageAtTime,
  pageColor,
  pageDuration,
  pageStart,
  plainBackground,
  scaleAroundCenter,
  textFontSize,
  textOverlayWidth,
  totalDuration,
  updateTextOverlay,
} from '../lib/videoProject';
import { ELEMENT_COLORS, ELEMENT_DRAG_TYPE, elementUrl, getElement, rasterizeElement } from '../lib/elements';
import { loadTextFont, rasterizeText } from '../lib/textOverlay';
import { removeImageBackground } from '../lib/backgroundRemoval';
import { canvasToBlob, composeFrame } from '../lib/composeFrame';
import { moveItems } from '../lib/arrange';
import { usePageThumbs } from '../lib/usePageThumbs';
import { exportVideo } from '../lib/exportVideo';
import { useHistory } from '../lib/useHistory';
import { useProjectAutosave } from '../lib/useProjectAutosave';

/** Timeline scale in pixels per second. */
const DEFAULT_SCALE = 80;
const MIN_SCALE = 0.5;
const MAX_SCALE = 200;
const TIMELINE_PAD = 40;
const TICK_STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800, 3600];

function clampScale(value) {
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, value));
}

function formatTick(seconds) {
  if (seconds < 60) return `${seconds}s`;
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

const MIN_PAGE_DUR = 0.1;

/** Marks the system clipboard as "what was copied in the editor", so a later copy in another app wins. */
const CLIP_TYPE = 'application/x-keeframe';
const PASTE_OFFSET = 0.03;

/**
 * Last thing copied: { id, overlays, pageId } or { id, page }. Outside the
 * component, so it can be pasted in another project.
 */
let copied = null;

const MOD_KEY = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl+';

function isTextField(el) {
  if (el?.isContentEditable || el?.tagName === 'TEXTAREA') return true;
  return el?.tagName === 'INPUT' && !['range', 'color', 'checkbox', 'radio', 'button', 'file'].includes(el.type);
}

/** The only sidebar of the editor. One panel is open at a time. */
const TOOLS = [
  { id: 'media', label: 'Media', icon: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15 9h.01' },
  { id: 'text', label: 'Text', icon: 'M5 7V5h14v2M12 5v14M9 19h6' },
  { id: 'elements', label: 'Elements', icon: 'M4 4h7v7H4zM17 4l3.5 6.5h-7zM7.5 14a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7zM14 14h6v6h-6z' },
  { id: 'music', label: 'Music', videoOnly: true, icon: 'M9 18V6l10-2v12M9 18a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zM19 16a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z' },
  { id: 'format', label: 'Format', icon: 'M3 7h18v10H3zM7 7v10M17 7v10' },
  { id: 'edit', label: 'Edit', icon: 'M4 7h10M18 7h2M4 17h2M10 17h10M14 7a2 2 0 1 0 4 0 2 2 0 0 0-4 0zM6 17a2 2 0 1 0 4 0 2 2 0 0 0-4 0z' },
];

const SAVE_LABELS = { saved: 'Saved', saving: 'Saving…', error: 'Not saved' };

/** Editor for one saved project, either a video or a thumbnail (a single image). */
function VideoEditor({ project }) {
  const navigate = useNavigate();
  const isThumbnail = project.type === 'thumbnail';
  const isLocal = useAuth().status === 'local';
  const [name, setName] = useState(project.name);
  const [aspect, setAspect] = useState(project.aspect);
  const [pages, setPages] = useState(project.pages);
  const [music, setMusic] = useState(project.music);
  const autosave = useProjectAutosave(project, { name, aspect, pages, music });
  const [selectedId, setSelectedId] = useState(project.pages[0]?.id || null);
  const [tool, setTool] = useState(isThumbnail ? 'elements' : 'media');
  /** Progress text of the background removal, by overlay id. */
  const [cutouts, setCutouts] = useState({});
  const [selectedOverlayIds, setSelectedOverlayIds] = useState([]);
  /** Whether the timeline shows a bar for each item of the page. */
  const [showTracks, setShowTracks] = useState(true);
  const [timelineView, setTimelineView] = useState(0);
  const [imagesOnTop, setImagesOnTop] = useState(false);
  const [elementColor, setElementColor] = useState(ELEMENT_COLORS[0]);
  /** Increases each time the text box should take the focus. */
  const [textFocus, setTextFocus] = useState(0);
  const [canvasDrop, setCanvasDrop] = useState(false);
  const [playhead, setPlayhead] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [adding, setAdding] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [exportUrl, setExportUrl] = useState('');
  const [exportOpen, setExportOpen] = useState(false);
  /** 0…1 while exporting images; null when it is unknown. */
  const [exportProgress, setExportProgress] = useState(null);
  /** Open right-click menu: { x, y, on: 'page' | 'canvas' | 'overlay' }. It acts on the selection. */
  const [menu, setMenu] = useState(null);
  const [previewZoom, setPreviewZoom] = useState(1);
  const [timelineScale, setTimelineScale] = useState(DEFAULT_SCALE);
  const [clipdesk, setClipdesk] = useState({
    available: false,
    loading: false,
    importing: false,
    files: [],
    reason: '',
    outputHint: '',
  });

  const videoRef = useRef(null);
  const musicRef = useRef(null);
  const rafRef = useRef(0);
  const playOriginRef = useRef({ wall: 0, head: 0 });
  const clipdeskImportRef = useRef('');
  const pageResizeRef = useRef(null);
  const timelineRef = useRef(null);
  const layerRef = useRef(null);
  const pageCountRef = useRef(0);
  const pagesRef = useRef(pages);
  pagesRef.current = pages;
  const history = useHistory({ aspect, pages, music }, restoreStep);
  const disposeTimer = useRef(0);
  const handledFocus = useRef(0);

  const duration = useMemo(() => totalDuration(pages), [pages]);
  const selected = pages.find((p) => p.id === selectedId) || null;
  const aspectMeta = ASPECTS[aspect];
  const active = pageAtTime(pages, playhead);
  const canvasRatio = aspectMeta.width / aspectMeta.height;
  /** Page that receives images placed on top. */
  const targetPage = selected || active?.page || null;
  const selectedOverlays = selected?.overlays.filter((o) => selectedOverlayIds.includes(o.id)) || [];
  /** The settings and some actions are for a single item. */
  const selectedOverlay = selectedOverlays.length === 1 ? selectedOverlays[0] : null;
  const thumbs = usePageThumbs(pages, aspect);
  const activeIsStill = Boolean(active?.page) && isStill(active.page);
  const zoom = Math.min(3, Math.max(0.5, previewZoom));

  function bumpZoom(delta) {
    setPreviewZoom((z) => Math.min(3, Math.max(0.5, Number((z + delta).toFixed(2)))));
  }

  // The ruler and the tracks fill the visible width, also when the project is short.
  useEffect(() => {
    if (!timelineRef.current) return undefined; // thumbnails have no timeline
    const observer = new ResizeObserver(([entry]) => setTimelineView(Math.floor(entry.contentRect.width)));
    observer.observe(timelineRef.current);
    return () => observer.disconnect();
  }, []);

  /** Scale at which the whole project fits the visible timeline. */
  function fitScale() {
    const width = timelineRef.current?.clientWidth || 0;
    if (!width) return DEFAULT_SCALE;
    return clampScale((width - TIMELINE_PAD) / Math.max(duration, 10));
  }

  // When pages are added and overflow the view, zoom out so everything is visible.
  useEffect(() => {
    const added = pages.length > pageCountRef.current;
    pageCountRef.current = pages.length;
    if (added) setTimelineScale((scale) => Math.min(scale, fitScale()));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pages.length]);

  function patchMusic(patch) {
    setMusic((m) => {
      if (!m) return m;
      const next = { ...m, ...patch };
      const clipDur = musicClipDuration(next);
      next.volumeKeyframes = normalizeVolumeKeyframes(next.volumeKeyframes, clipDur, 1);
      return next;
    });
  }

  const musicLocalPlayhead =
    music && playhead >= (music.offset || 0) && playhead < (music.offset || 0) + musicClipDuration(music)
      ? playhead - (music.offset || 0)
      : null;

  useEffect(() => {
    clearTimeout(disposeTimer.current);
    return () => {
      cancelAnimationFrame(rafRef.current);
      window.removeEventListener('pointermove', onPageResizeMove);
      window.removeEventListener('pointerup', onPageResizeUp);
      // Later, because React can mount again right away (StrictMode) and the
      // last save may still need the media.
      disposeTimer.current = setTimeout(history.dispose, 10_000);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Saved projects do not include video posters, and their fonts may not be loaded yet.
  useEffect(() => {
    for (const page of project.pages) {
      if (page.kind === 'video') refreshPagePoster(page.id);
      for (const overlay of page.overlays) {
        if (overlay.text) refreshTextFont(page.id, overlay.id, overlay.text);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);


  useEffect(() => {
    if (isThumbnail || !isLocal) return;
    refreshClipdesk();
    const params = new URLSearchParams(window.location.search);
    if (params.get('from') !== 'clipdesk') return;
    const name = params.get('name');
    const output = params.get('output') || '';
    if (!name) return;
    const key = `${name}::${output}`;
    if (clipdeskImportRef.current === key) return;
    clipdeskImportRef.current = key;
    importClipdeskFile(name, output);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // One-time migrate: old flat envelopes stored absolute volume in points.
  // Envelope is now relative (1 = keep base); base slider owns the overall level.
  useEffect(() => {
    if (!music?.volumeKeyframes?.length) return;
    const kfs = music.volumeKeyframes;
    const first = Number(kfs[0]?.volume);
    if (!Number.isFinite(first) || first >= 0.95) return;
    const flat = kfs.every((k) => Math.abs(Number(k.volume) - first) < 0.02);
    if (!flat) return;
    if (Math.abs(first - Number(music.volume)) > 0.05) return;
    history.silently();
    patchMusic({
      volume: first,
      volumeKeyframes: defaultVolumeKeyframes(musicClipDuration(music), 1),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [music?.id]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !active?.page) return;
    if (activeIsStill) {
      video.pause();
      return;
    }
    if (video.src !== active.page.url) {
      video.src = active.page.url;
    }
    const target = active.page.trimIn + active.localTime;
    if (Math.abs((video.currentTime || 0) - target) > 0.25) {
      video.currentTime = target;
    }
    video.volume = Math.min(1, Math.max(0, active.page.volume));
    // Changing src (or coming from an image page) leaves the element paused.
    if (playing && video.paused && !video.ended) video.play().catch(() => {});
  }, [active?.page?.id, active?.page?.url, active?.page?.volume, active?.localTime, playing]);

  useEffect(() => {
    const audio = musicRef.current;
    if (!audio || !music) return;
    if (audio.src !== music.url) audio.src = music.url;
    const offset = Math.max(0, Number(music.offset) || 0);
    const clipDur = musicClipDuration(music);
    const local = playhead - offset;
    const inRange = playhead >= offset && local >= 0 && local < clipDur;
    const gain = musicGainAt(music, local);
    // HTMLMediaElement.volume caps at 1; >100% still applies on export.
    audio.volume = inRange ? Math.min(1, Math.max(0, gain)) : 0;
    if (!inRange) {
      if (!audio.paused) audio.pause();
      return;
    }
    const musicTime = (Number(music.trimIn) || 0) + local;
    if (Math.abs((audio.currentTime || 0) - musicTime) > 0.25) {
      audio.currentTime = Math.min(music.duration - 0.05, Math.max(0, musicTime));
    }
    if (playing && audio.paused) audio.play().catch(() => {});
  }, [music, playhead, playing]);

  useEffect(() => {
    const video = videoRef.current;
    const audio = musicRef.current;
    if (!playing) {
      video?.pause();
      audio?.pause();
      cancelAnimationFrame(rafRef.current);
      return;
    }
    playOriginRef.current = { wall: performance.now(), head: playhead };
    if (!activeIsStill) video?.play().catch(() => {});
    if (music) audio?.play().catch(() => {});

    const tick = (now) => {
      const next = playOriginRef.current.head + (now - playOriginRef.current.wall) / 1000;
      if (next >= duration) {
        setPlayhead(duration);
        setPlaying(false);
        return;
      }
      setPlayhead(next);
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafRef.current);
    // intentionally not depending on playhead — origin captures start
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, duration, music?.id]);

  function updatePage(id, patch) {
    setPages((prev) =>
      prev.map((page) => {
        if (page.id !== id) return page;
        const next = { ...page, ...patch };
        next.trimIn = Math.max(0, Math.min(Number(next.trimIn) || 0, next.duration - MIN_PAGE_DUR));
        next.trimOut = Math.max(
          next.trimIn + MIN_PAGE_DUR,
          Math.min(Number(next.trimOut) || next.duration, next.duration),
        );
        return next;
      }),
    );
  }

  async function refreshPagePoster(id) {
    const page = pagesRef.current.find((p) => p.id === id);
    if (!page?.url || isStill(page)) return;
    try {
      const posterUrl = await captureVideoFrame(page.url, page.trimIn || 0.15);
      setPages((prev) =>
        prev.map((p) => {
          return p.id === id ? { ...p, posterUrl } : p;
        }),
      );
    } catch {
      /* keep previous poster */
    }
  }

  function onPageResizeMove(e) {
    const drag = pageResizeRef.current;
    if (!drag) return;
    const dt = (e.clientX - drag.startX) / drag.scale;
    if (drag.edge === 'end') {
      const trimOut = Math.max(
        drag.trimIn + MIN_PAGE_DUR,
        Math.min(drag.duration, drag.trimOut + dt),
      );
      updatePage(drag.pageId, { trimOut });
    } else {
      const trimIn = Math.max(
        0,
        Math.min(drag.trimOut - MIN_PAGE_DUR, drag.trimIn + dt),
      );
      updatePage(drag.pageId, { trimIn });
    }
  }

  function onPageResizeUp() {
    const drag = pageResizeRef.current;
    pageResizeRef.current = null;
    window.removeEventListener('pointermove', onPageResizeMove);
    window.removeEventListener('pointerup', onPageResizeUp);
    if (drag?.edge === 'start') refreshPagePoster(drag.pageId);
  }

  function startPageResize(e, page, edge) {
    e.preventDefault();
    e.stopPropagation();
    setSelectedId(page.id);
    pageResizeRef.current = {
      pageId: page.id,
      edge,
      startX: e.clientX,
      scale: timelineScale,
      trimIn: page.trimIn,
      trimOut: page.trimOut,
      duration: page.duration,
    };
    window.addEventListener('pointermove', onPageResizeMove);
    window.addEventListener('pointerup', onPageResizeUp);
  }

  /** Videos and images become pages (or images go on top of overlayPageId); an audio file becomes the music layer. */
  async function onAddFiles(files, overlayPageId = isThumbnail || imagesOnTop ? targetPage?.id : null) {
    setError('');
    setStatus('');
    setAdding(true);
    const created = [];
    const overlays = [];
    const failed = [];
    const audio = [];
    try {
      for (const file of files) {
        const kind = mediaKind(file);
        if (isThumbnail && kind !== 'image') {
          failed.push(`${file.name} (a thumbnail only takes images)`);
          continue;
        }
        if (kind === 'audio') {
          audio.push(file);
          continue;
        }
        try {
          if (kind === 'image' && overlayPageId) overlays.push(await makeOverlayFromFile(file, canvasRatio));
          else if (kind === 'image') created.push(await makeImagePageFromFile(file));
          else if (kind === 'video') created.push(await makePageFromFile(file));
          else failed.push(`${file.name} (unsupported format)`);
        } catch (err) {
          failed.push(`${file.name} (${err.message || 'could not read'})`);
        }
      }
      if (created.length) {
        setPages((prev) => [...prev, ...created]);
        setSelectedId(created[0].id);
        setSelectedOverlayIds([]);
        setPlaying(false);
        setPlayhead(totalDuration(pagesRef.current) + 0.01);
        setStatus(`Added ${created.length} page${created.length === 1 ? '' : 's'}`);
      }
      if (overlays.length) placeOverlays(overlayPageId, overlays);
      if (audio.length) await onAddMusic(audio);
      failed.push(...audio.slice(1).map((file) => `${file.name} (only one music track)`));
      if (failed.length) setError(`Not added: ${failed.join(', ')}`);
    } finally {
      setAdding(false);
    }
  }

  /** Add images to a page and show it. `removeId` drops the page they came from. */
  function placeOverlays(pageId, overlays, removeId = null, select = 'last') {
    const next = pagesRef.current
      .filter((page) => page.id !== removeId)
      .map((page) => (page.id === pageId ? { ...page, overlays: [...page.overlays, ...overlays] } : page));
    setPages(next);
    setSelectedId(pageId);
    setSelectedOverlayIds(select === 'all' ? overlays.map((o) => o.id) : [overlays[overlays.length - 1].id]);
    if (active?.page?.id !== pageId || removeId) {
      setPlaying(false);
      setPlayhead(pageStart(next, pageId) + 0.01);
    }
    setStatus(overlays.length === 1 ? `Added ${overlays[0].name} on top of the page` : `Added ${overlays.length} items on top of the page`);
  }

  /** `at` is the drop point as fractions of the canvas; without it the element is centred. */
  function addElement(element, pageId = targetPage?.id, at = null) {
    if (!pageId) {
      setError('Add a video, an image or a blank page first, then place elements on it');
      return;
    }
    setError('');
    const overlay = makeOverlayFromElement(element, elementColor, canvasRatio);
    if (at) {
      overlay.x += at.x - 0.5;
      overlay.y += at.y - 0.5;
    }
    placeOverlays(pageId, [clampOverlay(overlay, canvasRatio)]);
  }

  function addText(preset) {
    if (!targetPage) return;
    setError('');
    const { color, strokeWidth, background } = preset.text;
    const invisible = targetPage.kind === 'color' && isLightColor(targetPage.color) && !color && !strokeWidth && !background;
    const visible = invisible ? { ...preset, text: { ...preset.text, color: '#111827' } } : preset;
    const overlay = makeOverlayFromText(visible, canvasRatio);
    placeOverlays(targetPage.id, [overlay]);
    refreshTextFont(targetPage.id, overlay.id, overlay.text);
    editText();
  }

  function editText() {
    setTool('edit');
    setTextFocus((n) => n + 1);
  }

  function changeText(pageId, overlay, patch) {
    patchText(pageId, overlay.id, patch);
    refreshTextFont(pageId, overlay.id, { ...overlay.text, ...patch });
  }

  function patchText(pageId, overlayId, patch) {
    setPages((prev) =>
      prev.map((page) =>
        page.id === pageId
          ? {
              ...page,
              overlays: page.overlays.map((o) => (o.id === overlayId ? updateTextOverlay(o, patch, canvasRatio) : o)),
            }
          : page,
      ),
    );
  }

  /** Fonts are fetched on first use; measure and draw again once the real one is there. */
  async function refreshTextFont(pageId, overlayId, text) {
    if (!(await loadTextFont(text))) return;
    history.silently();
    patchText(pageId, overlayId, {});
  }

  function recolorOverlay(pageId, overlay, color) {
    setElementColor(color);
    updateOverlay(pageId, overlay.id, { color, url: elementUrl(overlay.element, color) });
  }

  /** Later overlays are drawn on top. */
  function reorderOverlay(pageId, overlayId, dir) {
    setPages((prev) =>
      prev.map((page) => {
        const index = page.overlays.findIndex((o) => o.id === overlayId);
        const next = index + dir;
        if (page.id !== pageId || index < 0 || next < 0 || next >= page.overlays.length) return page;
        const overlays = [...page.overlays];
        [overlays[index], overlays[next]] = [overlays[next], overlays[index]];
        return { ...page, overlays };
      }),
    );
  }

  function updateOverlay(pageId, overlayId, patch) {
    setPages((prev) =>
      prev.map((page) =>
        page.id === pageId
          ? { ...page, overlays: page.overlays.map((o) => (o.id === overlayId ? { ...o, ...patch } : o)) }
          : page,
      ),
    );
  }

  function removeOverlays(pageId, ids) {
    const targets = pagesRef.current.find((page) => page.id === pageId)?.overlays.filter((o) => ids.includes(o.id));
    if (!targets?.length) return;
    setPages((prev) =>
      prev.map((page) =>
        page.id === pageId ? { ...page, overlays: page.overlays.filter((o) => !ids.includes(o.id)) } : page,
      ),
    );
    setSelectedOverlayIds([]);
    setStatus(targets.length === 1 ? `Deleted ${targets[0].name}` : `Deleted ${targets.length} items`);
  }

  /** Apply changes to several items: [{ id, …changes }]. */
  function patchOverlays(pageId, patches) {
    const byId = new Map(patches.map((patch) => [patch.id, patch]));
    setPages((prev) =>
      prev.map((page) =>
        page.id === pageId
          ? { ...page, overlays: page.overlays.map((o) => (byId.has(o.id) ? { ...o, ...byId.get(o.id) } : o)) }
          : page,
      ),
    );
  }

  /** Select items of the selected page and, if it is not visible now, go to when `shown` appears. */
  function selectItems(ids, shown) {
    setSelectedOverlayIds(ids);
    if (ids.length) setTool('edit');
    if (!shown || !ids.includes(shown.id)) return;
    const pageDur = pageDuration(selected);
    if (active?.page?.id === selected.id && overlayVisibleAt(shown, active.localTime, pageDur)) return;
    seekTo(pageStart(pages, selected.id) + overlayRange(shown, pageDur).start + 0.01);
  }

  /** Right click: act on the whole selection if the item is part of it. */
  function openItemMenu(e, page, overlay) {
    setSelectedId(page.id);
    if (!selectedOverlays.includes(overlay)) setSelectedOverlayIds([overlay.id]);
    openMenu(e, 'overlay');
  }

  /** Resize around the centre so the slider does not shift the image. */
  function resizeOverlay(pageId, overlay, w) {
    const next = { ...overlay, ...scaleAroundCenter(overlay, w, canvasRatio) };
    updateOverlay(pageId, overlay.id, clampOverlay(next, canvasRatio));
  }

  /** Change when an image appears / disappears and show that moment in the preview. */
  function setOverlayTime(page, overlay, edge, seconds) {
    const pageDur = pageDuration(page);
    const { start, end } = overlayRange(overlay, pageDur);
    const pageOffset = pageStart(pages, page.id);
    if (edge === 'start') {
      const next = Math.max(0, Math.min(seconds, end - OVERLAY_MIN_DURATION));
      updateOverlay(page.id, overlay.id, { start: next });
      seekTo(pageOffset + next + 0.01);
    } else {
      const next = Math.min(pageDur, Math.max(seconds, start + OVERLAY_MIN_DURATION));
      // Reaching the end of the page means "until it ends", also if it gets longer later.
      updateOverlay(page.id, overlay.id, { start, end: next >= pageDur - 0.005 ? null : next });
      seekTo(pageOffset + next - 0.02);
    }
  }

  function onCopy(e) {
    // Copying text keeps working as usual.
    if (isTextField(e.target) || window.getSelection()?.toString()) return;
    const id = crypto.randomUUID();
    const count = selectedOverlays.length;
    if (count) copied = { id, overlays: selectedOverlays, pageId: selected.id };
    else if (selected && !isThumbnail) copied = { id, page: selected };
    else return;
    e.preventDefault();
    e.clipboardData.setData(CLIP_TYPE, id);
    setError('');
    if (count > 1) setStatus(`Copied ${count} items`);
    else setStatus(count ? `Copied ${selectedOverlays[0].name}` : `Copied page ${pages.indexOf(selected) + 1}`);
  }

  /** Images from other apps, or something copied in the editor. */
  function onPaste(e) {
    const files = Array.from(e.clipboardData.files);
    const types = e.clipboardData.types;
    if (isTextField(e.target) && types.includes('text/plain')) return;
    const isOwn = types.includes(CLIP_TYPE);
    if (!isOwn && !files.length) return;
    e.preventDefault();
    if (adding || exporting) return;
    // Copied in another tab: only the mark is there, not the content.
    if (!isOwn) onAddFiles(files, targetPage?.id);
    else if (copied?.id === e.clipboardData.getData(CLIP_TYPE)) pasteCopied();
    else setError('That was copied in another tab. Copy it again here');
  }

  function pasteCopied() {
    if (copied.page) {
      if (isThumbnail) setError('A thumbnail has only one page');
      else insertCopy(copied.page, targetPage?.id);
    } else if (!targetPage) {
      setError('Add a video, an image or a blank page first, then paste on it');
    } else {
      // The next paste goes next to this one instead of hiding it.
      copied = { ...copied, ...placeCopies(copied.overlays, copied.pageId, targetPage.id) };
    }
  }

  /** Paste from the menu: there is no paste event, so the browser may ask for permission. */
  async function pasteFromMenu() {
    if (adding || exporting) return;
    try {
      for (const item of await navigator.clipboard.read()) {
        const type = item.types.find((t) => t.startsWith('image/'));
        if (!type) continue;
        // Copying in the editor replaces the clipboard, so an image there is newer.
        const blob = await item.getType(type);
        await onAddFiles([new File([blob], `image.${type.split('/')[1]}`, { type })], targetPage?.id);
        return;
      }
    } catch {
      // Not allowed, or nothing the browser can read: what was copied here still works.
    }
    if (copied) pasteCopied();
    else setError(`There is no image to paste. You can also try ${MOD_KEY}V`);
  }

  function placeCopies(overlays, fromPageId, pageId) {
    const moved =
      fromPageId === pageId
        ? moveItems(overlays, PASTE_OFFSET, PASTE_OFFSET, canvasRatio)
        : overlays.map((o) => ({ ...o, start: 0, end: null })); // their times belong to the other page
    const copies = moved.map((o) => clampOverlay(cloneOverlay(o), canvasRatio));
    setError('');
    placeOverlays(pageId, copies, null, 'all');
    for (const copy of copies) if (copy.text) refreshTextFont(pageId, copy.id, copy.text);
    return { overlays: copies, pageId };
  }

  /** Put a copy of a page after another one, or at the end. */
  function insertCopy(page, afterId) {
    const copy = clonePage(page);
    const next = [...pagesRef.current];
    const index = next.findIndex((p) => p.id === afterId);
    next.splice(index < 0 ? next.length : index + 1, 0, copy);
    setPages(next);
    setSelectedId(copy.id);
    setSelectedOverlayIds([]);
    setPlaying(false);
    setPlayhead(pageStart(next, copy.id) + 0.01);
    setError('');
    setStatus(`Added page ${next.indexOf(copy) + 1}`);
    if (copy.kind === 'video') setTimeout(() => refreshPagePoster(copy.id));
    for (const overlay of copy.overlays) {
      if (overlay.text) refreshTextFont(copy.id, overlay.id, overlay.text);
    }
  }

  function duplicateSelection() {
    if (selectedOverlays.length) placeCopies(selectedOverlays, selected.id, selected.id);
    else if (selected && !isThumbnail) insertCopy(selected, selected.id);
  }

  /** Show a step of the history, at the page where something changed. */
  function restoreStep(target, previous) {
    setPlaying(false);
    setAspect(target.aspect);
    setPages(target.pages);
    setMusic(target.music);
    setError('');
    setExportUrl('');
    for (const page of target.pages) {
      if (page.kind === 'video' && !page.posterUrl) setTimeout(() => refreshPagePoster(page.id));
    }
    const changed = target.pages.findIndex((page, index) => page !== previous.pages[index]);
    const removed = previous.pages.length > target.pages.length ? target.pages.length - 1 : -1;
    const page = target.pages[changed < 0 ? removed : changed];
    const shown = page || target.pages.find((p) => p.id === selectedId) || target.pages[0];
    setSelectedId(shown?.id || null);
    // Select what came back; otherwise keep what is still there.
    const before = previous.pages.find((p) => p.id === shown?.id);
    const back = before ? shown.overlays.filter((o) => !before.overlays.some((b) => b.id === o.id)) : [];
    const kept = shown?.overlays.filter((o) => selectedOverlayIds.includes(o.id)) || [];
    setSelectedOverlayIds((back.length ? back : kept).map((o) => o.id));
    const current = pageAtTime(target.pages, playhead);
    if (shown && current?.page.id !== shown.id) setPlayhead(pageStart(target.pages, shown.id) + 0.01);
    else setPlayhead(Math.min(playhead, totalDuration(target.pages)));
  }

  function travel(direction) {
    if (adding || exporting) return;
    if (history[direction]()) setStatus(direction === 'undo' ? 'Undone' : 'Redone');
  }

  function onShortcut(e) {
    if (e.defaultPrevented || e.altKey || exporting || isTextField(e.target)) return;
    const key = e.key.toLowerCase();
    if (e.metaKey || e.ctrlKey) {
      if (key === 'z' || (key === 'y' && !e.shiftKey)) {
        e.preventDefault();
        travel(key === 'y' || e.shiftKey ? 'redo' : 'undo');
        return;
      }
      if (e.shiftKey) return;
      if (key === 'd') {
        e.preventDefault(); // the browser would add a bookmark
        if (!e.repeat) duplicateSelection();
      } else if (key === 'a' && active?.page.overlays.length) {
        e.preventDefault();
        setSelectedId(active.page.id);
        const visible = active.page.overlays.filter((o) => overlayVisibleAt(o, active.localTime, active.duration));
        setSelectedOverlayIds(visible.map((o) => o.id));
        setTool('edit');
      }
      return;
    }
    if (!selectedOverlays.length) return;
    if (key === 'escape') {
      setSelectedOverlayIds([]);
    } else if (key === 'delete' || key === 'backspace') {
      e.preventDefault();
      removeOverlays(selected.id, selectedOverlayIds);
    } else if (NUDGE[e.key] && e.target === document.body) {
      e.preventDefault();
      patchOverlays(selected.id, moveItems(selectedOverlays, ...NUDGE[e.key], canvasRatio));
    }
  }

  async function setPageImage(id, file) {
    if (mediaKind(file) !== 'image') {
      setError('Use a PNG, JPG, WebP or AVIF image');
      return;
    }
    setError('');
    setAdding(true);
    try {
      const patch = await imageBackground(file);
      if (!pagesRef.current.some((p) => p.id === id)) {
        URL.revokeObjectURL(patch.url); // deleted in the meantime
        return;
      }
      updatePage(id, patch);
    } catch (err) {
      setError(err.message || 'Could not read image');
    } finally {
      setAdding(false);
    }
  }

  function removePageImage(page) {
    updatePage(page.id, plainBackground(page));
  }

  function editBackground() {
    setSelectedOverlayIds([]);
    setTool('edit');
  }

  function openMenu(e, on) {
    e.preventDefault();
    setPlaying(false);
    setMenu({ x: e.clientX, y: e.clientY, on });
  }

  function menuItems() {
    const copy = { label: 'Copy', shortcut: `${MOD_KEY}C`, onSelect: () => document.execCommand('copy') };
    const paste = { label: 'Paste', shortcut: `${MOD_KEY}V`, disabled: adding, onSelect: pasteFromMenu };
    const duplicate = { label: 'Duplicate', shortcut: `${MOD_KEY}D`, onSelect: duplicateSelection };
    const remove = {
      label: 'Delete',
      danger: true,
      onSelect: () => removeOverlays(selected.id, selectedOverlayIds),
    };
    if (menu.on === 'overlay' && selectedOverlays.length > 1) return [copy, paste, duplicate, null, remove];
    if (menu.on === 'overlay' && selectedOverlay) {
      const index = selected.overlays.indexOf(selectedOverlay);
      const reorder = (dir) => () => reorderOverlay(selected.id, selectedOverlay.id, dir);
      return [
        copy,
        paste,
        duplicate,
        null,
        { label: 'Bring forward', disabled: index === selected.overlays.length - 1, onSelect: reorder(1) },
        { label: 'Send backward', disabled: index === 0, onSelect: reorder(-1) },
        null,
        remove,
      ];
    }
    if (!selected) return [paste];
    const background = { label: 'Change background', onSelect: editBackground };
    if (isThumbnail) return [paste, null, background];
    const index = pages.indexOf(selected);
    return [
      { ...copy, label: 'Copy page' },
      paste,
      { ...duplicate, label: 'Duplicate page' },
      null,
      { label: 'Move left', disabled: index === 0, onSelect: () => movePage(selected.id, -1) },
      { label: 'Move right', disabled: index === pages.length - 1, onSelect: () => movePage(selected.id, 1) },
      null,
      background,
      { label: 'Delete page', danger: true, onSelect: () => removePage(selected.id) },
    ];
  }

  const clipboardRef = useRef(null);
  clipboardRef.current = { onCopy, onPaste, onShortcut };
  useEffect(() => {
    const copy = (e) => clipboardRef.current.onCopy(e);
    const paste = (e) => clipboardRef.current.onPaste(e);
    document.addEventListener('copy', copy);
    const shortcut = (e) => clipboardRef.current.onShortcut(e);
    document.addEventListener('paste', paste);
    document.addEventListener('keydown', shortcut);
    return () => {
      document.removeEventListener('copy', copy);
      document.removeEventListener('paste', paste);
      document.removeEventListener('keydown', shortcut);
    };
  }, []);

  /** Drop on the preview: images land on the visible page; other files are added as usual. */
  async function onCanvasDrop(e) {
    e.preventDefault();
    setCanvasDrop(false);
    if (adding) return;
    const pageId = active?.page?.id || null;
    const files = Array.from(e.dataTransfer.files || []);
    const element = getElement(e.dataTransfer.getData(ELEMENT_DRAG_TYPE));
    const rect = e.currentTarget.getBoundingClientRect();
    const dragged = pages.find((page) => page.id === e.dataTransfer.getData(PAGE_DRAG_TYPE));
    if (files.length) {
      await onAddFiles(files, pageId);
    } else if (element) {
      addElement(element, pageId, {
        x: (e.clientX - rect.left) / rect.width,
        y: (e.clientY - rect.top) / rect.height,
      });
    } else if (dragged?.kind === 'image' && pageId && dragged.id !== pageId) {
      // An image page dropped on another page becomes an image on top of it,
      // together with whatever was already on top of it.
      setAdding(true);
      try {
        const overlay = await makeOverlayFromFile(dragged.file, canvasRatio);
        placeOverlays(pageId, [overlay, ...dragged.overlays], dragged.id);
      } catch (err) {
        setError(err.message || 'Could not add image');
      } finally {
        setAdding(false);
      }
    }
  }

  function addBlankPage() {
    const page = makeColorPage('#ffffff');
    setPages((prev) => [...prev, page]);
    setSelectedId(page.id);
    setSelectedOverlayIds([]);
    setPlaying(false);
    setPlayhead(duration + 0.01);
    setTool('edit');
    setError('');
    setStatus('Added a blank page');
  }

  /** Cut out the subject of an image on a page. The original is kept to restore it. */
  async function cutOutOverlay(pageId, overlay) {
    const setProgress = (text) => setCutouts((prev) => ({ ...prev, [overlay.id]: text }));
    setError('');
    setProgress('Starting…');
    try {
      const file = await removeImageBackground(overlay.file, setProgress);
      replaceOverlayFile(pageId, overlay.id, file, overlay.file);
    } catch (err) {
      setError(`Could not remove the background: ${err?.message || 'unknown error'}`);
    } finally {
      setCutouts(({ [overlay.id]: _done, ...rest }) => rest);
    }
  }

  function replaceOverlayFile(pageId, overlayId, file, original) {
    const current = pagesRef.current.find((p) => p.id === pageId)?.overlays.find((o) => o.id === overlayId);
    if (!current) return; // removed in the meantime
    updateOverlay(pageId, overlayId, { file, original, url: URL.createObjectURL(file) });
  }

  async function goHome() {
    // If saving fails the message is shown here, instead of losing the work.
    if (await autosave.flush()) navigate('/');
  }

  async function refreshClipdesk() {
    setClipdesk((prev) => ({ ...prev, loading: true }));
    try {
      const statusRes = await fetch('/api/clipdesk/status');
      const status = await statusRes.json();
      if (!status.available) {
        setClipdesk({
          available: false,
          loading: false,
          importing: false,
          files: [],
          reason: status.reason || 'Clipdesk is offline',
          outputHint: '',
        });
        return;
      }
      const filesRes = await fetch('/api/clipdesk/files');
      const data = await filesRes.json();
      if (!filesRes.ok) throw new Error(data.error || 'Could not list Clipdesk files');
      setClipdesk({
        available: true,
        loading: false,
        importing: false,
        files: data.files || [],
        reason: '',
        outputHint: data.output_hint || data.output_dir || '',
      });
    } catch (err) {
      setClipdesk({
        available: false,
        loading: false,
        importing: false,
        files: [],
        reason: err.message || 'Clipdesk unreachable',
        outputHint: '',
      });
    }
  }

  async function importClipdeskFile(name, output = '') {
    if (!name) return;
    setError('');
    setClipdesk((prev) => ({ ...prev, importing: true }));
    setStatus(`Importing from Clipdesk: ${name}`);
    try {
      const params = new URLSearchParams({ name });
      if (output) params.set('output', output);
      const res = await fetch(`/api/clipdesk/file?${params}`);
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Could not fetch Clipdesk file');
      }
      const blob = await res.blob();
      const type = blob.type || 'video/mp4';
      const file = new File([blob], name, { type });
      const page = await makePageFromFile(file);
      setPages((prev) => [...prev, page]);
      setSelectedId(page.id);
      setStatus(`Added from Clipdesk · ${name}`);
      // Clear deep-link params so refresh doesn't re-import.
      if (window.location.search.includes('from=clipdesk')) {
        window.history.replaceState(window.history.state, '', window.location.pathname);
      }
    } catch (err) {
      setError(err.message || 'Clipdesk import failed');
      setStatus('');
    } finally {
      setClipdesk((prev) => ({ ...prev, importing: false }));
    }
  }

  async function onAddMusic(fileList) {
    setError('');
    const file = Array.from(fileList || [])[0];
    if (!file || !(file.type.startsWith('audio/') || file.type.startsWith('video/'))) {
      setError('Pick an audio file (mp3, wav, m4a…)');
      return;
    }
    try {
      const next = await makeMusicFromFile(file);
      setMusic(next);
      setTool('music');
      setStatus(`Music: ${next.name}`);
    } catch (err) {
      setError(err.message || 'Could not read audio');
    }
  }

  function removePage(id) {
    const index = pages.findIndex((p) => p.id === id);
    if (index < 0) return;
    const next = pages.filter((p) => p.id !== id);
    const neighbor = next[Math.min(index, next.length - 1)] || null;
    setPages(next);
    setSelectedId((cur) => (cur === id ? neighbor?.id || null : cur));
    setPlaying(false);
    setStatus('Page deleted');
  }

  function movePageTo(id, next) {
    setPages((prev) => {
      const index = prev.findIndex((p) => p.id === id);
      if (index < 0 || next < 0 || next >= prev.length || next === index) return prev;
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(next, 0, item);
      return copy;
    });
  }

  function movePage(id, dir) {
    movePageTo(id, pages.findIndex((p) => p.id === id) + dir);
  }

  function seekTo(time) {
    setPlaying(false);
    setPlayhead(Math.max(0, Math.min(duration, time)));
  }

  /** The project name, without the characters that file systems reject. */
  function downloadName(extension) {
    return `${name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'keeframe'}.${extension}`;
  }

  function triggerDownload(url, filename) {
    const a = document.createElement('a');
    a.href = url;
    a.download = filename || 'keeframe-video.mp4';
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  function exportAs({ type, pageIds, ...options }) {
    const chosen = pagesRef.current.filter((page) => pageIds.includes(page.id));
    if (!chosen.length || exporting) return;
    if (type === 'mp4') exportProject(chosen, options.resolution);
    else exportImages(chosen, type, options);
  }

  async function exportProject(chosen, qualityId) {
    const qualityMeta = EXPORT_QUALITIES.find((q) => q.id === qualityId) || EXPORT_QUALITIES[0];
    // With only some pages, the music starts where the first one does.
    const track = music && musicFrom(music, pageStart(pages, chosen[0].id));
    setExportProgress(null);
    setExporting(true);
    setError('');
    setStatus(`Exporting ${qualityMeta.label} (${qualityMeta.sizes[aspect]})…`);
    setExportUrl('');
    try {
      const form = new FormData();
      const project = {
        aspect,
        quality: qualityId,
        pages: chosen.map((page, index) => ({
          field: `page_${index}`,
          kind: page.kind,
          color: pageColor(page),
          fit: page.fit,
          trimIn: page.trimIn,
          trimOut: page.trimOut,
          volume: page.volume,
          overlays: page.overlays.map((overlay, n) => ({
            field: `overlay_${index}_${n}`,
            x: overlay.x,
            y: overlay.y,
            w: overlay.w,
            rotation: overlay.rotation,
            ...overlayRange(overlay, pageDuration(page)),
          })),
        })),
        music: track
          ? {
              field: 'music',
              volume: track.volume,
              trimIn: track.trimIn || 0,
              trimOut: track.trimOut ?? track.duration,
              offset: track.offset || 0,
              volumeKeyframes: normalizeVolumeKeyframes(
                track.volumeKeyframes,
                musicClipDuration(track),
                1,
              ),
            }
          : null,
      };
      form.append('project', JSON.stringify(project));
      for (const [index, page] of chosen.entries()) {
        if (page.file) form.append(`page_${index}`, page.file, page.name);
        for (const [n, overlay] of page.overlays.entries()) {
          const pixelWidth = overlay.w * aspectMeta.width;
          let { file } = overlay;
          if (overlay.text) file = await rasterizeText(overlay.text, pixelWidth);
          else if (overlay.element) file = await rasterizeElement(overlay.element, overlay.color, pixelWidth);
          form.append(`overlay_${index}_${n}`, file, file.name);
        }
      }
      if (track) form.append('music', music.file, music.name);

      const data = await exportVideo(form, setStatus);
      setExportUrl(data.url);
      const filename = downloadName('mp4');
      setStatus(`Downloaded ${filename} · ${data.width}×${data.height}`);
      triggerDownload(data.url, filename);
    } catch (err) {
      setError(err.message || 'Export failed');
      setStatus('');
    } finally {
      setExporting(false);
    }
  }

  /** One image, or a ZIP with one per page. The page in the preview is saved as it looks now. */
  async function exportImages(chosen, type, { scale, quality, transparent }) {
    const width = aspectMeta.width * scale;
    const height = aspectMeta.height * scale;
    const mime = type === 'png' ? 'image/png' : 'image/jpeg';
    const current = active && { id: active.page.id, time: active.localTime };
    setPlaying(false);
    setExportProgress(0);
    setExporting(true);
    setError('');
    setStatus('');
    setExportUrl('');
    try {
      const files = {};
      let blob;
      for (const [index, page] of chosen.entries()) {
        if (chosen.length > 1) setStatus(`Image ${index + 1} of ${chosen.length}…`);
        const localTime = page.id === current?.id ? current.time : fullestMoment(page);
        const canvas = await composeFrame({ page, width, height, localTime, transparent: transparent && type === 'png' });
        blob = await canvasToBlob(canvas, mime, quality);
        if (chosen.length > 1) {
          const number = String(pages.indexOf(page) + 1).padStart(String(pages.length).length, '0');
          files[`${number}.${type}`] = new Uint8Array(await blob.arrayBuffer());
        }
        setExportProgress((index + 1) / chosen.length);
      }
      if (chosen.length > 1) {
        const { zipSync } = await import('fflate');
        // The images are already compressed.
        blob = new Blob([zipSync(files, { level: 0 })], { type: 'application/zip' });
      }
      const url = URL.createObjectURL(blob);
      const filename = downloadName(chosen.length > 1 ? 'zip' : type);
      triggerDownload(url, filename);
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      setStatus(`Downloaded ${filename} · ${width}×${height}`);
    } catch (err) {
      setError(err?.message || 'Could not export the image');
    } finally {
      setExporting(false);
    }
  }

  const timelineWidth = Math.max(timelineView, Math.floor(duration * timelineScale) + TIMELINE_PAD);
  const timelineSeconds = timelineWidth / timelineScale;
  const tickStep = TICK_STEPS.find((step) => step * timelineScale >= 44) || TICK_STEPS[TICK_STEPS.length - 1];

  const timelineBlock = (
    <div ref={timelineRef} className="overflow-x-auto">
      <div style={{ width: timelineWidth }} className="relative select-none min-w-full">
        <div
          data-testid="ruler"
          className="h-6 border-b border-gray-200 dark:border-gray-700 relative mb-1.5 cursor-pointer"
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            seekTo((e.clientX - rect.left) / timelineScale);
          }}
        >
          {Array.from({ length: Math.floor(timelineSeconds / tickStep) + 1 }).map((_, i) => (
            <div
              key={i}
              className="absolute top-0 bottom-0 border-l border-gray-200 dark:border-gray-700 text-[10px] text-gray-400 pl-1"
              style={{ left: i * tickStep * timelineScale }}
            >
              {formatTick(i * tickStep)}
            </div>
          ))}
        </div>

        <div data-testid="page-track" className="relative h-20 mb-1.5 rounded-lg bg-gray-50 dark:bg-gray-900/40 border border-gray-200/80 dark:border-gray-700/80">
          {pages.reduce(
            (acc, page, index) => {
              const left = acc.offset;
              const width = pageDuration(page) * timelineScale;
              const thumb = thumbs[page.id];
              const roomy = width >= 56;
              const resizable = width >= 20;
              acc.nodes.push(
                <div
                  key={page.id}
                  draggable
                  onDragStart={(e) => {
                    // The trim handles live inside this element.
                    if (pageResizeRef.current) {
                      e.preventDefault();
                      return;
                    }
                    e.dataTransfer.effectAllowed = 'move';
                    e.dataTransfer.setData(PAGE_DRAG_TYPE, page.id);
                  }}
                  onDragOver={(e) => {
                    if (e.dataTransfer.types.includes(PAGE_DRAG_TYPE)) e.preventDefault();
                  }}
                  onDrop={(e) => {
                    const id = e.dataTransfer.getData(PAGE_DRAG_TYPE);
                    if (!id) return;
                    e.preventDefault();
                    movePageTo(id, index);
                  }}
                  onContextMenu={(e) => {
                    setSelectedId(page.id);
                    setSelectedOverlayIds([]);
                    if (active?.page.id !== page.id) seekTo(left / timelineScale + 0.01);
                    openMenu(e, 'page');
                  }}
                  className={`absolute top-1 bottom-1 rounded-md overflow-hidden border group ${
                    selectedId === page.id
                      ? 'border-violet-500 ring-2 ring-violet-500/30'
                      : 'border-gray-300 dark:border-gray-600'
                  }`}
                  style={{
                    left,
                    // Exact width: a minimum would overlap the next page when zoomed out.
                    width: Math.max(2, width),
                    // Repeated like a film strip, so long pages are not stretched.
                    backgroundColor: page.color || '#1f2937',
                    backgroundImage: `linear-gradient(180deg, rgba(15,23,42,0.45), rgba(15,23,42,0) 55%)${thumb ? `, url(${thumb})` : ''}`,
                    backgroundSize: '100% 100%, auto 100%',
                    backgroundRepeat: 'no-repeat, repeat-x',
                  }}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedId(page.id);
                      setSelectedOverlayIds([]);
                      seekTo(left / timelineScale + 0.01);
                    }}
                    onDoubleClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      removePage(page.id);
                    }}
                    className={`absolute inset-0 flex flex-col items-start text-left ${roomy ? 'px-2 py-1 pr-7 pl-2' : ''}`}
                    aria-label={`Select page ${index + 1}`}
                    title={`${page.name} — ${isStill(page) ? 'drag right edge to set duration' : 'drag edges to trim'} · drag to reorder · double-click to delete`}
                  >
                    {roomy && (
                      <>
                        <span className="block w-fit max-w-full rounded bg-black/60 px-1 text-[10px] text-white truncate">Page {index + 1}{page.kind === 'image' ? ' · Image' : ''}{page.overlays.length ? ` · +${page.overlays.length}` : ''}</span>
                        <span className="block w-fit mt-0.5 rounded bg-black/60 px-1 text-[10px] text-white">{formatTime(pageDuration(page))}</span>
                      </>
                    )}
                  </button>
                  {resizable && !isStill(page) && (
                    <button
                      type="button"
                      className="absolute top-0.5 left-0 z-20 h-full w-2 cursor-ew-resize bg-white/0 hover:bg-violet-400/70"
                      title="Trim start (make shorter/longer)"
                      aria-label={`Resize start of page ${index + 1}`}
                      onPointerDown={(e) => startPageResize(e, page, 'start')}
                    />
                  )}
                  {resizable && (
                    <button
                      type="button"
                      className="absolute top-0.5 right-0 z-20 h-full w-2 cursor-ew-resize bg-white/0 hover:bg-violet-400/70"
                      title="Trim end (make shorter/longer)"
                      aria-label={`Resize end of page ${index + 1}`}
                      onPointerDown={(e) => startPageResize(e, page, 'end')}
                    />
                  )}
                  {roomy && (
                    <button
                      type="button"
                      className="absolute top-1 right-2.5 z-10 w-5 h-5 rounded bg-black/55 text-white/90 text-xs leading-none hover:bg-red-600"
                      title="Delete page"
                      aria-label={`Delete page ${index + 1}`}
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        removePage(page.id);
                      }}
                    >
                      ×
                    </button>
                  )}
                </div>,
              );
              acc.offset += width;
              return acc;
            },
            { offset: 0, nodes: [] },
          ).nodes}
        </div>

        {showTracks && selected?.overlays.length > 0 && (
          <OverlayTracks
            key={selected.id}
            page={selected}
            left={pageStart(pages, selected.id) * timelineScale}
            playheadTime={active?.page.id === selected.id ? active.localTime : null}
            scale={timelineScale}
            selectedIds={selectedOverlayIds}
            onSelect={selectItems}
            onRetime={(patches, time) => {
              patchOverlays(selected.id, patches);
              seekTo(pageStart(pages, selected.id) + time);
            }}
            onMenu={(e, overlay) => openItemMenu(e, selected, overlay)}
          />
        )}

        <div className={`relative ${music ? 'h-12' : 'h-8'} rounded-lg bg-violet-500/10 border border-violet-400/40`}>
          {music ? (
            <div
              className="absolute top-0.5 bottom-0.5 rounded-md overflow-hidden border border-violet-300/50 bg-violet-600/40"
              style={{
                left: Math.max(0, (music.offset || 0) * timelineScale),
                width: Math.max(48, musicClipDuration(music) * timelineScale),
              }}
            >
              <div className="absolute top-0 left-0 right-0 z-10 px-1.5 py-0.5 text-[9px] text-white/90 truncate pointer-events-none">
                Music · {formatTime(musicClipDuration(music))} @ {formatTime(music.offset || 0)}
              </div>
              <div className="absolute inset-0 pt-3">
                <VolumeEnvelope
                  variant="track"
                  duration={musicClipDuration(music)}
                  keyframes={music.volumeKeyframes}
                  fallbackVolume={1}
                  playheadLocal={musicLocalPlayhead}
                  widthPx={Math.max(48, musicClipDuration(music) * timelineScale)}
                  heightPx={30}
                  onChange={(volumeKeyframes) => patchMusic({ volumeKeyframes })}
                />
              </div>
            </div>
          ) : (
            <p className="absolute inset-0 flex items-center justify-center text-xs text-violet-400/80">
              Music layer (empty)
            </p>
          )}
        </div>

        <div
          className="absolute top-0 bottom-0 w-px bg-gray-900 dark:bg-white pointer-events-none z-10"
          style={{ left: playhead * timelineScale }}
        >
          <div
            // Centred on the line, without going past the left edge.
            style={{ transform: `translateX(max(-50%, ${-playhead * timelineScale}px))` }}
            className="absolute top-0 left-0 px-1.5 py-0.5 rounded bg-gray-900 dark:bg-white text-[10px] text-white dark:text-gray-900 whitespace-nowrap">
            {active ? `Page ${active.index + 1}` : formatTime(playhead)}
          </div>
        </div>
      </div>
    </div>
  );

  const pageNumber = targetPage ? pages.indexOf(targetPage) + 1 : null;
  const tools = TOOLS.filter((item) => !(isThumbnail && item.videoOnly));
  const toolLabel = tools.find((item) => item.id === tool)?.label;
  const smallButton = 'btn-xs border border-gray-200 dark:border-gray-700';

  /** Everything placed on the selected page, to pick one that is hidden or covered. */
  const layerList = selected?.overlays.length > 0 && (
    <div>
      <p className="text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1.5">
        {isThumbnail ? 'Layers' : 'On top of this page'}
      </p>
      <div className="flex flex-wrap gap-1.5">
        {selected.overlays.map((overlay) => (
          <button
            key={overlay.id}
            type="button"
            title={overlay.name}
            aria-label={`Select ${overlay.text ? 'text' : 'image'} ${overlay.name}`}
            aria-pressed={selectedOverlayIds.includes(overlay.id)}
            onClick={(e) => {
              const others = selectedOverlayIds.filter((id) => id !== overlay.id);
              if (!e.shiftKey && !e.metaKey && !e.ctrlKey) selectItems([overlay.id], overlay);
              else selectItems(selectedOverlayIds.includes(overlay.id) ? others : [...others, overlay.id], overlay);
            }}
            className={`w-10 h-10 rounded-md bg-gray-500 overflow-hidden border-2 ${
              selectedOverlayIds.includes(overlay.id) ? 'border-violet-500' : 'border-transparent'
            }`}
          >
            {overlay.text ? (
              <TextCanvas text={overlay.text} pixelWidth={80} className="w-full h-full object-contain" />
            ) : (
              <img src={overlay.url} alt="" className="w-full h-full object-contain" />
            )}
          </button>
        ))}
      </div>
    </div>
  );

  const overlaySettings = selectedOverlay && (
    <>
      {selectedOverlay.text && (
        <TextEditor
          key={selectedOverlay.id}
          text={selectedOverlay.text}
          fontSize={textFontSize(selectedOverlay) * aspectMeta.width}
          focusRequest={textFocus}
          handledFocus={handledFocus}
          onChange={(patch) => changeText(selected.id, selectedOverlay, patch)}
          onFontSize={(pixels) =>
            resizeOverlay(selected.id, selectedOverlay, textOverlayWidth(selectedOverlay, pixels / aspectMeta.width))
          }
        />
      )}
      <OverlayControls
        overlay={selectedOverlay}
        pageDur={pageDuration(selected)}
        showTiming={!isThumbnail}
        playheadTime={active?.page?.id === selected.id ? active.localTime : null}
        canMoveBack={selected.overlays.indexOf(selectedOverlay) > 0}
        canMoveForward={selected.overlays.indexOf(selectedOverlay) < selected.overlays.length - 1}
        cutout={cutouts[selectedOverlay.id]}
        onTime={(edge, seconds) => setOverlayTime(selected, selectedOverlay, edge, seconds)}
        onColor={(color) => recolorOverlay(selected.id, selectedOverlay, color)}
        onSize={(w) => resizeOverlay(selected.id, selectedOverlay, w)}
        onRotate={(rotation) => updateOverlay(selected.id, selectedOverlay.id, { rotation })}
        onReorder={(dir) => reorderOverlay(selected.id, selectedOverlay.id, dir)}
        onRemove={() => removeOverlays(selected.id, [selectedOverlay.id])}
        onRemoveBackground={() => cutOutOverlay(selected.id, selectedOverlay)}
        onRestoreOriginal={() => replaceOverlayFile(selected.id, selectedOverlay.id, selectedOverlay.original, null)}
      />
    </>
  );

  const groupSettings = selectedOverlays.length > 1 && (
    <div className="space-y-2" data-testid="group-settings">
      <p className="text-xs font-semibold text-gray-600 dark:text-gray-300">{selectedOverlays.length} items selected</p>
      <p className="text-[11px] text-gray-400">
        Drag them to move them together, or a corner to resize them. Shift + click adds or removes one.
      </p>
      <div className="flex items-center justify-between">
        <button type="button" className={smallButton} onClick={duplicateSelection}>
          Duplicate
        </button>
        <button
          type="button"
          className="text-xs text-red-500"
          onClick={() => removeOverlays(selected.id, selectedOverlayIds)}
        >
          Delete {selectedOverlays.length} items
        </button>
      </div>
    </div>
  );

  const pageSettings = selected && !selectedOverlays.length && (
    <div className="space-y-3">
      <p className="text-xs font-semibold text-gray-600 dark:text-gray-300 truncate" title={selected.name}>
        {isThumbnail ? 'Page' : `Page ${pageNumber} · ${selected.name}`}
      </p>
      <PageBackground
        page={selected}
        disabled={adding}
        onColor={(color) => updatePage(selected.id, { color })}
        onFit={(fit) => updatePage(selected.id, { fit })}
        onImage={(file) => setPageImage(selected.id, file)}
        onRemoveImage={() => removePageImage(selected)}
      />
      {isThumbnail ? (
        <p className="text-[11px] text-gray-400">Click something in the preview to edit it.</p>
      ) : (
        <>
          {isStill(selected) ? (
            <SecondsField
              key={selected.id}
              label="Duration (s)"
              min={MIN_PAGE_DUR}
              max={IMAGE_MAX_DURATION}
              value={pageDuration(selected)}
              onCommit={(seconds) => updatePage(selected.id, { trimOut: seconds })}
            />
          ) : (
            <>
              <div className="grid grid-cols-2 gap-2">
                <SecondsField
                  key={`${selected.id}-in`}
                  label="Cut start (s)"
                  min={0}
                  max={selected.duration}
                  value={selected.trimIn}
                  onCommit={(trimIn) => {
                    updatePage(selected.id, { trimIn });
                    setTimeout(() => refreshPagePoster(selected.id));
                  }}
                />
                <SecondsField
                  key={`${selected.id}-out`}
                  label="Cut end (s)"
                  min={MIN_PAGE_DUR}
                  max={selected.duration}
                  value={selected.trimOut}
                  onCommit={(trimOut) => updatePage(selected.id, { trimOut })}
                />
              </div>
              <p className="text-[11px] text-gray-400">
                Uses {formatTime(pageDuration(selected))} of {formatTime(selected.duration)}. You can also drag the
                edges of the page in the timeline.
              </p>
              <VolumeSlider
                label="Video volume"
                value={selected.volume}
                onChange={(volume) => updatePage(selected.id, { volume })}
              />
            </>
          )}
          <div className="flex gap-2">
            <button
              type="button"
              aria-label="Move page earlier"
              className={smallButton}
              onClick={() => movePage(selected.id, -1)}
            >
              ←
            </button>
            <button
              type="button"
              aria-label="Move page later"
              className={smallButton}
              onClick={() => movePage(selected.id, 1)}
            >
              →
            </button>
            <button type="button" className="ml-auto text-xs text-red-500" onClick={() => removePage(selected.id)}>
              Delete page
            </button>
          </div>
        </>
      )}
    </div>
  );

  const panels = {
    media: () => (
      <MediaPanel
        adding={adding}
        hasMusic={Boolean(music)}
        imagesOnly={isThumbnail}
        clipdesk={isLocal ? clipdesk : null}
        targetPage={pageNumber}
        imagesOnTop={imagesOnTop}
        onImagesOnTop={setImagesOnTop}
        onAddFiles={(files) => onAddFiles(files)}
        onAddMusic={onAddMusic}
        onAddBlank={addBlankPage}
        onImportClipdesk={(file) => importClipdeskFile(file)}
        onRefreshClipdesk={refreshClipdesk}
      />
    ),
    text: () => <TextPanel targetPage={pageNumber} onAdd={addText} />,
    elements: () => (
      <ElementsPanel targetPage={pageNumber} color={elementColor} onAdd={(element) => addElement(element)} />
    ),
    music: () => (
      <MusicPanel
        music={music}
        disabled={adding}
        onAdd={onAddMusic}
        onChange={patchMusic}
        onRemove={() => setMusic(null)}
      />
    ),
    format: () => (
      <div className="grid grid-cols-2 gap-2">
        {Object.entries(ASPECTS).map(([key, meta]) => (
          <button
            key={key}
            type="button"
            aria-pressed={aspect === key}
            onClick={() => setAspect(key)}
            className={`text-xs rounded-lg border px-2 py-3 ${
              aspect === key
                ? 'border-violet-500 bg-violet-500/10 text-violet-700 dark:text-violet-300'
                : 'border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300'
            }`}
          >
            {meta.label}
          </button>
        ))}
      </div>
    ),
    edit: () => (
      <div className="space-y-4">
        {selectedOverlays.length > 0 && (
          <button
            type="button"
            className="text-xs text-violet-600 dark:text-violet-300"
            onClick={() => setSelectedOverlayIds([])}
          >
            ← {isThumbnail ? 'Background' : 'Page settings'}
          </button>
        )}
        {layerList}
        {overlaySettings}
        {groupSettings}
        {pageSettings}
        {!selected && <p className="text-xs text-gray-400">Select a page or something in the preview to edit it.</p>}
      </div>
    ),
  };

  return (
    <div className="min-h-[100dvh] lg:h-[100dvh] flex flex-col bg-gray-100 dark:bg-gray-900">
      <header className="h-14 shrink-0 flex items-center gap-3 px-3 bg-white dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700/60 relative z-30">
        <button
          type="button"
          onClick={goHome}
          className="btn-sm shrink-0 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200 hover:border-violet-400"
        >
          ← Projects
        </button>
        <input
          type="text"
          value={name}
          maxLength={80}
          aria-label="Project name"
          onChange={(e) => setName(e.target.value)}
          onBlur={() => !name.trim() && setName(project.name)}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          className="min-w-0 w-64 rounded-md border border-transparent hover:border-gray-300 dark:hover:border-gray-600 focus:border-violet-500 bg-transparent px-2 py-1 text-sm font-semibold text-gray-800 dark:text-gray-100"
        />
        <span
          data-testid="save-state"
          title={autosave.message}
          className={`text-xs shrink-0 ${autosave.state === 'error' ? 'text-red-500' : 'text-gray-400'}`}
        >
          {SAVE_LABELS[autosave.state]}
        </span>
        <div className="flex gap-1 shrink-0">
          {[
            ['undo', 'Undo', `${MOD_KEY}Z`, history.canUndo, 'M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3'],
            ['redo', 'Redo', MOD_KEY === '⌘' ? '⇧⌘Z' : 'Ctrl+Y', history.canRedo, 'm15 14 5-5-5-5M20 9H10a6 6 0 0 0 0 12h3'],
          ].map(([direction, label, shortcut, enabled, icon]) => (
            <button
              key={direction}
              type="button"
              aria-label={label}
              title={`${label} (${shortcut})`}
              disabled={!enabled || adding || exporting}
              onClick={() => travel(direction)}
              className="p-1.5 rounded-lg text-gray-600 dark:text-gray-300 enabled:hover:bg-gray-100 dark:enabled:hover:bg-gray-700/50 disabled:opacity-30"
            >
              <svg
                viewBox="0 0 24 24"
                className="w-4 h-4"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d={icon} />
              </svg>
            </button>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-2 shrink-0">
          <ThemeToggle />
          <div className="relative" data-export>
            <button
              type="button"
              disabled={!pages.length}
              aria-expanded={exportOpen}
              onClick={() => setExportOpen((o) => !o)}
              className="btn-sm px-4 bg-violet-500 hover:bg-violet-600 text-white disabled:opacity-50"
            >
              {exporting ? 'Exporting…' : 'Export'}
            </button>
            {exportOpen && pages.length > 0 && (
              <ExportPanel
                pages={pages}
                currentId={active?.page.id || pages[0].id}
                aspect={aspect}
                size={aspectMeta}
                isThumbnail={isThumbnail}
                isLocal={isLocal}
                exporting={exporting}
                progress={exportProgress}
                status={status}
                error={error}
                onExport={exportAs}
                onClose={() => setExportOpen(false)}
              />
            )}
          </div>
        </div>
      </header>

      <div className="flex-1 min-h-0 flex flex-col lg:flex-row">
        <nav
          aria-label="Tools"
          className="shrink-0 flex lg:flex-col gap-1 p-1.5 bg-white dark:bg-gray-800 border-b lg:border-b-0 lg:border-r border-gray-200 dark:border-gray-700/60"
        >
          {tools.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={tool === item.id}
              onClick={() => setTool((current) => (current === item.id ? null : item.id))}
              className={`flex-1 lg:flex-none lg:w-16 py-2 rounded-lg flex flex-col items-center gap-1 text-[11px] transition ${
                tool === item.id
                  ? 'bg-violet-500/15 text-violet-700 dark:text-violet-300'
                  : 'text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700/50'
              }`}
            >
              <svg
                viewBox="0 0 24 24"
                className="w-5 h-5"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d={item.icon} />
              </svg>
              {item.label}
            </button>
          ))}
        </nav>

        {tool && (
          <aside
            aria-label={toolLabel}
            className="shrink-0 lg:w-72 max-h-[50vh] lg:max-h-none overflow-y-auto p-3 bg-white dark:bg-gray-800 border-b lg:border-b-0 lg:border-r border-gray-200 dark:border-gray-700/60"
          >
            <h2 className="text-sm font-semibold text-gray-800 dark:text-gray-100 mb-3">{toolLabel}</h2>
            {panels[tool]()}
          </aside>
        )}

        <main className="flex-1 min-w-0 min-h-0 flex flex-col gap-2 p-2">
          <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200/60 dark:border-gray-700/60 p-2 flex flex-col lg:flex-1 lg:min-h-0">
            <div className="flex items-center gap-3 mb-1.5 text-xs min-h-6" role="status">
              <p className="text-gray-500 dark:text-gray-400 shrink-0">
                {aspectMeta.width}×{aspectMeta.height}
                {active && !isThumbnail ? ` · Page ${active.index + 1}` : ''}
              </p>
              {(error || autosave.message) && (
                <p className="text-red-500 truncate" title={error || autosave.message}>
                  {error || autosave.message}
                </p>
              )}
              {status && (
                <p className="text-gray-600 dark:text-gray-300 truncate" title={status}>
                  {status}
                </p>
              )}
              {exportUrl && (
                <button
                  type="button"
                  className="text-violet-500 underline shrink-0"
                  onClick={() => triggerDownload(exportUrl, downloadName('mp4'))}
                >
                  Download again
                </button>
              )}
              <div className="ml-auto flex items-center gap-1 shrink-0">
                <button type="button" className={smallButton} onClick={() => bumpZoom(-0.1)} aria-label="Zoom out">
                  −
                </button>
                <button
                  type="button"
                  className={`${smallButton} min-w-14`}
                  onClick={() => setPreviewZoom(1)}
                  title="Fit to the panel (Ctrl + scroll also zooms)"
                >
                  {Math.round(zoom * 100)}%
                </button>
                <button type="button" className={smallButton} onClick={() => bumpZoom(0.1)} aria-label="Zoom in">
                  +
                </button>
              </div>
            </div>

            <div
              className="relative w-full h-[45vh] lg:h-auto lg:flex-1 lg:min-h-0 rounded-lg bg-gray-950 overflow-hidden"
              style={{ containerType: 'size' }}
            >
              <div
                className="absolute inset-0 overflow-auto"
                onWheel={(e) => {
                  if (!(e.ctrlKey || e.metaKey)) return;
                  e.preventDefault();
                  bumpZoom(e.deltaY < 0 ? 0.08 : -0.08);
                }}
              >
                <div
                  data-testid="stage"
                  className="w-max min-w-full min-h-full grid place-items-center p-2 select-none"
                  // The space around the page also starts a selection.
                  onPointerDown={(e) => e.target === e.currentTarget && layerRef.current?.startMarquee(e)}
                >
                  <div
                    data-testid="canvas"
                    className={`relative bg-black overflow-hidden shadow-lg ${canvasDrop ? 'ring-2 ring-violet-500' : ''}`}
                    style={{
                      // 100% zoom = largest size that fits the panel.
                      width: `calc(min(100cqw - 18px, (100cqh - 18px) * ${canvasRatio}) * ${zoom})`,
                      aspectRatio: `${aspectMeta.width} / ${aspectMeta.height}`,
                      backgroundColor: active?.page?.color,
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setCanvasDrop(true);
                    }}
                    onDragLeave={(e) => {
                      if (!e.currentTarget.contains(e.relatedTarget)) setCanvasDrop(false);
                    }}
                    onDrop={onCanvasDrop}
                    onContextMenu={(e) => {
                      setSelectedOverlayIds([]);
                      if (active) setSelectedId(active.page.id);
                      openMenu(e, 'canvas');
                    }}
                  >
                    <video
                      ref={videoRef}
                      className={`absolute inset-0 w-full h-full object-contain ${activeIsStill ? 'invisible' : ''}`}
                      playsInline
                      muted={false}
                    />
                    {active?.page?.kind === 'image' && (
                      <img
                        src={active.page.url}
                        alt={active.page.name}
                        draggable={false}
                        className={`absolute inset-0 w-full h-full ${active.page.fit === 'cover' ? 'object-cover' : 'object-contain'}`}
                      />
                    )}
                    {active && (
                      <OverlayLayer
                        ref={layerRef}
                        overlays={active.page.overlays.filter((o) => overlayVisibleAt(o, active.localTime, active.duration))}
                        canvasRatio={canvasRatio}
                        selectedIds={selectedOverlayIds}
                        onSelect={(ids) => {
                          setSelectedId(active.page.id);
                          setSelectedOverlayIds(ids);
                          if (!ids.length) return;
                          setPlaying(false);
                          setTool('edit');
                        }}
                        onEditText={editText}
                        onChange={(items) =>
                          // Only the position: something else may have changed during the drag.
                          patchOverlays(active.page.id, items.map(({ id, x, y, w, rotation }) => ({ id, x, y, w, rotation })))
                        }
                        onRemove={(ids) => removeOverlays(active.page.id, ids)}
                        onMenu={(e, overlay) => openItemMenu(e, active.page, overlay)}
                      />
                    )}
                    {!pages.length && (
                      <div className="absolute inset-0 flex items-center justify-center text-xs text-gray-400 p-4 text-center">
                        Add a video, an image or a blank page to start
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
            <audio ref={musicRef} preload="auto" className="hidden" />
          </div>

          {!isThumbnail && (
            <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200/60 dark:border-gray-700/60 px-3 py-2 lg:shrink-0">
              <div className="flex items-center justify-between gap-3 mb-1.5">
                <div className="flex items-center gap-3 min-w-0">
                  <button
                    type="button"
                    disabled={!pages.length || exporting}
                    onClick={() => setPlaying((p) => !p)}
                    className="btn-sm bg-violet-500 hover:bg-violet-600 text-white disabled:opacity-50 px-6"
                  >
                    {playing ? 'Pause' : 'Play'}
                  </button>
                  <span className="text-xs text-gray-500 dark:text-gray-400 whitespace-nowrap tabular-nums">
                    {formatTime(playhead)} / {formatTime(duration)}
                  </span>
                  <span className="hidden xl:block text-[11px] text-gray-400 truncate">
                    Drag pages to reorder · drag edges to trim · drop or paste images on the preview
                  </span>
                </div>
                <div className="flex items-center gap-1">
                  {selected?.overlays.length > 0 && (
                    <button
                      type="button"
                      className={`${smallButton} mr-2`}
                      aria-pressed={showTracks}
                      onClick={() => setShowTracks((shown) => !shown)}
                    >
                      {showTracks ? 'Hide' : 'Show'} items ({selected.overlays.length})
                    </button>
                  )}
                  <button
                    type="button"
                    className={smallButton}
                    onClick={() => setTimelineScale((scale) => clampScale(scale / 1.4))}
                    aria-label="Zoom out timeline"
                  >
                    −
                  </button>
                  <button
                    type="button"
                    className={smallButton}
                    onClick={() => setTimelineScale(fitScale())}
                    title="Show the whole project"
                  >
                    Fit
                  </button>
                  <button
                    type="button"
                    className={smallButton}
                    onClick={() => setTimelineScale((scale) => clampScale(scale * 1.4))}
                    aria-label="Zoom in timeline"
                  >
                    +
                  </button>
                </div>
              </div>
              {timelineBlock}
            </div>
          )}
        </main>
      </div>
      {menu && (
        <ContextMenu
          key={`${menu.x},${menu.y},${menu.on}`}
          x={menu.x}
          y={menu.y}
          label={menu.on === 'overlay' ? 'Item' : 'Page'}
          items={menuItems()}
          onClose={() => setMenu(null)}
        />
      )}
    </div>
  );
}

export default VideoEditor;
