// Draws the covers and the pages of a book on canvases. Nothing here knows
// about turning: engine.js puts these pictures on the sheets of the 3D book.

export const clamp = (value, low = 0, high = 1) => Math.max(low, Math.min(high, value));

const canvasOf = (width, height) => {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width);
  canvas.height = Math.round(height);
  return canvas;
};

// The same "random" marks every time, so paper and leather never flicker.
function marks(seed) {
  let state = seed;
  return () => (state = (state * 16807) % 2147483647) / 2147483647;
}

const hexToRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

// ---------- Values ----------

export function formatCell(value, type, compact) {
  if (value === null || value === undefined) return '';
  if (type === 'number' && typeof value === 'number') {
    return new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(value);
  }
  if (type === 'date' && typeof value === 'string') {
    const [year, month, day] = value.split('-').map(Number);
    if (year && month && day) {
      return new Intl.DateTimeFormat(undefined, {
        day: 'numeric',
        month: 'short',
        // on a phone the year is left out while it is this year, to keep the words large
        ...(compact && year === new Date().getFullYear() ? {} : { year: compact ? '2-digit' : 'numeric' }),
      }).format(new Date(year, month - 1, day));
    }
  }
  return String(value);
}

// Columns share the page width by what they hold: words need more room than
// a number or a tick. The first column is the row's label, so it is never narrow.
const WIDTH_SHARE = { text: 1.5, date: 1.15, number: 1, checkbox: 0.7 };

function columnEdges(columns, left, width) {
  const shares = columns.map((column, index) => (index === 0 ? (column.data_type === 'text' ? 1.5 : 1.15) : WIDTH_SHARE[column.data_type] ?? 1));
  const total = shares.reduce((sum, share) => sum + share, 0);
  const edges = [left];
  shares.forEach((share) => edges.push(edges[edges.length - 1] + (share / total) * width));
  return edges;
}

// ---------- Text that fits ----------

function shorten(g, text, width) {
  if (g.measureText(text).width <= width) return text;
  let kept = text;
  while (kept.length > 1 && g.measureText(`${kept}…`).width > width) kept = kept.slice(0, -1);
  return `${kept.trimEnd()}…`;
}

// Splits text into at most `most` lines; the last one is shortened if needed.
function wrap(g, text, width, most) {
  const words = text.split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  while (words.length) {
    const next = line ? `${line} ${words[0]}` : words[0];
    if (line && g.measureText(next).width > width) {
      if (lines.length === most - 1) return [...lines, shorten(g, [line, ...words].join(' '), width)];
      lines.push(line);
      line = '';
    } else {
      line = next;
      words.shift();
    }
  }
  if (line) lines.push(shorten(g, line, width));
  return lines;
}

// One cell: full size if it fits, then a little smaller, then two small lines.
function cellText(g, text, { x, width, base, rowHeight, align, font, size }) {
  g.textAlign = align;
  font(size);
  if (g.measureText(text).width <= width) {
    g.fillText(text, x, base);
    return;
  }
  font(size * 0.88);
  if (g.measureText(text).width <= width) {
    g.fillText(text, x, base);
    return;
  }
  const small = size * 0.75;
  font(small);
  const lines = align === 'right' ? [shorten(g, text, width)] : wrap(g, text, width, 2);
  const step = rowHeight * 0.42;
  lines.forEach((line, index) => g.fillText(line, x, lines.length === 1 ? base - 1 : base - step + 2.5 + index * step));
}

// ---------- Page layout, shared with the reader ----------

const TOP = 86; // heading
const HEAD_ROW = 30; // column names
const FOOT = 48; // page number
const ROW = 34;

export const linesThatFit = (height) => Math.floor((height - TOP - HEAD_ROW - FOOT) / ROW);
const marginOf = (layout) => ({ inner: layout.width * (layout.compact ? 0.065 : 0.08), outer: layout.width * (layout.compact ? 0.04 : 0.06) });

// ---------- Paper ----------

