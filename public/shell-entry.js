import './color-vision.js';
import {mountShell, shellParent} from './shell-session.js?v=tour-header';

const entry = document.querySelector('[data-amq-shell]').dataset;
const mode = entry.amqShell;
const standalone = new URLSearchParams(location.search).has('demo') || location.hostname.endsWith('.github.io') || location.protocol === 'file:';
const host = shellParent();

import {applyChristmasTheme} from './season.js';
applyChristmasTheme();
if (window === window.top && !standalone) {
  mountShell(mode);
} else {
  const controls = host && window.frameElement?.hasAttribute('data-tour-controls');
  if(controls) document.body.classList.add('tour-controls');
  host?.connect(controls?'controls':mode, window);
  await Promise.all([
    import(new URL(entry.amqEntry+'?v=tour-header',import.meta.url)),
    import('./shell-theme.js'),
  ]);
}
