import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import AppShell from '../components/AppShell';
import {
  createProject,
  deleteProject,
  duplicateProject,
  listProjects,
  removeUnusedFiles,
  renameProject,
} from '../lib/projects';
import { formatTime } from '../lib/videoProject';

const NEW_PROJECTS = [
  { type: 'video', title: 'Create video', hint: 'Clips, images, text and music. Exports MP4.' },
  { type: 'thumbnail', title: 'Create thumbnail', hint: 'A single image for your video. Exports PNG or JPG.' },
];
const FORMATS = [
  ['16:9', 'Landscape', 'w-8 h-[18px]'],
  ['9:16', 'Shorts', 'w-[18px] h-8'],
];

function timeAgo(timestamp) {
  const minutes = Math.round((Date.now() - timestamp) / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 60 * 24) return `${Math.round(minutes / 60)} h ago`;
  return new Date(timestamp).toLocaleDateString();
}

function NewProjectCard({ type, title, hint, disabled, onCreate }) {
  return (
    <div className="bg-white dark:bg-gray-800 rounded-xl p-5 border border-gray-200/60 dark:border-gray-700/60">
      <h2 className="text-lg font-semibold text-gray-800 dark:text-gray-100">{title}</h2>
      <p className="text-sm text-gray-500 dark:text-gray-400 mb-4">{hint}</p>
      <div className="grid grid-cols-2 gap-3">
        {FORMATS.map(([aspect, label, shape]) => (
          <button
            key={aspect}
            type="button"
            disabled={disabled}
            aria-label={`${title} ${aspect}`}
            onClick={() => onCreate(type, aspect)}
            className="h-24 flex flex-col items-center justify-center gap-2 rounded-lg border border-gray-200 dark:border-gray-700 hover:border-violet-500 hover:bg-violet-500/5 disabled:opacity-50 transition"
          >
            <span className={`${shape} rounded-sm border-2 border-violet-500`} aria-hidden="true" />
            <span className="text-xs text-gray-600 dark:text-gray-300">
              {label} · {aspect}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

function ProjectCard({ project, onRename, onDuplicate, onDelete }) {
  const thumbUrl = useMemo(() => (project.thumb ? URL.createObjectURL(project.thumb) : null), [project.thumb]);
  const isVideo = project.type === 'video';
  return (
    <article
      aria-label={project.name}
      className="bg-white dark:bg-gray-800 rounded-xl overflow-hidden border border-gray-200/60 dark:border-gray-700/60 hover:border-violet-400 transition"
    >
      <Link to={`/project/${project.id}`} className="block" title={`Open ${project.name}`}>
        <div className="relative h-40 bg-gray-200 dark:bg-gray-950 grid place-items-center">
          {thumbUrl ? (
            <img src={thumbUrl} alt="" className="absolute inset-0 w-full h-full object-contain" />
          ) : (
            <span className="text-xs text-gray-500">Empty</span>
          )}
          <span className="absolute bottom-2 right-2 rounded bg-black/70 px-1.5 py-0.5 text-[11px] text-white">
            {isVideo ? formatTime(project.duration) : 'Thumbnail'}
          </span>
        </div>
        <div className="px-3 pt-2.5">
          <h3 className="text-sm font-medium text-gray-800 dark:text-gray-100 truncate">{project.name}</h3>
          <p className="text-xs text-gray-500 dark:text-gray-400">
            {project.aspect} · Edited {timeAgo(project.updatedAt)}
          </p>
        </div>
      </Link>
      <div className="flex gap-3 px-3 pt-1.5 pb-2.5 text-xs">
        <button type="button" className="text-violet-600 dark:text-violet-300" onClick={() => onRename(project)}>
          Rename
        </button>
        <button type="button" className="text-violet-600 dark:text-violet-300" onClick={() => onDuplicate(project)}>
          Duplicate
        </button>
        <button type="button" className="text-red-500 ml-auto" onClick={() => onDelete(project)}>
          Delete
        </button>
      </div>
    </article>
  );
}

function Home() {
  const navigate = useNavigate();
  const [projects, setProjects] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    try {
      setProjects(await listProjects());
    } catch (err) {
      setProjects([]);
      setError(`Could not open your projects: ${err?.message || 'storage is not available'}`);
    }
  }, []);

  useEffect(() => {
    refresh();
    removeUnusedFiles().catch(() => {});
  }, [refresh]);

  /** Run an action on the stored projects, then show the result. */
  async function run(action) {
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (err) {
      setError(
        err?.name === 'QuotaExceededError'
          ? 'This browser has no space left. Delete a project you no longer need.'
          : err?.message || 'Something went wrong',
      );
    }
    await refresh();
    setBusy(false);
  }

  function rename(project) {
    const name = window.prompt('Project name', project.name)?.trim();
    if (name && name !== project.name) run(() => renameProject(project.id, name));
  }

  function remove(project) {
    if (window.confirm(`Delete “${project.name}”? This cannot be undone.`)) run(() => deleteProject(project.id));
  }

  return (
    <AppShell>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-10">
        {NEW_PROJECTS.map((item) => (
          <NewProjectCard
            key={item.type}
            {...item}
            disabled={busy}
            onCreate={(type, aspect) =>
              run(async () => navigate(`/project/${await createProject({ type, aspect })}`))
            }
          />
        ))}
      </div>

      <h1 className="text-xl font-bold text-gray-800 dark:text-gray-100 mb-1">Your projects</h1>
      <p className="text-xs text-gray-500 dark:text-gray-400 mb-4">
        Saved automatically in this browser, on this computer. Clearing the browser data deletes them.
      </p>
      {error && (
        <p role="alert" className="text-sm text-red-500 mb-4">
          {error}
        </p>
      )}
      {projects?.length === 0 && !error && (
        <p className="rounded-xl border-2 border-dashed border-gray-300 dark:border-gray-700 p-10 text-center text-sm text-gray-500">
          Nothing here yet. Create a video or a thumbnail to start.
        </p>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
        {projects?.map((project) => (
          <ProjectCard
            key={project.id}
            project={project}
            onRename={rename}
            onDuplicate={(p) => run(() => duplicateProject(p.id))}
            onDelete={remove}
          />
        ))}
      </div>
    </AppShell>
  );
}

export default Home;