const blankSheets = new Map();
export const forgetPaper = () => blankSheets.clear();

function paper(look, layout, back) {
  const key = [look.name, look.night, back, layout.width, layout.height, layout.scale].join();
  if (!blankSheets.has(key)) {
    if (blankSheets.size > 3) blankSheets.clear();
    blankSheets.set(key, makePaper(look, layout, back));
  }
  const made = blankSheets.get(key);
  const canvas = canvasOf(made.width, made.height);
  const g = canvas.getContext('2d');
  g.drawImage(made, 0, 0);
  g.scale(layout.scale, layout.scale);
  return [canvas, g];
}

function makePaper(look, layout, back) {
  const { width, height, scale } = layout;
  const canvas = canvasOf(width * scale, height * scale);
  const g = canvas.getContext('2d');
  const random = marks(back ? 31 : 77);
  g.scale(scale, scale);
  g.fillStyle = look.paper;
  g.fillRect(0, 0, width, height);
  if (look.name === 'account') {
    // fibres of handmade paper
    const count = Math.round((width * height) / 480);
    for (let i = 0; i < count; i += 1) {
      const x = random() * width;
      const y = random() * height;
      const long = 3 + random() * 11;
      const angle = random() * 6;
      g.strokeStyle = random() > 0.5 ? 'rgba(140,96,40,.13)' : `rgba(255,255,255,${look.night ? 0.04 : 0.4})`;
      g.lineWidth = 0.5 + random() * 0.5;
      g.beginPath();
      g.moveTo(x, y);
      g.quadraticCurveTo(x + long * Math.cos(angle), y + long, x + long, y + long * Math.sin(angle));
      g.stroke();
    }
  } else {
    for (let i = 0; i < 900; i += 1) {
      g.fillStyle = random() > 0.5 ? 'rgba(90,80,50,.035)' : `rgba(255,255,255,${look.night ? 0.02 : 0.3})`;
      g.fillRect(random() * width, random() * height, 1.4, 1.4);
    }
  }
  // the shadow where the page falls into the spine
  const deep = width * 0.16;
  const fall = g.createLinearGradient(back ? width : 0, 0, back ? width - deep : deep, 0);
  const dark = look.night ? '0,0,0' : '50,32,16';
  fall.addColorStop(0, `rgba(${dark},.42)`);
  fall.addColorStop(0.25, `rgba(${dark},.15)`);
  fall.addColorStop(1, `rgba(${dark},0)`);
  g.fillStyle = fall;
  g.fillRect(0, 0, width, height);
  return canvas;
}

// ---------- Pages ----------

