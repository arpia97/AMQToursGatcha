import {mountShell, shellParent} from './shell-session.js?v=shared-wallet';

const entry = document.querySelector('[data-amq-shell]').dataset;
const mode = entry.amqShell;
const standalone = new URLSearchParams(location.search).has('demo') || location.hostname.endsWith('.github.io') || location.protocol === 'file:';
const host = shellParent();

if (window === window.top && !standalone) {
  mountShell(mode);
} else {
  host?.connect(mode, window);
  await Promise.all([
    import(new URL(entry.amqEntry+'?v=flash-song-wishlist',import.meta.url)),
    import('./shell-theme.js'),
  ]);
}
