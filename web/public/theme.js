// Runs before the page is drawn, so that it does not flash in the other theme.
// A file and not an inline script: the security policy forbids those.
const dark = localStorage.theme === 'dark' || !('theme' in localStorage);
document.documentElement.classList.toggle('dark', dark);
document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