// Draws one page and returns { canvas, spots }. `spots` lists what a finger can
// touch on it: { top, bottom, left?, right?, does: {...} } in page units.
export function drawPage(page, { look, layout, back = false, valueOf, foundRowId, today, canEdit }) {
  const [canvas, g] = paper(look, layout, back);
  const { width, height, compact } = layout;
  const margin = marginOf(layout);
  const left = back ? margin.outer : margin.inner;
  const right = width - (back ? margin.inner : margin.outer);
  const across = right - left;
  const spots = [];
  let canWrite = false; // there is an empty line to tap
  const font = (size, weight = look.bodyWeight, family = look.body) => {
    g.font = `${weight} ${size}px ${family}, "Noto Sans Telugu", "Noto Sans Devanagari", sans-serif`;
  };
  g.textBaseline = 'alphabetic';

  if (!page) {
    // a blank ruled page
    g.fillStyle = look.line;
    g.globalAlpha = 0.55;
    for (let y = TOP + HEAD_ROW; y < height - FOOT; y += ROW) g.fillRect(left, y, across, 1);
    return { canvas, spots };
  }

  heading();
  if (page.type === 'contents') contents();
  else if (page.columns.length === 0) say('This table has no columns yet.');
  else table();
  foot();
  return { canvas, spots };

  function say(text) {
    font(17);
    g.fillStyle = look.ink;
    g.textAlign = 'left';
    wrap(g, text, across, 3).forEach((line, index) => g.fillText(line, left + 4, TOP + 30 + index * 24));
  }

  function heading() {
    const name = page.type === 'contents' ? 'Contents' : page.table_name;
    const aside = page.type === 'table' && !page.starts_table ? 'continued' : '';
    font(14);
    const room = aside ? g.measureText(aside).width + 14 : 0;
    let size = look.name === 'account' ? 29 : 30;
    font(size, look.titleWeight, look.title);
    const wide = g.measureText(name).width;
    if (wide > across - room) {
      size = Math.max(19, (size * (across - room)) / wide);
      font(size, look.titleWeight, look.title);
    }
    g.fillStyle = look.head;
    const title = shorten(g, name, across - room);
    if (look.name === 'leather' && g.measureText(title).width < across - room * 2) {
      g.textAlign = 'center';
      g.fillText(title, (left + right) / 2, 50);
    } else {
      g.textAlign = 'left';
      g.fillText(title, left, 50);
    }
    g.textAlign = 'right';
    if (aside) {
      font(14);
      g.fillText(aside, right, 50);
    }
    if (page.column_parts > 1) {
      font(12.5);
      g.globalAlpha = 0.85;
      g.fillText(`Columns, part ${page.column_part} of ${page.column_parts}`, right, 76);
      g.globalAlpha = 1;
    }
    if (look.name === 'account') {
      // underlined twice by hand
      g.strokeStyle = look.rule;
      g.lineWidth = 1.5;
      for (const y of [59, 62.5]) {
        g.beginPath();
        for (let x = left; x <= right; x += 6) g.lineTo(x, y + Math.sin(x * 0.09) * 0.5);
        g.stroke();
      }
    }
    g.textAlign = 'left';
  }

  function contents() {
    if (!page.entries.length) {
      say('This book has no tables yet.');
      return;
    }
    const step = Math.min(52, (height - TOP - FOOT) / page.entries.length);
    const size = Math.min(21, step * 0.62);
    page.entries.forEach((entry, index) => {
      const base = TOP + step * (index + 0.62);
      font(size);
      g.fillStyle = look.ink;
      const number = String(entry.page_number);
      g.textAlign = 'right';
      g.fillText(number, right - 4, base);
      const numberWidth = g.measureText(number).width;
      g.textAlign = 'left';
      const name = shorten(g, entry.table_name, across - numberWidth - 34);
      g.fillText(name, left + 4, base);
      g.fillStyle = look.head;
      g.globalAlpha = 0.6;
      for (let x = left + 14 + g.measureText(name).width; x < right - 14 - numberWidth; x += 7) g.fillRect(x, base - 3, 1.6, 1.6);
      g.globalAlpha = 1;
      spots.push({ top: base - step * 0.7, bottom: base + step * 0.3, does: { type: 'page', number: entry.page_number } });
    });
  }

  function table() {
    const { columns } = page;
    const edges = columnEdges(columns, left, across);
    const lines = layout.rows + 2; // two lines are kept for the totals of a cash book
    const first = TOP + HEAD_ROW;
    const totals = page.totals?.some(Boolean) ? page.totals : null;
    const forward = Boolean(totals && totals.some((total) => total && total.brought_forward !== 0));
    const totalLines = totals ? (forward ? 2 : 1) : 0;
    const bodyLines = lines - totalLines;
    const bottom = first + lines * ROW;
    const pad = compact ? 4 : 6;
    const place = (column, index) => {
      if (column.data_type === 'number') return ['right', edges[index + 1] - pad];
      if (column.data_type === 'checkbox') return ['center', (edges[index] + edges[index + 1]) / 2];
      return ['left', edges[index] + pad];
    };

    // Numbers and dates in one column are all written the same size.
    const sizes = columns.map((column, index) => {
      if (column.data_type !== 'number' && column.data_type !== 'date') return look.size;
      const room = edges[index + 1] - edges[index] - pad * 2;
      const widest = (weight, texts) => {
        font(look.size, weight);
        return Math.max(1, ...texts.map((text) => g.measureText(text).width));
      };
      const body = widest(look.bodyWeight, page.rows.map((row) => formatCell(valueOf(row, column, index), column.data_type, compact)));
      const sums = totals?.[index] ? widest(700, [formatCell(totals[index].running, 'number')]) : 1;
      return clamp((look.size * room) / Math.max(body, sums), look.size * 0.62, look.size);
    });

    // rows that stand out, under the writing
    page.rows.forEach((row, index) => {
      const top = first + index * ROW;
      if (row.id === foundRowId) {
        g.fillStyle = look.rule;
        g.globalAlpha = 0.2;
        g.fillRect(left, top, across, ROW);
        g.globalAlpha = 1;
      }
      if (columns.some((column, i) => column.data_type === 'date' && valueOf(row, column, i) === today)) {
        g.fillStyle = look.rule;
        g.fillRect(left - 5, top + 3, 3, ROW - 6);
      }
    });

    // column names
    if (look.name === 'leather') {
      g.fillStyle = look.head;
      g.globalAlpha = 0.1;
      g.fillRect(left, TOP - 4, across, HEAD_ROW + 4);
      g.globalAlpha = 1;
    }
    g.fillStyle = look.head;
    columns.forEach((column, index) => {
      const [align, x] = place(column, index);
      const cell = { x, align, base: TOP + 20, width: edges[index + 1] - edges[index] - pad * 2, rowHeight: HEAD_ROW };
      cellText(g, column.name, { ...cell, size: look.headSize, font: (size) => font(size, 700) });
    });

    // ruling
    for (let line = 0; line <= lines; line += 1) {
      const heavy = line === 0 || (totalLines && line === bodyLines);
      g.fillStyle = heavy ? look.rule : look.line;
      g.fillRect(left, first + line * ROW - 0.5, across, 1);
    }
    for (let index = 1; index < columns.length; index += 1) {
      const x = edges[index];
      const top = TOP - 6;
      // the words "Carried forward" run across the columns before the first amount
      const bottom = first + (totals && index <= columns.findIndex((column) => column.data_type === 'number') - 1 ? bodyLines : lines) * ROW;
      if (look.name === 'account') {
        // a fold in the paper, the way a bahi khata marks its columns
        g.fillStyle = look.night ? 'rgba(0,0,0,.45)' : 'rgba(120,84,40,.2)';
        g.fillRect(x - 1.2, top, 1.2, bottom - top);
        g.fillStyle = look.night ? 'rgba(255,255,255,.07)' : 'rgba(255,255,255,.75)';
        g.fillRect(x, top, 1.4, bottom - top);
        if (index === 1) {
          g.fillStyle = look.rule;
          g.globalAlpha = 0.7;
          g.fillRect(x + 2, top, 1, bottom - top);
          g.globalAlpha = 1;
        }
      } else {
        g.fillStyle = look.rule;
        g.globalAlpha = 0.7;
        g.fillRect(x - 1.5, top, 0.9, bottom - top);
        g.fillRect(x + 1, top, 0.9, bottom - top);
        g.globalAlpha = 1;
      }
    }

    // entries
    page.rows.forEach((row, line) => {
      const top = first + line * ROW;
      columns.forEach((column, index) => {
        const value = valueOf(row, column, index);
        const [align, x] = place(column, index);
        if (column.data_type === 'checkbox') {
          box(x, top + ROW / 2, Boolean(value));
          if (canEdit) spots.push({ top, bottom: top + ROW, left: edges[index], right: edges[index + 1], does: { type: 'tick', row, column, value: !value } });
          return;
        }
        const text = formatCell(value, column.data_type, compact);
        if (!text) return;
        g.fillStyle = look.ink;
        // handwriting never sits perfectly on the line
        const drift = look.name === 'account' ? Math.sin((line + 3) * (index + 2) * 1.7) * 0.9 : 0;
        cellText(g, text, { x, align, base: top + ROW - 10 + drift, width: edges[index + 1] - edges[index] - pad * 2, rowHeight: ROW, size: sizes[index], font });
      });
    });

    // Empty lines at the end of a table are there to be written on.
    const empty = bodyLines - page.rows.length;
    if (canEdit && page.last_rows && empty > 0) {
      canWrite = true;
      const top = first + page.rows.length * ROW;
      font(look.size * 0.88);
      g.fillStyle = look.ink;
      g.globalAlpha = look.night ? 0.62 : 0.55;
      g.textAlign = 'left';
      const words = '+ Tap here to write';
      const room = columns.length > 1 ? edges[1] - left - pad : across;
      g.fillText(g.measureText(words).width <= room ? words : '+ Write', left + pad, top + ROW - 10);
      g.globalAlpha = 1;
      spots.push({ top, bottom: top + empty * ROW, does: { type: 'write', tableId: page.table_id } });
    }

    if (totals) {
      if (forward) totalLine(bodyLines, 'Brought forward', 'brought_forward', false);
      totalLine(lines - 1, page.last_rows ? 'Total' : 'Carried forward', 'running', true);
    }

    function totalLine(line, label, field, strong) {
      const base = first + (line + 1) * ROW - 10;
      const firstNumber = columns.findIndex((column) => column.data_type === 'number');
      g.fillStyle = strong ? look.head : look.ink;
      columns.forEach((column, index) => {
        if (!totals[index]) return;
        const cellWidth = edges[index + 1] - edges[index] - pad * 2;
        cellText(g, formatCell(totals[index][field], 'number'), { x: edges[index + 1] - pad, align: 'right', base, width: cellWidth, rowHeight: ROW, size: sizes[index], font: (size) => font(size, strong ? 700 : look.bodyWeight) });
        if (strong) {
          g.fillStyle = look.rule;
          g.fillRect(edges[index] + 6, bottom + 2.5, edges[index + 1] - edges[index] - 10, 1);
          g.fillStyle = look.head;
        }
      });
      if (firstNumber !== 0) {
        const room = (firstNumber < 0 ? right : edges[firstNumber]) - left - pad * 2;
        cellText(g, label, { x: left + pad, align: 'left', base, width: room, rowHeight: ROW, size: look.size, font: (size) => font(size, strong ? 700 : look.bodyWeight) });
      }
    }

    function box(x, y, on) {
      const side = 18;
      g.strokeStyle = look.ink;
      g.globalAlpha = 0.6;
      g.lineWidth = 1.2;
      g.strokeRect(x - side / 2, y - side / 2, side, side);
      g.globalAlpha = 1;
      if (!on) return;
      g.strokeStyle = look.head;
      g.lineWidth = 2.8;
      g.lineCap = 'round';
      g.lineJoin = 'round';
      g.beginPath();
      g.moveTo(x - 6, y);
      g.lineTo(x - 1.5, y + 5.5);
      g.lineTo(x + 9, y - 9);
      g.stroke();
    }
  }

  function foot() {
    font(13.5);
    g.fillStyle = look.ink;
    g.globalAlpha = 0.8;
    g.textAlign = back ? 'left' : 'right';
    g.fillText(String(page.page_number), back ? left : right, height - 14);
    if (canEdit && !canWrite && page.type === 'table' && page.last_rows && page.columns.length > 0) {
      g.textAlign = back ? 'right' : 'left';
      g.fillText('+ Add a row', back ? right : left, height - 14);
      spots.push({ top: height - 34, bottom: height, does: { type: 'write', tableId: page.table_id } });
    }
    g.globalAlpha = 1;
    g.textAlign = 'left';
  }
}

