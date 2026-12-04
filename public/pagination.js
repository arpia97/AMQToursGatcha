// Attributes and field names are supplied by each view's existing navigation handler.
export function pagination(current, {pages, more, action, attrs = '', field = 'data-page', relative = false, zeroBased = false, href, summary = '', label = 'Pagination'} = {}) {
  const page = Math.max(1, Number(current) || 1);
  const known = Number.isInteger(pages) && pages > 0;
  const last = known ? pages : page + (more ? 1 : 0);
  const jumpMax = known || !more ? last : 10000;
  const attributes = action ? `data-action="${action}" ${attrs}` : attrs;
  function control(n, content, title, kind, disabled = false) {
    const common = `class="amq-page-${kind}" aria-label="${title}"`;
    if (disabled) return `<button type="button" ${common} disabled>${content}</button>`;
    if (href) return `<a ${common} href="${href(n)}">${content}</a>`;
    const value = relative ? n - page : n - Number(zeroBased);
    return `<button type="button" ${common} ${attributes} ${field}="${value}">${content}</button>`;
  }
  // A gap is a real ellipsis; an empty slot reserves space without implying another page.
  let slots;
  if (last <= 5) {
    slots = Array.from({length:5}, (_, i) => i < last ? i+1 : null);
  } else if (!known) {
    slots = [1, 'gap', last-2, last-1, last];
  } else if (page <= 3) {
    slots = [1, 2, 3, 'gap', last];
  } else if (page >= last-2) {
    slots = [1, 'gap', last-2, last-1, last];
  } else {
    slots = [1, 'gap', page, 'gap', last];
  }
  const numbers = slots.map(n=>{
    if (n === null) return '<span aria-hidden="true"></span>';
    if (n === 'gap') return '<span class="amq-page-gap" aria-hidden="true">…</span>';
    return n === page ? `<span class="amq-page-current" aria-current="page" aria-label="Page ${n}${known ? ' of '+last : ''}">${n}</span>` : control(n,n,'Page '+n,'number');
  }).join('');
  const arrow = direction => `<svg aria-hidden="true" focusable="false" viewBox="0 0 16 16"><path d="${direction==='back'?'M10 4L6 8l4 4':'M6 4l4 4-4 4'}"/></svg>`;
  const jump = last > 1 ? `<label class="amq-page-jump">Go to<input type="number" inputmode="numeric" min="1" max="${jumpMax}" placeholder="#"
    aria-label="Go to page, press Enter" enterkeyhint="go"></label><span hidden data-page-destination>${control(page,'Go','Go to page','destination')}</span>` : '';
  return `<nav class="amq-pages" aria-label="${label}" data-page-field="${field}" data-page-offset="${relative ? page : Number(zeroBased)}">
    <span class="amq-page-group">${control(page-1,arrow('back'),'Previous page','arrow',page<=1)}${numbers}${control(page+1,arrow('forward'),'Next page','arrow',page>=last)}</span>
    ${jump}${summary ? `<small class="amq-page-summary">${summary}</small>` : ''}</nav>`;
}

if (typeof document !== 'undefined') document.addEventListener('keydown', event => {
  if (event.key !== 'Enter' || event.isComposing || !event.target.matches?.('.amq-page-jump input')) return;
  event.preventDefault();
  event.stopPropagation();
  const input = event.target;
  if (!input.value || !Number.isSafeInteger(input.valueAsNumber) || !input.reportValidity()) return;
  const nav = input.closest('.amq-pages');
  const target = nav.querySelector('[data-page-destination] > *');
  if (target.matches('a')) {
    const url = new URL(target.href);
    url.searchParams.set('page', input.valueAsNumber);
    target.href = url.href;
  } else target.setAttribute(nav.dataset.pageField, input.valueAsNumber - Number(nav.dataset.pageOffset));
  target.click();
}, true);
