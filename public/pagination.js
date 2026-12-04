// Attributes and field names are supplied by each view's existing navigation handler.
export function pagination(current, {pages, more, action, attrs = '', field = 'data-page', relative = false, zeroBased = false, href, summary = '', label = 'Pagination'} = {}) {
  const page = Math.max(1, Number(current) || 1);
  const known = Number.isInteger(pages) && pages > 0;
  const last = known ? pages : page + (more ? 1 : 0);
  const jumpMax = known || !more ? last : 10000;
  const visible = new Set([1, page]);
  if (known) visible.add(last);
  for (let n = Math.max(1, Math.min(page - 1, last - 2)); n <= Math.min(last, Math.max(page + 1, 3)); n++) visible.add(n);
  const attributes = action ? `data-action="${action}" ${attrs}` : attrs;
  function control(n, content, title, kind, disabled = false) {
    const common = `class="amq-page-${kind}" aria-label="${title}"`;
    if (disabled) return `<button type="button" ${common} disabled>${content}</button>`;
    if (href) return `<a ${common} href="${href(n)}">${content}</a>`;
    const value = relative ? n - page : n - Number(zeroBased);
    return `<button type="button" ${common} ${attributes} ${field}="${value}">${content}</button>`;
  }
  let previous = 0;
  const numbers = [...visible].sort((a,b)=>a-b).map(n=>{
    const gap = previous && n > previous + 1 ? '<span class="amq-page-gap" aria-hidden="true">…</span>' : '';
    previous = n;
    return gap + (n === page ? `<span class="amq-page-current" aria-current="page" aria-label="Page ${n}${known ? ' of '+last : ''}">${n}</span>` : control(n,n,'Page '+n,'number'));
  }).join('');
  const jump = last > 1 ? `<label class="amq-page-jump">Go to<input type="number" inputmode="numeric" min="1" max="${jumpMax}" placeholder="#"
    aria-label="Go to page, press Enter" enterkeyhint="go"></label><span hidden data-page-destination>${control(page,'Go','Go to page','destination')}</span>` : '';
  return `<nav class="amq-pages" aria-label="${label}" data-page-field="${field}" data-page-offset="${relative ? page : Number(zeroBased)}">
    <span class="amq-page-group">${control(page-1,'‹','Previous page','arrow',page<=1)}${numbers}${control(page+1,'›','Next page','arrow',page>=last)}</span>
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