// ---------- Covers ----------

// The front cover. `width` and `height` are the size of the picture in pixels.
export function drawCover({ look, title, subtitle, width, height }) {
  const canvas = canvasOf(width, height);
  const g = canvas.getContext('2d');
  const w = 600;
  const h = (600 * height) / width;
  g.scale(width / w, width / w);
  const random = marks(5);
  g.fillStyle = look.cover;
  g.fillRect(0, 0, w, h);
  if (look.name === 'leather') {
    for (let i = 0; i < 5200; i += 1) {
      g.strokeStyle = random() > 0.45 ? 'rgba(0,0,0,.13)' : 'rgba(255,240,220,.045)';
      g.lineWidth = 0.9;
      g.beginPath();
      g.arc(random() * w, random() * h, 1.5 + random() * 3.4, random() * 6, random() * 6 + 2);
      g.stroke();
    }
    leatherCover(g, w, h, title, subtitle);
  } else {
    for (let y = 0; y < h; y += 2) {
      g.fillStyle = `rgba(0,0,0,${0.16 * random()})`;
      g.fillRect(0, y, w, 1);
    }
    for (let x = 0; x < w; x += 2) {
      g.fillStyle = `rgba(255,215,190,${0.1 * random()})`;
      g.fillRect(x, 0, 1, h);
    }
    clothCover(g, w, h, title, subtitle, look);
  }
  // the hinge beside the spine
  const hinge = g.createLinearGradient(0, 0, 46, 0);
  [[0, 'rgba(0,0,0,.45)'], [0.35, 'rgba(255,255,255,.12)'], [0.72, 'rgba(0,0,0,.38)'], [0.86, 'rgba(255,255,255,.12)'], [1, 'rgba(0,0,0,0)']].forEach(([at, color]) => hinge.addColorStop(at, color));
  g.fillStyle = hinge;
  g.fillRect(0, 0, 46, h);
  return canvas;
}

