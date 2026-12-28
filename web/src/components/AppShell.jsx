import React from 'react';
import Header from '../partials/Header';
import TemplateCredit from './TemplateCredit';

function AppShell({ children }) {
  return (
    <div className="min-h-[100dvh] flex flex-col">
      <Header />
      <main className="grow px-4 sm:px-6 lg:px-8 py-8 w-full max-w-7xl mx-auto">{children}</main>
      <footer className="px-4 sm:px-6 lg:px-8 py-6 w-full max-w-7xl mx-auto border-t border-gray-200 dark:border-gray-700/60">
        <TemplateCredit />
      </footer>
    </div>
  );
}

export default AppShell;
