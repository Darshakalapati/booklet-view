// The two kinds of book people can choose between, and the colours of their covers.
//
//   account  the shop's bahi khata: stitched cloth, thick soft paper that turns
//            slowly, entries that look written with a pen
//   leather  a bank ledger: leather with gold tooling, ruled paper that turns
//            in one long heavy curve
import '@fontsource/kalam/400.css';
import '@fontsource/kalam/700.css';
import '@fontsource/yatra-one/400.css';
import '@fontsource/eb-garamond/500.css';
import '@fontsource/eb-garamond/700.css';

export const STYLES = [
  ['account', 'Account book', 'Stitched cloth, thick paper, entries like handwriting', 'red'],
  ['leather', 'Leather ledger', 'Leather with gold lettering, heavy ruled paper', 'green'],
];

export const COLORS = [
  ['red', 'Red'],
  ['green', 'Green'],
  ['navy', 'Navy'],
  ['maroon', 'Maroon'],
  ['brown', 'Brown'],
  ['black', 'Black'],
];

const COVER = {
  account: { red: '#a81f28', green: '#1f6144', navy: '#23407a', maroon: '#74193a', brown: '#7b4a24', black: '#2b2b30' },
  leather: { red: '#7f1c22', green: '#12402f', navy: '#182c50', maroon: '#4d1520', brown: '#52311b', black: '#1c1c1f' },
};

const LOOKS = {
  account: {
    thickness: 0.085, // of the page block, where a page is 1 wide
    bend: 0.34, // how much a page curls while it turns: 0 is a board
    turnTime: 950,
    gloss: 4,
    shine: '#1a0505',
    desk: '#cbbfae',
    deskInk: '#321613',
    shadow: 0.34,
    edge: ['#e9dab9', '#cdb88f'],
    body: 'Kalam',
    bodyWeight: 400,
    title: '"Yatra One"',
    titleWeight: 400,
    size: 17,
    headSize: 15.5,
    tabs: ['#a81f28', '#c9862b', '#7a1a4b', '#2f6b4f', '#23407a', '#7b4a24'],
    tabInk: '#fff6e0',
    sound: [900, 0.34],
    day: { paper: '#f4ead3', ink: '#1d2c66', head: '#9d1c25', line: '#d9bd96', rule: '#b4343a' },
    night: { paper: '#2a241b', ink: '#e8dcc0', head: '#e79a86', line: '#51452f', rule: '#a5564f' },
  },
  leather: {
    thickness: 0.12,
    bend: 0.62,
    turnTime: 820,
    gloss: 46,
    shine: '#1c2a20',
    desk: '#3a2418',
    deskInk: '#f6ead6',
    shadow: 0.5,
    edge: ['#e6c46f', '#a97f2e'],
    body: '"EB Garamond"',
    bodyWeight: 500,
    title: '"EB Garamond"',
    titleWeight: 700,
    size: 18,
    headSize: 16.5,
    tabs: ['#12402f', '#7d2027', '#1f335c', '#6b4a1d', '#4d1520', '#33333a'],
    tabInk: '#f1d997',
    sound: [1500, 0.26],
    day: { paper: '#edf1e0', ink: '#1b2a49', head: '#173c2d', line: '#a9c4b6', rule: '#c4483e' },
    night: { paper: '#20261f', ink: '#e4dcc6', head: '#c9d8b8', line: '#3e4a3f', rule: '#a9564d' },
  },
};

export function lookOf(style, color, night = false) {
  const name = LOOKS[style] ? style : 'leather';
  const look = LOOKS[name];
  return {
    ...look,
    ...(night ? look.night : look.day),
    name,
    night,
    cover: COVER[name][color] ?? COVER[name][name === 'account' ? 'red' : 'green'],
    ...(night ? { desk: name === 'account' ? '#191512' : '#120c09', deskInk: '#e4dcc6', shadow: 0.6 } : {}),
  };
}

// Text on a canvas shows in a fallback font unless the real one is ready first.
// `text` matters: only the alphabets actually used are downloaded.
export function loadFonts(style, text = '') {
  const look = LOOKS[style] ?? LOOKS.leather;
  const sample = `Aa09${Array.from(new Set(text)).slice(0, 400).join('')}`;
  const wanted = [`400 20px ${look.body}`, `700 20px ${look.body}`, `500 20px ${look.body}`, `${look.titleWeight} 20px ${look.title}`];
  return Promise.all(wanted.map((font) => document.fonts.load(font, sample))).catch(() => {});
}