// Largest size at which the title fits in the lines allowed.
function fitTitle(g, text, { family, weight, from, to, width, most }) {
  let lines = [];
  for (let size = from; size >= to; size -= 2) {
    g.font = `${weight} ${size}px ${family}, "Noto Sans Telugu", "Noto Sans Devanagari", sans-serif`;
    lines = wrap(g, text, width, most);
    if (!lines.some((line) => line.endsWith('…')) || size - 2 < to) return { size, lines };
  }
  return { size: to, lines };
}

function clothCover(g, w, h, title, subtitle, look) {
  const middle = w / 2 + 14;
  const cream = '#f6e6c4';
  const gold = '#e9b949';
  const stitch = (x1, y1, x2, y2, color, thick = 3.2, dash = [11, 7]) => {
    g.setLineDash(dash);
    g.lineCap = 'round';
    g.lineWidth = thick;
    for (const [shift, stroke] of [[1.6, 'rgba(30,0,5,.5)'], [0, color]]) {
      g.strokeStyle = stroke;
      g.beginPath();
      g.moveTo(x1 + shift, y1 + shift);
      g.lineTo(x2 + shift, y2 + shift);
      g.stroke();
    }
    g.setLineDash([]);
  };
  const frame = (inset, color) => {
    const [l, t, r, b] = [44 + inset, 18 + inset, w - 18 - inset, h - 18 - inset];
    stitch(l, t, r, t, color);
    stitch(r, t, r, b, color);
    stitch(r, b, l, b, color);
    stitch(l, b, l, t, color);
  };
  frame(0, cream);
  frame(14, gold);
  frame(62, cream);
  g.save();
  g.beginPath();
  g.rect(110, 84, w - 194, h - 168);
  g.clip();
  for (let x = -h; x < w + h; x += 58) {
    stitch(x, 0, x + h, h, cream, 2.6, [9, 8]);
    stitch(x + h, 0, x, h, gold, 2.6, [9, 8]);
  }
  g.restore();
  g.fillStyle = gold;
  const dot = (x, y) => {
    g.beginPath();
    g.arc(x, y, 3.6, 0, 7);
    g.fill();
  };
  for (let x = 78; x < w - 40; x += 36) [56, h - 56].forEach((y) => dot(x, y));
  for (let y = 92; y < h - 80; y += 36) [78, w - 52].forEach((x) => dot(x, y));

  // the paper label, pasted on
  const labelWidth = 370;
  const name = fitTitle(g, title, { family: '"Yatra One"', weight: 400, from: 50, to: 26, width: labelWidth - 52, most: 3 });
  const labelHeight = 74 + name.lines.length * name.size * 1.16 + (subtitle ? 40 : 0);
  const top = h * 0.4 - labelHeight / 2;
  const x = middle - labelWidth / 2;
  g.shadowColor = 'rgba(30,0,0,.6)';
  g.shadowBlur = 14;
  g.shadowOffsetY = 5;
  g.fillStyle = '#f6ead0';
  g.fillRect(x, top, labelWidth, labelHeight);
  g.shadowColor = 'transparent';
  g.shadowOffsetY = 0;
  g.strokeStyle = look.cover;
  g.lineWidth = 2;
  g.strokeRect(x + 9, top + 9, labelWidth - 18, labelHeight - 18);
  g.textAlign = 'center';
  g.fillStyle = look.cover;
  let base = top + 28 + name.size;
  g.font = `400 ${name.size}px "Yatra One", "Noto Sans Telugu", sans-serif`;
  name.lines.forEach((line) => {
    g.fillText(line, middle, base);
    base += name.size * 1.16;
  });
  if (subtitle) {
    g.fillStyle = '#1d2c66';
    g.font = '400 29px Kalam, "Noto Sans Telugu", sans-serif';
    g.fillText(shorten(g, subtitle, labelWidth - 44), middle, base - name.size * 1.16 + 46);
  }
}

