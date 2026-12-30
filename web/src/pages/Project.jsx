import React, { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { createProject, getProjectRecord, hydrateProject, revokeProjectUrls } from '../lib/projects';
import VideoEditor from './VideoEditor';

function Message({ children }) {
  return (
    <div className="h-[100dvh] grid place-items-center text-sm text-gray-500 dark:text-gray-400">
      <div className="text-center space-y-2 px-4">{children}</div>
    </div>
  );
}

const backLink = (
  <Link to="/" className="text-violet-500 underline">
    Back to your projects
  </Link>
);

/** Loads a saved project and opens it in the editor. */
function Project() {
  const { id } = useParams();
  const [project, setProject] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    setProject(null);
    setError('');
    (async () => {
      try {
        const record = await getProjectRecord(id);
        if (!record) throw new Error('This project does not exist in this browser.');
        const loaded = await hydrateProject(record);
        if (live) setProject(loaded);
        else revokeProjectUrls(loaded);
      } catch (err) {
        if (live) setError(err?.message || 'Could not open the project');
      }
    })();
    return () => {
      live = false;
    };
  }, [id]);

  if (error) {
    return (
      <Message>
        <p role="alert">{error}</p>
        {backLink}
      </Message>
    );
  }
  if (!project || project.id !== id) return <Message>Opening project…</Message>;
  return <VideoEditor key={project.id} project={project} />;
}

/** /video?from=clipdesk&name=… — the “Open in KeeFrame” link of Clipdesk. */
export function ClipdeskImport() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const started = useRef(false);
  const [error, setError] = useState('');
  const isLocal = useAuth().status === 'local'; // Clipdesk is on the person's computer
  const name = isLocal && params.get('from') === 'clipdesk' ? params.get('name') : null;

  useEffect(() => {
    if (!name || started.current) return;
    started.current = true;
    createProject({ type: 'video', aspect: '16:9', name: name.replace(/\.[^.]+$/, '').slice(0, 80) })
      .then((id) => navigate(`/project/${id}?${params}`, { replace: true }))
      .catch((err) => setError(err?.message || 'Could not create the project'));
  }, [name, navigate, params]);

  if (!name) return <Navigate to="/" replace />;
  return (
    <Message>
      <p>{error || 'Creating project…'}</p>
      {error && backLink}
    </Message>
  );
}

export default Project;
