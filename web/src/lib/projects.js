import { elementUrl } from './elements';
import { makeColorPage, totalDuration } from './videoProject';

/**
 * Projects live in this browser (IndexedDB), media included.
 * `projects` holds one record per project; `files` holds the media, so that
 * saving an edit does not rewrite the videos and duplicates share them.
 */
const DB_VERSION = 1;

// The first name of the app: it stays, because people already have projects there.
let dbName = 'pixdesk';
let dbPromise = null;

/** With accounts, each person has their own projects in the browser. */
export function setProjectOwner(userId) {
  const name = `keeaksha-${userId}`;
  if (name === dbName) return;
  dbName = name;
  dbPromise = null;
}

function openDb() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(dbName, DB_VERSION);
      request.onupgradeneeded = () => {
        request.result.createObjectStore('projects', { keyPath: 'id' });
        request.result.createObjectStore('files');
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    }).catch((err) => {
      dbPromise = null; // allow a retry
      throw err;
    });
  }
  return dbPromise;
}

const result = (request) =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

const finished = (tx) =>
  new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    // Request errors (such as a full disk) abort the transaction too.
    tx.onabort = () => reject(tx.error || new Error('Could not save'));
  });

/** Stable id per File object, so the same media is stored once. */
const fileIds = new WeakMap();

function fileId(file) {
  if (!fileIds.has(file)) fileIds.set(file, crypto.randomUUID());
  return fileIds.get(file);
}

/** Split the editor state into a plain document and the files it needs. */
export function serializeProject({ pages, music }) {
  const files = new Map();
  const keep = (file) => {
    if (!file) return null;
    const id = fileId(file);
    files.set(id, file);
    return id;
  };
  const doc = {
    pages: pages.map(({ url, posterUrl, file, overlays, ...page }) => ({
      ...page,
      fileId: keep(file),
      overlays: overlays.map(({ url: overlayUrl, file: overlayFile, original, ...overlay }) => ({
        ...overlay,
        fileId: keep(overlayFile),
        originalId: keep(original),
      })),
    })),
    music: null,
  };
  if (music) {
    const { url, file, ...rest } = music;
    doc.music = { ...rest, fileId: keep(file) };
  }
  return { doc, files };
}

/** Last save in progress: the project list waits for it. */
let pendingSave = Promise.resolve();

export function putProject(record, files) {
  const save = (async () => {
    const db = await openDb();
    const tx = db.transaction(['projects', 'files'], 'readwrite');
    const done = finished(tx);
    const store = tx.objectStore('files');
    for (const [id, file] of files) {
      const request = store.getKey(id);
      request.onsuccess = () => {
        if (request.result === undefined) store.put(file, id);
      };
    }
    tx.objectStore('projects').put(record);
    await done;
  })();
  pendingSave = save.catch(() => {});
  return save;
}

export async function createProject({ type, aspect, name }) {
  const now = Date.now();
  const pages = type === 'thumbnail' ? [makeColorPage('#ffffff')] : [];
  const { doc, files } = serializeProject({ pages, music: null });
  const record = {
    id: crypto.randomUUID(),
    type,
    aspect,
    name: name || (type === 'thumbnail' ? 'Untitled thumbnail' : 'Untitled video'),
    createdAt: now,
    updatedAt: now,
    duration: totalDuration(pages),
    thumb: null,
    doc,
  };
  await putProject(record, files);
  // Ask the browser not to evict the projects when the disk gets full.
  navigator.storage?.persist?.().catch(() => {});
  return record.id;
}

export async function getProjectRecord(id) {
  await pendingSave;
  const db = await openDb();
  return result(db.transaction('projects').objectStore('projects').get(id));
}

/** Newest first. */
export async function listProjects() {
  await pendingSave;
  const db = await openDb();
  const records = await result(db.transaction('projects').objectStore('projects').getAll());
  return records.sort((a, b) => b.updatedAt - a.updatedAt);
}

/** Editor state from a saved record: files become object URLs again. */
export async function hydrateProject(record) {
  const db = await openDb();
  const store = db.transaction('files').objectStore('files');
  const ids = [...referencedFiles(record)];
  const blobs = await Promise.all(ids.map((id) => result(store.get(id))));
  const files = new Map(ids.map((id, i) => [id, blobs[i]]));
  const load = (id, name) => {
    const file = files.get(id);
    if (!file) throw new Error(`Missing file: ${name}`);
    fileIds.set(file, id);
    return file;
  };

  const pages = record.doc.pages.map(({ fileId: id, overlays, ...page }) => {
    const file = id ? load(id, page.name) : null;
    const url = file ? URL.createObjectURL(file) : null;
    return {
      ...page,
      file,
      url,
      posterUrl: page.kind === 'image' ? url : null,
      overlays: overlays.map(({ fileId: overlayId, originalId, ...overlay }) => {
        const overlayFile = overlayId ? load(overlayId, overlay.name) : null;
        return {
          ...overlay,
          file: overlayFile,
          original: originalId ? load(originalId, overlay.name) : null,
          url: overlayFile
            ? URL.createObjectURL(overlayFile)
            : overlay.element && elementUrl(overlay.element, overlay.color),
        };
      }),
    };
  });

  let music = null;
  if (record.doc.music) {
    const { fileId: id, ...rest } = record.doc.music;
    const file = load(id, rest.name);
    music = { ...rest, file, url: URL.createObjectURL(file) };
  }
  return { id: record.id, type: record.type, aspect: record.aspect, name: record.name, pages, music, record };
}

export function revokeProjectUrls({ pages, music }) {
  for (const page of pages) {
    if (page.url) URL.revokeObjectURL(page.url);
    if (page.posterUrl) URL.revokeObjectURL(page.posterUrl);
    page.overlays.forEach((overlay) => overlay.file && URL.revokeObjectURL(overlay.url));
  }
  if (music?.url) URL.revokeObjectURL(music.url);
}

export async function renameProject(id, name) {
  const record = await getProjectRecord(id);
  if (record) await putProject({ ...record, name }, new Map());
}

export async function duplicateProject(id) {
  const record = await getProjectRecord(id);
  if (!record) return;
  const now = Date.now();
  await putProject(
    { ...record, id: crypto.randomUUID(), name: `${record.name} (copy)`, createdAt: now, updatedAt: now },
    new Map(),
  );
}

export async function deleteProject(id) {
  await pendingSave;
  const db = await openDb();
  const tx = db.transaction('projects', 'readwrite');
  const done = finished(tx);
  tx.objectStore('projects').delete(id);
  await done;
  await removeUnusedFiles();
}

function referencedFiles(record) {
  const ids = new Set();
  for (const page of record.doc.pages) {
    ids.add(page.fileId);
    for (const overlay of page.overlays) ids.add(overlay.fileId).add(overlay.originalId);
  }
  ids.add(record.doc.music?.fileId);
  ids.delete(null);
  ids.delete(undefined);
  return ids;
}

/** Free the media that no project uses any more. */
export async function removeUnusedFiles() {
  await pendingSave;
  const db = await openDb();
  const tx = db.transaction(['projects', 'files'], 'readwrite');
  const done = finished(tx);
  const files = tx.objectStore('files');
  const [records, keys] = await Promise.all([result(tx.objectStore('projects').getAll()), result(files.getAllKeys())]);
  const used = new Set(records.flatMap((record) => [...referencedFiles(record)]));
  keys.filter((key) => !used.has(key)).forEach((key) => files.delete(key));
  await done;
}