function leatherCover(g, w, h, title, subtitle) {
  const middle = w / 2 + 14;
  const gold = g.createLinearGradient(0, 0, w, h);
  ['#f3dc97', '#b98c36', '#f0d68b', '#a87c2b', '#e8c974'].forEach((color, index) => gold.addColorStop(index / 4, color));
  const frame = (inset, thick) => {
    g.lineWidth = thick;
    g.strokeStyle = 'rgba(0,0,0,.5)';
    g.strokeRect(53.5 + inset, 26 + inset, w - 76 - 2 * inset, h - 48 - 2 * inset);
    g.strokeStyle = gold;
    g.strokeRect(52 + inset, 24 + inset, w - 76 - 2 * inset, h - 48 - 2 * inset);
  };
  frame(0, 5);
  frame(12, 1.6);
  frame(56, 2);
  frame(62, 1);
  for (const [x, y, a, b] of [[64, 36, 1, 1], [w - 36, 36, -1, 1], [64, h - 36, 1, -1], [w - 36, h - 36, -1, -1]]) {
    g.save();
    g.translate(x, y);
    g.scale(a, b);
    g.strokeStyle = gold;
    g.fillStyle = gold;
    g.lineWidth = 2.4;
    for (const radius of [12, 22, 32]) {
      g.beginPath();
      g.arc(0, 0, radius, 0, Math.PI / 2);
      g.stroke();
    }
    for (const turn of [0.26, 0.785, 1.31]) {
      g.beginPath();
      g.ellipse(Math.cos(turn) * 40, Math.sin(turn) * 40, 7, 3, turn, 0, 7);
      g.fill();
    }
    g.restore();
  }
  g.textAlign = 'center';
  g.fillStyle = gold;
  g.shadowColor = 'rgba(0,0,0,.55)';
  g.shadowOffsetY = 2;
  g.shadowBlur = 2;
  const name = fitTitle(g, title, { family: '"EB Garamond"', weight: 700, from: 78, to: 34, width: w - 236, most: 3 });
  let base = h * 0.4 - ((name.lines.length - 1) * name.size) / 2;
  name.lines.forEach((line) => {
    g.fillText(line, middle, base);
    base += name.size * 1.04;
  });
  base -= name.size * 1.04;
  if (subtitle) {
    g.font = '500 32px "EB Garamond", "Noto Sans Telugu", serif';
    base += 50;
    g.fillText(shorten(g, subtitle, w - 230), middle, base);
  }
  base += 34;
  g.fillRect(middle - 94, base - 1, 78, 2);
  g.fillRect(middle + 16, base - 1, 78, 2);
  g.save();
  g.translate(middle, base);
  g.rotate(Math.PI / 4);
  g.fillRect(-6, -6, 12, 12);
  g.restore();
  g.shadowColor = 'transparent';
}

