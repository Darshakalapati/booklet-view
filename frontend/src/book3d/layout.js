// How big a page is on this screen, how much fits on it, and which sheet of
// paper each page is printed on.
import { clamp, linesThatFit } from './draw';

// All sizes in the 3D scene are measured in page widths: a page is 1 wide and
// `ratio` high. `width` and `height` are the size used for drawing a page.
export function measure(viewWidth, viewHeight) {
  const shape = viewWidth / viewHeight;
  const single = shape < 1.15; // one page upright, two side by side when wide
  const span = single ? 1.17 : 2.25; // page widths across the screen, with tabs and edges
  const spare = single ? 0.17 : 0.2;
  const ratio = clamp(span / shape - spare, 1.22, viewWidth < 600 ? 1.95 : 1.6);
  const pagePixels = Math.min(viewWidth / span, viewHeight / (ratio + 0.17));
  const compact = pagePixels < 430;
  const width = Math.round(compact ? clamp(pagePixels, 310, 430) : clamp(pagePixels * 0.86, 430, 660));
  const height = Math.round(width * ratio);
  const density = Math.min(window.devicePixelRatio || 1, 3);
  return {
    viewWidth,
    viewHeight,
    single,
    span,
    ratio,
    compact,
    width,
    height,
    scale: clamp((pagePixels * density * 1.15) / width, 1.4, 1400 / width),
    columns: clamp(Math.floor((width * (compact ? 0.9 : 0.86)) / (compact ? 74 : 94)), 2, 12),
    rows: clamp(linesThatFit(height) - 2, 3, 60),
  };
}

// The pages in the order they are bound. The cover is not one of them. With two
// pages showing, a table too wide for one page starts on the left, so its first
// two parts are seen together; a blank page is added when that needs one.
export function bind(serverPages, single) {
  const pages = [];
  for (const page of serverPages) {
    if (page.type === 'cover') continue;
    const wide = page.type === 'table' && page.starts_table && page.column_parts > 1;
    if (!single && wide && pages.length % 2 === 0) pages.push(null);
    pages.push(page);
  }
  return pages;
}

// Sheets of paper, and how many can be turned. Sheet 0 is the front cover.
export const sheetCount = (pages, single) => (single ? pages.length : Math.ceil(pages.length / 2));
export const lastTurn = (pages, single) => (single ? pages.length : Math.ceil(pages.length / 2) + (pages.length % 2 ? 0 : 1));

// How many sheets must be turned for a page to show.
export const turnsFor = (index, single) => (single ? index + 1 : index % 2 ? (index >> 1) + 2 : (index >> 1) + 1);

// Which pages show after `turned` sheets are turned.
export function showing(turned, pages, single) {
  if (turned < 1) return [];
  const indexes = single ? [turned - 1] : [2 * turned - 3, 2 * turned - 2];
  return indexes.filter((index) => pages[index]);
}
