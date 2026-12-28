import React from 'react';
import { Link } from 'react-router-dom';
import AccountMenu from '../components/AccountMenu';
import ThemeToggle from '../components/ThemeToggle';
import logo from '../images/leviatan-core-logo.jpg';

function Header() {
  return (
    <header className="sticky top-0 z-30 bg-white dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700/60">
      <div className="flex items-center justify-between h-16 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto">
        <Link to="/" className="flex items-center gap-3">
          <img src={logo} alt="" className="w-7 h-7 rounded object-cover ring-1 ring-cyan-400/30" />
          <span className="leading-tight">
            <span className="text-sm font-semibold text-gray-800 dark:text-gray-100 block">Pixdesk</span>
            <span className="text-[10px] text-cyan-500/90">Powered by Leviatan Core</span>
          </span>
        </Link>
        <div className="flex items-center space-x-3">
          <ThemeToggle />
          <AccountMenu />
        </div>
      </div>
    </header>
  );
}

export default Header;