// The paper pasted inside the covers.
export function drawLining(look, ratio) {
  const w = 500;
  const h = Math.round(500 * ratio);
  const canvas = canvasOf(w, h);
  const g = canvas.getContext('2d');
  const random = marks(11);
  if (look.name === 'leather') {
    // marbled
    g.fillStyle = look.cover;
    g.fillRect(0, 0, w, h);
    const inks = ['#8c2a2f', '#d9b566', '#1f335c', '#efe6cd', '#173c2d'];
    g.globalAlpha = 0.85;
    for (let i = 0; i < 62; i += 1) {
      g.strokeStyle = inks[i % 5];
      g.lineWidth = 2 + random() * 6;
      g.beginPath();
      const y = (i * h) / 58 - 20;
      for (let x = -10; x <= w + 10; x += 5) g.lineTo(x, y + Math.abs(((x + (i % 2) * 2 + 62) % 62) - 31) * 1.15 + Math.sin(x * 0.05 + i * 0.7) * 7);
      g.stroke();
    }
    g.globalAlpha = 1;
  } else {
    // block-printed flowers
    g.fillStyle = '#ecc263';
    g.fillRect(0, 0, w, h);
    g.fillStyle = look.cover;
    let odd = false;
    for (let y = 22; y < h; y += 44) {
      for (let x = odd ? 22 : 44; x < w; x += 44) {
        for (let petal = 0; petal < 4; petal += 1) {
          const turn = (petal * Math.PI) / 2;
          g.beginPath();
          g.ellipse(x + Math.cos(turn) * 6, y + Math.sin(turn) * 6, 5, 2.6, turn, 0, 7);
          g.fill();
        }
      }
      odd = !odd;
    }
  }
  if (look.night) {
    g.fillStyle = 'rgba(0,0,0,.55)';
    g.fillRect(0, 0, w, h);
  }
  return canvas;
}

