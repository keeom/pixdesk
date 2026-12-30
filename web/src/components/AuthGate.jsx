import React from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import logo from '../images/keeom-logo.jpg';

/** Shows the app in local mode or to signed-in people, and the sign-in page to others. */
function AuthGate({ children }) {
  const { status, refresh } = useAuth();
  const { pathname, search } = useLocation();
  if (status === 'local' || status === 'signedIn') return children;
  if (status === 'loading') return null;

  const params = new URLSearchParams(search);
  const failed = params.get('signin') === 'failed';
  const next = failed ? '/' : pathname + search;
  return (
    <main className="min-h-[100dvh] grid place-items-center p-4">
      <div className="w-full max-w-sm text-center bg-white dark:bg-gray-800 rounded-xl p-8 border border-gray-200/60 dark:border-gray-700/60">
        <img src={logo} alt="" className="w-12 h-12 mx-auto mb-4 rounded-lg object-cover" />
        <h1 className="text-xl font-semibold text-gray-800 dark:text-gray-100">KeeFrame</h1>
        {status === 'error' ? (
          <>
            <p role="alert" className="my-4 text-sm text-gray-500 dark:text-gray-400">
              KeeFrame is not available right now. Your projects are safe in this browser.
            </p>
            <button type="button" className="btn w-full bg-violet-500 hover:bg-violet-600 text-white" onClick={refresh}>
              Try again
            </button>
          </>
        ) : (
          <>
            <p className="my-4 text-sm text-gray-500 dark:text-gray-400">
              Create videos and thumbnails in your browser. Closed beta: you need an invite to join.
            </p>
            {failed && (
              <p role="alert" className="mb-4 text-sm text-red-500">
                Could not sign you in. Try again.
              </p>
            )}
            <a
              href={`/auth/login?${new URLSearchParams({ next })}`}
              className="btn w-full bg-violet-500 hover:bg-violet-600 text-white"
            >
              Sign in
            </a>
          </>
        )}
      </div>
    </main>
  );
}

export default AuthGate;
