import React, { useState } from 'react';
import Sidebar from '../partials/Sidebar';
import Header from '../partials/Header';
import TemplateCredit from './TemplateCredit';

/** fitViewport: on large screens the page fills the window instead of scrolling. */
function AppShell({ title, children, actions = null, fitViewport = false }) {
  const [sidebarOpen, setSidebarOpen] = useState(false);

  return (
    <div className="flex h-screen overflow-hidden">
      <Sidebar sidebarOpen={sidebarOpen} setSidebarOpen={setSidebarOpen} />
      <div className="relative flex flex-col flex-1 overflow-y-auto overflow-x-hidden">
        <Header sidebarOpen={sidebarOpen} setSidebarOpen={setSidebarOpen} />
        <main className={fitViewport ? 'grow lg:grow-0 lg:shrink-0 lg:h-[calc(100dvh-4rem)] lg:min-h-[540px]' : 'grow'}>
          <div className={`px-4 sm:px-6 w-full mx-auto ${fitViewport ? 'py-3 lg:h-full lg:flex lg:flex-col' : 'lg:px-8 py-8 max-w-9xl'}`}>
            <div className={`sm:flex sm:justify-between sm:items-center ${fitViewport ? 'mb-2' : 'mb-8'}`}>
              <div className={fitViewport ? 'mb-2 sm:mb-0' : 'mb-4 sm:mb-0'}>
                <h1 className={`${fitViewport ? 'text-lg' : 'text-2xl md:text-3xl'} text-gray-800 dark:text-gray-100 font-bold`}>
                  {title}
                </h1>
              </div>
              {actions && (
                <div className="grid grid-flow-col sm:auto-cols-max justify-start sm:justify-end gap-2">
                  {actions}
                </div>
              )}
            </div>
            {children}
            <footer className={fitViewport ? 'mt-2' : 'mt-10 pt-6 border-t border-gray-200 dark:border-gray-700/60'}>
              <TemplateCredit compact={fitViewport} />
            </footer>
          </div>
        </main>
      </div>
    </div>
  );
}

export default AppShell;