// The cut edges of the pages, seen from the side.
export function drawEdges(look) {
  const canvas = canvasOf(64, 128);
  const g = canvas.getContext('2d');
  const random = marks(3);
  for (let y = 0; y < 128; y += 1) {
    g.fillStyle = y % 3 ? look.edge[0] : look.edge[1];
    g.globalAlpha = 0.6 + random() * 0.4;
    g.fillRect(0, y, 64, 1);
  }
  if (look.name === 'leather') {
    const gilt = g.createLinearGradient(0, 0, 0, 128);
    gilt.addColorStop(0, '#fff3c4');
    gilt.addColorStop(0.5, '#b98c36');
    gilt.addColorStop(1, '#fbe6a4');
    g.globalAlpha = 0.5;
    g.fillStyle = gilt;
    g.fillRect(0, 0, 64, 128);
  }
  return canvas;
}

// An index tab that stands out from the edge of a page.
export function drawTab(look, name, color, ratio) {
  const canvas = canvasOf(64, 64 * ratio);
  const g = canvas.getContext('2d');
  g.fillStyle = color;
  g.fillRect(0, 0, 64, canvas.height);
  g.translate(32, canvas.height / 2);
  g.rotate(Math.PI / 2);
  g.fillStyle = look.tabInk;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const font = (size) => {
    g.font = `700 ${size}px ${look.name === 'leather' ? '"EB Garamond"' : 'Kalam'}, "Noto Sans Telugu", sans-serif`;
  };
  font(35);
  const wide = g.measureText(name).width;
  font(clamp((35 * (canvas.height - 14)) / wide, 24, 35));
  g.fillText(shorten(g, name, canvas.height - 12), 0, 2);
  return canvas;
}

export const mixWithBlack = (hex, amount) => `rgb(${hexToRgb(hex).map((part) => Math.round(part * amount)).join()})`;
