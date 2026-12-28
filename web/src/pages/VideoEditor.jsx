import React, { useEffect, useMemo, useRef, useState } from 'react';
import AppShell from '../components/AppShell';
import CollapsiblePanel from '../components/CollapsiblePanel';
import ColorPicker from '../components/ColorPicker';
import ElementsPanel from '../components/ElementsPanel';
import MediaPanel from '../components/MediaPanel';
import OverlayLayer from '../components/OverlayLayer';
import TextCanvas from '../components/TextCanvas';
import TextPanel from '../components/TextPanel';
import VolumeEnvelope from '../components/VolumeEnvelope';
import {
  ASPECTS,
  EXPORT_QUALITIES,
  IMAGE_ACCEPT,
  IMAGE_MAX_DURATION,
  OVERLAY_MAX_WIDTH,
  OVERLAY_MIN_DURATION,
  OVERLAY_MIN_WIDTH,
  PAGE_DRAG_TYPE,
  SESSION_IMAGE_TYPE,
  captureVideoFrame,
  clampOverlay,
  formatTime,
  makeImagePageFromFile,
  makeMusicFromFile,
  makeOverlayFromElement,
  makeOverlayFromFile,
  makeOverlayFromText,
  makePageFromFile,
  mediaKind,
  defaultVolumeKeyframes,
  musicClipDuration,
  musicGainAt,
  normalizeVolumeKeyframes,
  overlayRange,
  overlayVisibleAt,
  pageAtTime,
  pageDuration,
  pageStart,
  scaleAroundCenter,
  textFontSize,
  textOverlayWidth,
  totalDuration,
  updateTextOverlay,
} from '../lib/videoProject';
import { ELEMENT_COLORS, ELEMENT_DRAG_TYPE, elementUrl, getElement, rasterizeElement } from '../lib/elements';
import { loadTextFont, rasterizeText } from '../lib/textOverlay';
import { dataUrlToBlob } from '../lib/imageHandoff';
import { getHistoryItem } from '../lib/sessionImageHistory';

/** Timeline scale in pixels per second. */
const DEFAULT_SCALE = 48;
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

function VolumeSlider({ label, value, onChange }) {
  return (
    <label className="block text-xs text-gray-500 dark:text-gray-400">
      <span className="flex justify-between mb-1">
        <span>{label}</span>
        <span>{Math.round(value * 100)}%</span>
      </span>
      <input
        type="range"
        min="0"
        max="2"
        step="0.05"
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-violet-500"
      />
    </label>
  );
}

/** Commits on blur/Enter so the field can be cleared while typing. */
function SecondsField({ label, value, min, max, onCommit }) {
  const [draft, setDraft] = useState(null);
  function commit() {
    const seconds = Number(draft);
    if (draft !== null && draft.trim() !== '' && Number.isFinite(seconds)) {
      onCommit(Math.min(max, Math.max(min, seconds)));
    }
    setDraft(null);
  }
  return (
    <label className="block text-xs text-gray-500">
      {label}
      <input
        type="number"
        min={min}
        max={max}
        step="0.1"
        value={draft ?? Number(value.toFixed(2))}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit();
        }}
        className="mt-1 form-input w-full"
      />
    </label>
  );
}

