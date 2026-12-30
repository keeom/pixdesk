import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/** Right-click menu. `items`: { label, shortcut, disabled, danger, onSelect }, or null for a separator. */
function ContextMenu({ x, y, label, items, onClose }) {
  const ref = useRef(null);
  const [position, setPosition] = useState({ left: x, top: y });
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useLayoutEffect(() => {
    const { width, height } = ref.current.getBoundingClientRect();
    setPosition({
      left: Math.max(8, Math.min(x, window.innerWidth - width - 8)),
      top: Math.max(8, Math.min(y, window.innerHeight - height - 8)),
    });
  }, [x, y]);

  useEffect(() => {
    const previous = document.activeElement;
    ref.current.focus();
    const close = () => closeRef.current();
    const outside = (e) => !ref.current?.contains(e.target) && close();
    document.addEventListener('pointerdown', outside, true);
    window.addEventListener('blur', close);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('blur', close);
      window.removeEventListener('resize', close);
      // Unless something else took the focus, leave it where it was.
      if (document.activeElement === document.body) previous?.focus?.({ preventScroll: true });
    };
  }, []);

  function onKeyDown(e) {
    e.stopPropagation();
    if (e.key === 'Escape' || e.key === 'Tab') {
      e.preventDefault();
      onClose();
      return;
    }
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const buttons = [...ref.current.querySelectorAll('button:not(:disabled)')];
    const index = buttons.indexOf(document.activeElement);
    const next = index < 0 ? (step > 0 ? 0 : buttons.length - 1) : (index + step + buttons.length) % buttons.length;
    buttons[next]?.focus();
  }

  return createPortal(
    <div
      ref={ref}
      role="menu"
      aria-label={label}
      tabIndex={-1}
      style={position}
      onKeyDown={onKeyDown}
      onContextMenu={(e) => e.preventDefault()}
      className="fixed z-50 w-56 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 shadow-lg p-1.5 outline-none"
    >
      {items.map((item, index) =>
        item ? (
          <button
            key={item.label}
            type="button"
            role="menuitem"
            disabled={item.disabled}
            onClick={() => {
              onClose();
              item.onSelect();
            }}
            className={`w-full flex items-center justify-between gap-3 rounded-lg px-3 py-1.5 text-sm text-left outline-none enabled:hover:bg-violet-500/10 focus-visible:bg-violet-500/10 disabled:opacity-40 ${
              item.danger ? 'text-red-500' : 'text-gray-700 dark:text-gray-200'
            }`}
          >
            {item.label}
            {item.shortcut && <span className="text-xs text-gray-400">{item.shortcut}</span>}
          </button>
        ) : (
          <div key={`separator-${index}`} role="separator" className="my-1 border-t border-gray-200 dark:border-gray-700" />
        ),
      )}
    </div>,
    document.body,
  );
}

export default ContextMenu;
