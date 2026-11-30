// Render from the complete list, independently of the viewport and scroll position.
export const imageControl = '<span class="song-list-image-control"><button class="button secondary" type="button" data-copy-song-image>Copy screenshot</button> <small role="status"></small></span>';

export function tableImageData(table, title) {
  const cells = row => Array.from(row.cells, cell => cell.innerText.trim());
  const headers = cells(table.tHead.rows[0]).map(text => text.replace(/[↑↓↕]$/, '').trim());
  return {title, headers, rows: Array.from(table.tBodies[0].rows, cells)};
}

function wrapped(context, value, width) {
  const lines = [];
  for (const paragraph of String(value || '—').split(/\r?\n/)) {
    let line = '';
    for (const word of paragraph.trim().split(/\s+/)) {
      const joined = line ? line + ' ' + word : word;
      if (context.measureText(joined).width <= width) { line = joined; continue; }
      if (line) lines.push(line);
      line = '';
      for (const char of word) {
        if (line && context.measureText(line + char).width > width) { lines.push(line); line = ''; }
        line += char;
      }
    }
    lines.push(line);
  }
  return lines;
}

export async function songListPNG({title, headers, rows}) {
  if (!rows.length) throw new Error('No songs to copy.');
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  const font = '15px system-ui, sans-serif';
  ctx.font = font;
  const inset = 18, lineHeight = 21;
  const widths = headers.map((header, col) => {
    let width = ctx.measureText(header).width + 26;
    for (const row of rows) {
      for (const line of String(row[col] ?? '').split('\n')) {
        width = Math.max(width, ctx.measureText(line).width + 24);
      }
    }
    return Math.ceil(Math.min(col === 0 ? 72 : 290, Math.max(52, width)));
  });
  const blockWidth = Math.max(540, widths.reduce((a, b) => a + b, 0) + inset * 2);
  const titleFont = 'bold 22px system-ui, sans-serif';
  ctx.font = titleFont;
  const titleLines = wrapped(ctx, title, blockWidth - inset * 2);
  ctx.font = font;
  const head = 70 + titleLines.length * 29;
  const blocks = [[]];
  let height = head, maxHeight = head;
  for (const row of rows) {
    const cells = row.map((v, col) => wrapped(ctx, v, widths[col] - 18));
    const h = Math.max(...cells.map(lines => lines.length)) * lineHeight + 14;
    if (height + h > 5300 && blocks.at(-1).length) { blocks.push([]); height = head; }
    blocks.at(-1).push({cells, h});
    height += h;
    maxHeight = Math.max(height, maxHeight);
  }
  const w = blockWidth * blocks.length, h = maxHeight + inset;
  // Stay within mobile canvas pixel and dimension budgets on unusually large quiz pools.
  const scale = Math.min(1, 8192 / w, 8192 / h, Math.sqrt(15000000 / (w * h)));
  canvas.width = Math.ceil(w * scale);
  canvas.height = Math.ceil(h * scale);
  ctx.scale(scale, scale);
  ctx.fillStyle = '#14171f';
  ctx.fillRect(0, 0, w, h);
  for (const [i, block] of blocks.entries()) {
    const left = blockWidth * i + inset;
    ctx.fillStyle = '#f0f2f5';
    ctx.font = titleFont;
    titleLines.forEach((line, n) => ctx.fillText(line, left, 33 + n * 29));
    ctx.font = font;
    ctx.fillStyle = '#abdbc9';
    ctx.fillText('AMQ Tours  ·  ' + rows.length + (rows.length === 1 ? ' song' : ' songs'), left, head - 41);
    const draw = (cells, y, header = false) => {
      let x = left;
      cells.forEach((lines, col) => {
        const result = /Result|Your guess/.test(headers[col]) && lines[0];
        ctx.fillStyle = header ? '#b4bbca' : /^(?:✓|Hit|Correct)/.test(result) ? '#a2e2bc'
          : /^(?:×|✕|Miss|Incorrect|Life lost|Skipped|Timed Out)/.test(result) ? '#ffa8b5' : '#f0f2f5';
        lines.forEach((line, n) => ctx.fillText(line, x + 8, y + n * lineHeight));
        x += widths[col];
      });
    };
    draw(headers.map(label => [label]), head - 11, true);
    let top = head;
    for (const [j, {cells, h: rowHeight}] of block.entries()) {
      ctx.fillStyle = j % 2 ? '#191d26' : '#212630';
      ctx.fillRect(left, top, blockWidth - inset * 2, rowHeight - 1);
      draw(cells, top + 23);
      top += rowHeight;
    }
  }
  return new Promise((resolve, reject) => canvas.toBlob(blob =>
    blob ? resolve(blob) : reject(new Error('Could not create the screenshot.')), 'image/png'));
}

export async function copySongImage(button, data) {
  if (button.disabled) return;
  const status = button.parentElement.querySelector('[role=status]');
  status.textContent = 'Preparing image…';
  button.disabled = true;
  // Pass the promised PNG during the click so browsers retain user activation.
  const png = Promise.resolve().then(() => songListPNG(data));
  try {
    if (!navigator.clipboard?.write || !globalThis.ClipboardItem) throw new Error();
    await navigator.clipboard.write([new ClipboardItem({'image/png': png})]);
    status.textContent = 'Copied!';
  } catch {
    try {
      const blob = await png;
      const save = document.createElement('button');
      save.type = 'button';
      save.className = 'text-button';
      save.textContent = 'Save PNG';
      save.onclick = () => {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'AMQ Tours - Song List.png';
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
      };
      status.replaceChildren('Clipboard unavailable. ', save);
    } catch { status.textContent = 'Could not create the screenshot. Try again.'; }
  } finally { button.disabled = false; }
}