function VideoEditor() {
  const [aspect, setAspect] = useState('16:9');
  const [pages, setPages] = useState([]);
  const [music, setMusic] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  const [selectedOverlayId, setSelectedOverlayId] = useState(null);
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
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [previewZoom, setPreviewZoom] = useState(1);
  const [timelineScale, setTimelineScale] = useState(DEFAULT_SCALE);
  const [openPanels, setOpenPanels] = useState({
    format: false,
    media: true,
    text: true,
    elements: true,
    music: false,
    page: true,
  });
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
  const pageCountRef = useRef(0);
  const pagesRef = useRef(pages);
  pagesRef.current = pages;

  const duration = useMemo(() => totalDuration(pages), [pages]);
  const selected = pages.find((p) => p.id === selectedId) || null;
  const aspectMeta = ASPECTS[aspect];
  const active = pageAtTime(pages, playhead);
  const canvasRatio = aspectMeta.width / aspectMeta.height;
  /** Page that receives images placed on top. */
  const targetPage = selected || active?.page || null;
  const selectedOverlay = selected?.overlays.find((o) => o.id === selectedOverlayId) || null;
  const activeIsImage = active?.page?.kind === 'image';
  const zoom = Math.min(3, Math.max(0.5, previewZoom));

  function bumpZoom(delta) {
    setPreviewZoom((z) => Math.min(3, Math.max(0.5, Number((z + delta).toFixed(2)))));
  }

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

  function togglePanel(key) {
    setOpenPanels((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  function openPanel(key) {
    setOpenPanels((prev) => ({ ...prev, [key]: true }));
  }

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
    return () => {
      pages.forEach((p) => {
        if (p.url) URL.revokeObjectURL(p.url);
        if (p.posterUrl) URL.revokeObjectURL(p.posterUrl);
      });
      if (music?.url) URL.revokeObjectURL(music.url);
      cancelAnimationFrame(rafRef.current);
      window.removeEventListener('pointermove', onPageResizeMove);
      window.removeEventListener('pointerup', onPageResizeUp);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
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
    patchMusic({
      volume: first,
      volumeKeyframes: defaultVolumeKeyframes(musicClipDuration(music), 1),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [music?.id]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !active?.page) return;
    if (activeIsImage) {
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
    if (!activeIsImage) video?.play().catch(() => {});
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
    if (!page?.url || page.kind === 'image') return;
    try {
      const posterUrl = await captureVideoFrame(page.url, page.trimIn || 0.15);
      setPages((prev) =>
        prev.map((p) => {
          if (p.id !== id) return p;
          if (p.posterUrl && p.posterUrl !== posterUrl) URL.revokeObjectURL(p.posterUrl);
          return { ...p, posterUrl };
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
    openPanel('page');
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
  async function onAddFiles(files, overlayPageId = imagesOnTop ? targetPage?.id : null) {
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
        openPanel('page');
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
  function placeOverlays(pageId, overlays, removeId = null) {
    const removed = pagesRef.current.find((page) => page.id === removeId);
    if (removed) revokePageUrls(removed);
    const next = pagesRef.current
      .filter((page) => page.id !== removeId)
      .map((page) => (page.id === pageId ? { ...page, overlays: [...page.overlays, ...overlays] } : page));
    setPages(next);
    setSelectedId(pageId);
    setSelectedOverlayId(overlays[overlays.length - 1].id);
    openPanel('page');
    if (active?.page?.id !== pageId || removeId) {
      setPlaying(false);
      setPlayhead(pageStart(next, pageId) + 0.01);
    }
    setStatus(overlays.length === 1 ? `Added ${overlays[0].name} on top of the page` : `Added ${overlays.length} images on top of the page`);
  }

  /** `at` is the drop point as fractions of the canvas; without it the element is centred. */
  function addElement(element, pageId = targetPage?.id, at = null) {
    if (!pageId) {
      setError('Add a video or image page first, then place elements on it');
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
    const overlay = makeOverlayFromText(preset, canvasRatio);
    placeOverlays(targetPage.id, [overlay]);
    refreshTextFont(targetPage.id, overlay.id, overlay.text);
    editText();
  }

  function editText() {
    openPanel('text');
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
    if (await loadTextFont(text)) patchText(pageId, overlayId, {});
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

  function removeOverlay(pageId, overlayId) {
    const target = pagesRef.current
      .find((page) => page.id === pageId)
      ?.overlays.find((o) => o.id === overlayId);
    if (!target) return;
    URL.revokeObjectURL(target.url);
    setPages((prev) =>
      prev.map((page) =>
        page.id === pageId ? { ...page, overlays: page.overlays.filter((o) => o.id !== overlayId) } : page,
      ),
    );
    setSelectedOverlayId(null);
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

  /** Drop on the preview: images land on the visible page; other files are added as usual. */
  async function onCanvasDrop(e) {
    e.preventDefault();
    setCanvasDrop(false);
    if (adding) return;
    const pageId = active?.page?.id || null;
    const files = Array.from(e.dataTransfer.files || []);
    const element = getElement(e.dataTransfer.getData(ELEMENT_DRAG_TYPE));
    const rect = e.currentTarget.getBoundingClientRect();
    const sessionItem = getHistoryItem(e.dataTransfer.getData(SESSION_IMAGE_TYPE));
    const dragged = pages.find((page) => page.id === e.dataTransfer.getData(PAGE_DRAG_TYPE));
    if (files.length) {
      await onAddFiles(files, pageId);
    } else if (element) {
      addElement(element, pageId, {
        x: (e.clientX - rect.left) / rect.width,
        y: (e.clientY - rect.top) / rect.height,
      });
    } else if (sessionItem) {
      await addSessionImage(sessionItem, pageId);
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

  function revokePageUrls(page) {
    URL.revokeObjectURL(page.url);
    if (page.posterUrl) URL.revokeObjectURL(page.posterUrl);
  }

  async function addSessionImage(item, overlayPageId) {
    try {
      const blob = await dataUrlToBlob(item.dataUrl);
      await onAddFiles([new File([blob], item.label || 'Session image', { type: blob.type })], overlayPageId);
    } catch (err) {
      setError(err.message || 'Could not add image');
    }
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
      openPanel('page');
      openPanel('media');
      setStatus(`Added from Clipdesk · ${name}`);
      // Clear deep-link params so refresh doesn't re-import.
      if (window.location.search.includes('from=clipdesk')) {
        window.history.replaceState({}, '', '/video');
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
      if (music?.url) URL.revokeObjectURL(music.url);
      const next = await makeMusicFromFile(file);
      setMusic(next);
      openPanel('music');
      setStatus(`Music: ${next.name}`);
    } catch (err) {
      setError(err.message || 'Could not read audio');
    }
  }

  function removePage(id) {
    const index = pages.findIndex((p) => p.id === id);
    if (index < 0) return;
    const target = pages[index];
    revokePageUrls(target);
    target.overlays.forEach((o) => URL.revokeObjectURL(o.url));
    const next = pages.filter((p) => p.id !== id);
    const neighbor = next[Math.min(index, next.length - 1)] || null;
    setPages(next);
    setSelectedId((cur) => (cur === id ? neighbor?.id || null : cur));
    if (neighbor) openPanel('page');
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

  function triggerDownload(url, filename) {
    const a = document.createElement('a');
    a.href = url;
    a.download = filename || 'pixdesk-video.mp4';
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  async function exportProject(qualityId = 'high') {
    if (!pages.length) {
      setError('Add at least one video or image');
      return;
    }
    const qualityMeta = EXPORT_QUALITIES.find((q) => q.id === qualityId) || EXPORT_QUALITIES[0];
    setExportMenuOpen(false);
    setExporting(true);
    setError('');
    setStatus(`Exporting ${qualityMeta.label} (${qualityMeta.sizes[aspect]})…`);
    setExportUrl('');
    try {
      const form = new FormData();
      const project = {
        aspect,
        quality: qualityId,
        pages: pages.map((page, index) => ({
          field: `page_${index}`,
          kind: page.kind,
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
        music: music
          ? {
              field: 'music',
              volume: music.volume,
              trimIn: music.trimIn || 0,
              trimOut: music.trimOut ?? music.duration,
              offset: music.offset || 0,
              volumeKeyframes: normalizeVolumeKeyframes(
                music.volumeKeyframes,
                musicClipDuration(music),
                1,
              ),
            }
          : null,
      };
      form.append('project', JSON.stringify(project));
      for (const [index, page] of pages.entries()) {
        form.append(`page_${index}`, page.file, page.name);
        for (const [n, overlay] of page.overlays.entries()) {
          const pixelWidth = overlay.w * aspectMeta.width;
          let { file } = overlay;
          if (overlay.text) file = await rasterizeText(overlay.text, pixelWidth);
          else if (overlay.element) file = await rasterizeElement(overlay.element, overlay.color, pixelWidth);
          form.append(`overlay_${index}_${n}`, file, file.name);
        }
      }
      if (music) form.append('music', music.file, music.name);

      const res = await fetch('/api/video/export', { method: 'POST', body: form });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Export failed');
      setExportUrl(data.url);
      setStatus(`Downloaded ${data.name} · ${data.width}×${data.height}`);
      triggerDownload(data.url, data.name);
    } catch (err) {
      setError(err.message || 'Export failed');
      setStatus('');
    } finally {
      setExporting(false);
    }
  }

  const timelineSeconds = Math.max(duration, 10);
  const timelineWidth = Math.floor(timelineSeconds * timelineScale) + TIMELINE_PAD;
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

        <div data-testid="page-track" className="relative h-14 mb-1.5 rounded-lg bg-gray-50 dark:bg-gray-900/40 border border-gray-200/80 dark:border-gray-700/80">
          {pages.reduce(
            (acc, page, index) => {
              const left = acc.offset;
              const width = pageDuration(page) * timelineScale;
              const poster = page.posterUrl;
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
                  className={`absolute top-1 bottom-1 rounded-md overflow-hidden border group ${
                    selectedId === page.id
                      ? 'border-violet-500 ring-2 ring-violet-500/30'
                      : 'border-gray-300 dark:border-gray-600'
                  }`}
                  style={{
                    left,
                    // Exact width: a minimum would overlap the next page when zoomed out.
                    width: Math.max(2, width),
                    backgroundColor: '#1f2937',
                    backgroundImage: poster
                      ? `linear-gradient(180deg, rgba(15,23,42,0.15), rgba(15,23,42,0.72)), url(${poster})`
                      : 'linear-gradient(135deg, rgba(99,102,241,0.25), rgba(15,23,42,0.85))',
                    backgroundSize: 'cover',
                    backgroundPosition: 'center',
                  }}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedId(page.id);
                      openPanel('page');
                      seekTo(left / timelineScale + 0.01);
                    }}
                    onDoubleClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      removePage(page.id);
                    }}
                    className={`absolute inset-0 text-left ${roomy ? 'px-2 py-1 pr-7 pl-2' : ''}`}
                    aria-label={`Select page ${index + 1}`}
                    title={`${page.name} — ${page.kind === 'image' ? 'drag right edge to set duration' : 'drag edges to trim'} · drag to reorder · double-click to delete`}
                  >
                    {roomy && (
                      <>
                        <span className="block text-[10px] text-white drop-shadow truncate">Página {index + 1}{page.kind === 'image' ? ' · Image' : ''}{page.overlays.length ? ` · +${page.overlays.length}` : ''}</span>
                        <span className="block text-[10px] text-white/80 drop-shadow">{formatTime(pageDuration(page))}</span>
                      </>
                    )}
                  </button>
                  {resizable && page.kind !== 'image' && (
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

        <div className="relative h-12 rounded-lg bg-violet-500/10 border border-violet-400/40">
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
          <div className="absolute top-0 left-1/2 -translate-x-1/2 px-1.5 py-0.5 rounded bg-gray-900 dark:bg-white text-[10px] text-white dark:text-gray-900 whitespace-nowrap">
            {active ? `Página ${active.index + 1}` : formatTime(playhead)}
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <AppShell
      title="Video editor"
      fitViewport
      actions={
        <div className="relative">
          <button
            type="button"
            disabled={!pages.length || exporting}
            onClick={() => setExportMenuOpen((o) => !o)}
            className="btn bg-gray-900 dark:bg-gray-100 text-white dark:text-gray-900 disabled:opacity-50"
          >
            {exporting ? 'Exporting…' : 'Export MP4'}
          </button>
          {exportMenuOpen && !exporting && (
            <div className="absolute right-0 top-full mt-2 z-30 w-64 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 shadow-lg p-2 space-y-1">
              <p className="px-2 pt-1 pb-1 text-[11px] text-gray-400">Choose quality — downloads automatically</p>
              {EXPORT_QUALITIES.map((q) => (
                <button
                  key={q.id}
                  type="button"
                  className="w-full text-left rounded-lg px-3 py-2 hover:bg-violet-500/10 transition"
                  onClick={() => exportProject(q.id)}
                >
                  <span className="block text-sm font-medium text-gray-800 dark:text-gray-100">{q.label}</span>
                  <span className="block text-[11px] text-gray-500">
                    {q.sizes[aspect]} · {q.hint}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      }
    >
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-[280px_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)] lg:flex-1 lg:min-h-0">
        {/* Left: accordion controls */}
        <div className="space-y-2 lg:min-h-0 lg:overflow-y-auto">
          <CollapsiblePanel
            title="Format"
            open={openPanels.format}
            onToggle={() => togglePanel('format')}
            badge={aspect}
          >
            <div className="flex gap-2 pt-2">
              {Object.entries(ASPECTS).map(([key, meta]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setAspect(key)}
                  className={`flex-1 text-xs rounded-lg border px-2 py-2 ${
                    aspect === key
                      ? 'border-violet-500 bg-violet-500/10 text-violet-700 dark:text-violet-300'
                      : 'border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300'
                  }`}
                >
                  {meta.label}
                </button>
              ))}
            </div>
          </CollapsiblePanel>

          <CollapsiblePanel
            title="Add media"
            open={openPanels.media}
            onToggle={() => togglePanel('media')}
            badge={pages.length ? `${pages.length}p` : null}
          >
            <MediaPanel
              adding={adding}
              hasMusic={Boolean(music)}
              clipdesk={clipdesk}
              onAddFiles={onAddFiles}
              onAddMusic={onAddMusic}
              onImportClipdesk={(name) => importClipdeskFile(name)}
              onRefreshClipdesk={refreshClipdesk}
              onPickSessionImage={(item) => addSessionImage(item)}
              targetPage={targetPage ? pages.indexOf(targetPage) + 1 : null}
              imagesOnTop={imagesOnTop}
              onImagesOnTop={setImagesOnTop}
            />
          </CollapsiblePanel>

          <CollapsiblePanel title="Text" open={openPanels.text} onToggle={() => togglePanel('text')}>
            <TextPanel
              targetPage={targetPage ? pages.indexOf(targetPage) + 1 : null}
              overlay={selectedOverlay?.text ? selectedOverlay : null}
              fontSize={selectedOverlay?.text ? textFontSize(selectedOverlay) * aspectMeta.width : 0}
              focusRequest={textFocus}
              onAdd={addText}
              onChange={(patch) => changeText(selected.id, selectedOverlay, patch)}
              onFontSize={(pixels) =>
                resizeOverlay(
                  selected.id,
                  selectedOverlay,
                  textOverlayWidth(selectedOverlay, pixels / aspectMeta.width),
                )
              }
            />
          </CollapsiblePanel>

          <CollapsiblePanel
            title="Elements"
            open={openPanels.elements}
            onToggle={() => togglePanel('elements')}
          >
            <ElementsPanel
              targetPage={targetPage ? pages.indexOf(targetPage) + 1 : null}
              color={elementColor}
              onAdd={(element) => addElement(element)}
            />
          </CollapsiblePanel>

          {music && (
            <CollapsiblePanel
              title="Music"
              open={openPanels.music}
              onToggle={() => togglePanel('music')}
              badge={`${Math.round(musicGainAt(music, musicLocalPlayhead ?? 0) * 100)}%`}
            >
              <div className="space-y-2 pt-2">
                <p className="text-xs text-gray-500 truncate" title={music.name}>
                  {music.name}
                </p>
                <VolumeSlider
                  label="Base volume"
                  value={music.volume}
                  onChange={(volume) => patchMusic({ volume })}
                />
                <p className="text-[11px] text-gray-400 -mt-1">
                  Overall gain. Envelope on the layer multiplies this (100% = keep base).
                </p>
                <label className="block text-xs text-gray-500">
                  Cut start (s)
                  <input
                    type="number"
                    min="0"
                    max={music.duration}
                    step="0.1"
                    value={Number((music.trimIn || 0).toFixed(2))}
                    onChange={(e) => {
                      const trimIn = Math.max(0, Number(e.target.value) || 0);
                      const trimOut = Math.max(trimIn + 0.1, music.trimOut ?? music.duration);
                      patchMusic({ trimIn, trimOut: Math.min(trimOut, music.duration) });
                    }}
                    className="mt-1 form-input w-full"
                  />
                </label>
                <label className="block text-xs text-gray-500">
                  Cut end (s)
                  <input
                    type="number"
                    min="0"
                    max={music.duration}
                    step="0.1"
                    value={Number((music.trimOut ?? music.duration).toFixed(2))}
                    onChange={(e) => {
                      const trimOut = Math.min(music.duration, Number(e.target.value) || 0);
                      const trimIn = Math.min(music.trimIn || 0, trimOut - 0.1);
                      patchMusic({ trimOut: Math.max(0.1, trimOut), trimIn: Math.max(0, trimIn) });
                    }}
                    className="mt-1 form-input w-full"
                  />
                </label>
                <label className="block text-xs text-gray-500">
                  Timeline start (s)
                  <input
                    type="number"
                    min="0"
                    step="0.1"
                    value={Number((music.offset || 0).toFixed(2))}
                    onChange={(e) => patchMusic({ offset: Math.max(0, Number(e.target.value) || 0) })}
                    className="mt-1 form-input w-full"
                  />
                </label>
                <p className="text-[11px] text-gray-400">
                  Keep {formatTime(musicClipDuration(music))} of {formatTime(music.duration)} · @{' '}
                  {formatTime(music.offset || 0)}
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    className="btn border border-gray-200 dark:border-gray-700 text-xs"
                    onClick={() => patchMusic({ offset: Math.max(0, (music.offset || 0) - 0.5) })}
                  >
                    ← 0.5s
                  </button>
                  <button
                    type="button"
                    className="btn border border-gray-200 dark:border-gray-700 text-xs"
                    onClick={() => patchMusic({ offset: (music.offset || 0) + 0.5 })}
                  >
                    0.5s →
                  </button>
                </div>
                <p className="text-[11px] text-gray-400">
                  Envelope on the music layer is relative (100% = base). Click / drag / dbl-click points there.
                </p>
                <button
                  type="button"
                  className="text-xs text-red-500"
                  onClick={() => {
                    URL.revokeObjectURL(music.url);
                    setMusic(null);
                  }}
                >
                  Remove music
                </button>
              </div>
            </CollapsiblePanel>
          )}

          {selected && (
            <CollapsiblePanel
              title={selected.kind === 'image' ? 'Image page' : 'Page cut'}
              open={openPanels.page}
              onToggle={() => togglePanel('page')}
              badge={selected.name.slice(0, 18)}
            >
              <div className="space-y-2 pt-2">
                <div className="space-y-2 pb-2 border-b border-gray-100 dark:border-gray-700/60">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-gray-600 dark:text-gray-300">On top of this page</p>
                    <label className="relative text-xs text-violet-600 dark:text-violet-300 cursor-pointer">
                      + Add image
                      <input
                        type="file"
                        accept={IMAGE_ACCEPT}
                        multiple
                        disabled={adding}
                        className="sr-only"
                        data-media="overlay"
                        onChange={(e) => {
                          const files = Array.from(e.target.files || []);
                          e.target.value = '';
                          if (files.length) onAddFiles(files, selected.id);
                        }}
                      />
                    </label>
                  </div>
                  {selected.overlays.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {selected.overlays.map((overlay) => (
                        <button
                          key={overlay.id}
                          type="button"
                          title={overlay.name}
                          aria-label={`Select ${overlay.text ? 'text' : 'image'} ${overlay.name}`}
                          aria-pressed={overlay.id === selectedOverlayId}
                          onClick={() => {
                            setSelectedOverlayId(overlay.id);
                            if (overlay.text) openPanel('text');
                            const pageDur = pageDuration(selected);
                            const shown =
                              active?.page?.id === selected.id && overlayVisibleAt(overlay, active.localTime, pageDur);
                            if (!shown) {
                              seekTo(pageStart(pages, selected.id) + overlayRange(overlay, pageDur).start + 0.01);
                            }
                          }}
                          className={`w-10 h-10 rounded-md bg-gray-950 overflow-hidden border-2 ${
                            overlay.id === selectedOverlayId ? 'border-violet-500' : 'border-transparent'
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
                  )}
                  {selectedOverlay && (
                    <div className="space-y-2">
                      <div className="grid grid-cols-2 gap-2">
                        {['start', 'end'].map((edge) => (
                          <div key={`${selectedOverlay.id}-${edge}`}>
                            <SecondsField
                              label={edge === 'start' ? 'Appears (s)' : 'Disappears (s)'}
                              min={0}
                              max={pageDuration(selected)}
                              value={overlayRange(selectedOverlay, pageDuration(selected))[edge]}
                              onCommit={(seconds) => setOverlayTime(selected, selectedOverlay, edge, seconds)}
                            />
                            <button
                              type="button"
                              disabled={active?.page?.id !== selected.id}
                              className="mt-0.5 text-[11px] text-violet-600 dark:text-violet-300 disabled:opacity-40"
                              onClick={() => setOverlayTime(selected, selectedOverlay, edge, active.localTime)}
                            >
                              Use playhead
                            </button>
                          </div>
                        ))}
                      </div>
                      {selectedOverlay.element?.recolor && (
                        <ColorPicker
                          label="Color"
                          value={selectedOverlay.color}
                          onChange={(color) => recolorOverlay(selected.id, selectedOverlay, color)}
                        />
                      )}
                      <label className="block text-xs text-gray-500">
                        Size {Math.round(selectedOverlay.w * 100)}%
                        <input
                          type="range"
                          min={OVERLAY_MIN_WIDTH}
                          max={OVERLAY_MAX_WIDTH}
                          step="0.01"
                          value={selectedOverlay.w}
                          onChange={(e) => resizeOverlay(selected.id, selectedOverlay, Number(e.target.value))}
                          className="w-full accent-violet-500"
                        />
                      </label>
                      <label className="block text-xs text-gray-500">
                        Rotation {Math.round(selectedOverlay.rotation)}°
                        <input
                          type="range"
                          min="-180"
                          max="180"
                          step="1"
                          value={selectedOverlay.rotation}
                          onChange={(e) =>
                            updateOverlay(selected.id, selectedOverlay.id, { rotation: Number(e.target.value) })
                          }
                          className="w-full accent-violet-500"
                        />
                      </label>
                      <div className="flex justify-between">
                        <button
                          type="button"
                          className="text-xs text-violet-600 dark:text-violet-300"
                          onClick={() => updateOverlay(selected.id, selectedOverlay.id, { rotation: 0 })}
                        >
                          Straighten
                        </button>
                        {[
                          ['Backward', -1],
                          ['Forward', 1],
                        ].map(([label, dir]) => {
                          const next = selected.overlays.indexOf(selectedOverlay) + dir;
                          return (
                            <button
                              key={label}
                              type="button"
                              disabled={next < 0 || next >= selected.overlays.length}
                              className="text-xs text-violet-600 dark:text-violet-300 disabled:opacity-40"
                              onClick={() => reorderOverlay(selected.id, selectedOverlay.id, dir)}
                            >
                              {label}
                            </button>
                          );
                        })}
                        <button
                          type="button"
                          className="text-xs text-red-500"
                          onClick={() => removeOverlay(selected.id, selectedOverlay.id)}
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  )}
                </div>
                {selected.kind === 'image' ? (
                  <>
                    <SecondsField
                      key={selected.id}
                      label="Duration (s)"
                      min={MIN_PAGE_DUR}
                      max={IMAGE_MAX_DURATION}
                      value={pageDuration(selected)}
                      onCommit={(seconds) => updatePage(selected.id, { trimOut: seconds })}
                    />
                    <p className="text-xs text-gray-400">
                      Or drag the right edge of the page on the timeline
                    </p>
                  </>
                ) : (
                  <>
                    <label className="block text-xs text-gray-500">
                      Start (s)
                      <input
                        type="number"
                        min="0"
                        max={selected.duration}
                        step="0.1"
                        value={Number(selected.trimIn.toFixed(2))}
                        onChange={(e) => updatePage(selected.id, { trimIn: Number(e.target.value) })}
                        onBlur={() => refreshPagePoster(selected.id)}
                        className="mt-1 form-input w-full"
                      />
                    </label>
                    <label className="block text-xs text-gray-500">
                      End (s)
                      <input
                        type="number"
                        min="0"
                        max={selected.duration}
                        step="0.1"
                        value={Number(selected.trimOut.toFixed(2))}
                        onChange={(e) => updatePage(selected.id, { trimOut: Number(e.target.value) })}
                        className="mt-1 form-input w-full"
                      />
                    </label>
                    <p className="text-xs text-gray-400">
                      Keep {formatTime(pageDuration(selected))} of {formatTime(selected.duration)}
                      {' '}· drag page edges on the timeline to trim
                    </p>
                    <button
                      type="button"
                      className="text-xs text-violet-600 dark:text-violet-300"
                      onClick={() => refreshPagePoster(selected.id)}
                    >
                      Refresh thumbnail from start
                    </button>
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
                    className="btn border border-gray-200 dark:border-gray-700 text-sm"
                    onClick={() => movePage(selected.id, -1)}
                  >
                    ←
                  </button>
                  <button
                    type="button"
                    className="btn border border-gray-200 dark:border-gray-700 text-sm"
                    onClick={() => movePage(selected.id, 1)}
                  >
                    →
                  </button>
                  <button
                    type="button"
                    className="btn text-sm text-red-500 border border-red-500/40 ml-auto"
                    onClick={() => removePage(selected.id)}
                  >
                    Delete page
                  </button>
                </div>
              </div>
            </CollapsiblePanel>
          )}
        </div>

        {/* Right: preview + layers together */}
        <div className="flex flex-col gap-3 min-w-0 lg:min-h-0">
          <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200/60 dark:border-gray-700/60 p-2 flex flex-col lg:flex-1 lg:min-h-0">
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <p className="text-xs text-gray-500 dark:text-gray-400 truncate">
                {aspectMeta.width}×{aspectMeta.height}
                {active ? ` · Página ${active.index + 1}` : ''}
              </p>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  className="btn btn-xs border border-gray-200 dark:border-gray-700 px-2"
                  onClick={() => bumpZoom(-0.1)}
                  aria-label="Zoom out"
                >
                  −
                </button>
                <button
                  type="button"
                  className="btn btn-xs border border-gray-200 dark:border-gray-700 px-2 min-w-14"
                  onClick={() => setPreviewZoom(1)}
                  title="Fit to the panel (Ctrl + scroll also zooms)"
                >
                  {Math.round(zoom * 100)}%
                </button>
                <button
                  type="button"
                  className="btn btn-xs border border-gray-200 dark:border-gray-700 px-2"
                  onClick={() => bumpZoom(0.1)}
                  aria-label="Zoom in"
                >
                  +
                </button>
              </div>
            </div>

            {(status || error || exportUrl) && (
              <div className="flex items-center gap-3 text-xs mb-1.5" role="status">
                {status && <p className="text-gray-600 dark:text-gray-300 truncate" title={status}>{status}</p>}
                {error && <p className="text-red-500 truncate" title={error}>{error}</p>}
                {exportUrl && (
                  <button
                    type="button"
                    className="text-violet-500 underline shrink-0"
                    onClick={() => triggerDownload(exportUrl, exportUrl.split('/').pop())}
                  >
                    Download again
                  </button>
                )}
              </div>
            )}

            <div
              className="relative w-full h-[50vh] lg:h-auto lg:flex-1 lg:min-h-0 rounded-lg bg-gray-950 overflow-hidden"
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
                <div className="w-max min-w-full min-h-full grid place-items-center p-2">
                  <div
                    data-testid="canvas"
                    className={`relative bg-black overflow-hidden shadow-lg ${canvasDrop ? 'ring-2 ring-violet-500' : ''}`}
                    style={{
                      // 100% zoom = largest size that fits the panel.
                      width: `calc(min(100cqw - 18px, (100cqh - 18px) * ${canvasRatio}) * ${zoom})`,
                      aspectRatio: `${aspectMeta.width} / ${aspectMeta.height}`,
                    }}
                    onPointerDown={() => setSelectedOverlayId(null)}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setCanvasDrop(true);
                    }}
                    onDragLeave={(e) => {
                      if (!e.currentTarget.contains(e.relatedTarget)) setCanvasDrop(false);
                    }}
                    onDrop={onCanvasDrop}
                  >
                    <video
                      ref={videoRef}
                      className={`absolute inset-0 w-full h-full object-contain ${activeIsImage ? 'invisible' : ''}`}
                      playsInline
                      muted={false}
                    />
                    {activeIsImage && (
                      <img
                        src={active.page.url}
                        alt={active.page.name}
                        draggable={false}
                        className="absolute inset-0 w-full h-full object-contain"
                      />
                    )}
                    {active && (
                      <OverlayLayer
                        overlays={active.page.overlays.filter((o) => overlayVisibleAt(o, active.localTime, active.duration))}
                        canvasRatio={canvasRatio}
                        selectedId={selectedOverlayId}
                        onSelect={(id) => {
                          setPlaying(false);
                          setSelectedId(active.page.id);
                          setSelectedOverlayId(id);
                          openPanel('page');
                          if (active.page.overlays.find((o) => o.id === id)?.text) openPanel('text');
                        }}
                        onEditText={editText}
                        onChange={(id, patch) => updateOverlay(active.page.id, id, patch)}
                        onRemove={(id) => removeOverlay(active.page.id, id)}
                      />
                    )}
                    {!pages.length && (
                      <div className="absolute inset-0 flex items-center justify-center text-xs text-gray-400 p-4 text-center">
                        Add videos or images to start the timeline
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
            <audio ref={musicRef} preload="auto" className="hidden" />
          </div>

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
                  Drag pages to reorder · drag edges to trim · drop images on the preview
                </span>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  className="btn btn-xs border border-gray-200 dark:border-gray-700 px-2"
                  onClick={() => setTimelineScale((scale) => clampScale(scale / 1.4))}
                  aria-label="Zoom out timeline"
                >
                  −
                </button>
                <button
                  type="button"
                  className="btn btn-xs border border-gray-200 dark:border-gray-700 px-2"
                  onClick={() => setTimelineScale(fitScale())}
                  title="Show the whole project"
                >
                  Fit
                </button>
                <button
                  type="button"
                  className="btn btn-xs border border-gray-200 dark:border-gray-700 px-2"
                  onClick={() => setTimelineScale((scale) => clampScale(scale * 1.4))}
                  aria-label="Zoom in timeline"
                >
                  +
                </button>
              </div>
            </div>
            {timelineBlock}
          </div>

        </div>
      </div>
    </AppShell>
  );
}

export default VideoEditor;
