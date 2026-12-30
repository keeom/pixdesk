import React, { useEffect, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import Transition from '../utils/Transition';

function AccountMenu() {
  const { user, accountUrl, signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const trigger = useRef(null);
  const panel = useRef(null);

  useEffect(() => {
    const onClick = ({ target }) => {
      if (!panel.current) return;
      if (!open || panel.current.contains(target) || trigger.current?.contains(target)) return;
      setOpen(false);
    };
    document.addEventListener('click', onClick);
    return () => document.removeEventListener('click', onClick);
  });

  useEffect(() => {
    const onKey = ({ keyCode }) => {
      if (open && keyCode === 27) setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  if (!user) return null; // local mode has no accounts

  const picture = user.picture;

  return (
    <div className="relative inline-flex">
      <button
        ref={trigger}
        type="button"
        className="inline-flex items-center gap-2 group"
        aria-haspopup="true"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {picture ? (
          <img className="w-8 h-8 rounded-full object-cover" src={picture} referrerPolicy="no-referrer" alt="" width="32" height="32" />
        ) : (
          <span className="w-8 h-8 rounded-full bg-cyan-500/20 text-cyan-700 dark:text-cyan-300 text-xs font-semibold inline-flex items-center justify-center">
            {(user.name || user.email || '?').slice(0, 1).toUpperCase()}
          </span>
        )}
        <span className="hidden sm:flex flex-col items-start leading-tight">
          <span className="text-sm font-medium text-gray-700 dark:text-gray-100 truncate max-w-[9rem]">
            {user.name || user.email}
          </span>
        </span>
      </button>
      <Transition
        className="origin-top-right z-20 absolute top-full right-0 min-w-56 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700/60 py-2 rounded-lg shadow-lg mt-1"
        show={open}
        enter="transition ease-out duration-200 transform"
        enterStart="opacity-0 -translate-y-2"
        enterEnd="opacity-100 translate-y-0"
        leave="transition ease-out duration-150"
        leaveStart="opacity-100"
        leaveEnd="opacity-0"
      >
        <div ref={panel}>
          <div className="px-3 pb-2 mb-1 border-b border-gray-200 dark:border-gray-700/60">
            <div className="text-sm font-medium text-gray-800 dark:text-gray-100 truncate">{user.email || user.name}</div>
          </div>
          <a
            className="block px-3 py-1.5 text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700/50"
            href={accountUrl}
          >
            Manage account
          </a>
          <button
            type="button"
            className="w-full text-left px-3 py-1.5 text-sm text-rose-500 hover:bg-gray-50 dark:hover:bg-gray-700/50"
            onClick={async () => setFailed(!(await signOut()))}
          >
            Sign out
          </button>
          {failed && (
            <p role="alert" className="px-3 text-xs text-rose-500">
              Could not sign out. Try again.
            </p>
          )}
        </div>
      </Transition>
    </div>
  );
}

export default AccountMenu;
