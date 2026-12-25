import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, confirmDelete } from '../api';
import { drawPage, formatCell } from '../book3d/draw';
import { Book3D } from '../book3d/engine';
import { FlatBook } from '../book3d/flat';
import { bind, measure, turnsFor } from '../book3d/layout';
import { loadFonts, lookOf } from '../book3d/looks';
import { allowSound } from '../book3d/sound';
import { Dialog, ErrorNote } from '../components/Dialog';
import { RowForm, todayISO } from '../components/RowForm';

const measureScreen = () => measure(window.innerWidth, window.innerHeight);

// Where the reader was in each book, kept on this device. `index` counts pages
// from the cover (0); `rowId` finds the same place on a screen of another size.
const remember = (key, value) => {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* private browsing: it is simply not remembered */
  }
};
const recall = (key) => {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
};
const placeKey = (bookId) => `booklet.place.${bookId}`;
const loadPlace = (bookId) => {
  try {
    return JSON.parse(recall(placeKey(bookId))) || { index: 0, rowId: null };
  } catch {
    return { index: 0, rowId: null };
  }
};

const prefersReducedMotion = () =>
  typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// What to call a row in a list: its first words, or else its first filled cell.
const rowLabel = (leaf, row) => {
  const textIndex = leaf.columns.findIndex((column, i) => column.data_type === 'text' && row.cells[i]);
  if (textIndex >= 0) return String(row.cells[textIndex]);
  const first = row.cells.find((cell) => cell !== null && cell !== undefined && cell !== '' && cell !== false);
  return first === true ? 'Yes' : first === undefined ? `Row ${row.number}` : String(first);
};

// The open pages again as plain text, for screen readers: the book itself is a picture.
function SpokenPage({ page, valueOf }) {
  if (page.type === 'contents') {
    return <p>{`Contents. ${page.entries.map((entry) => `${entry.table_name}, page ${entry.page_number}`).join('. ')}`}</p>;
  }
  return (
    <table>
      <caption>{`${page.table_name}, page ${page.page_number}`}</caption>
      <thead>
        <tr>
          {page.columns.map((column) => (
            <th key={column.id} scope="col">
              {column.name}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {page.rows.map((row) => (
          <tr key={row.id}>
            {page.columns.map((column, index) => {
              const value = valueOf(row, column, index);
              return <td key={column.id}>{column.data_type === 'checkbox' ? (value ? 'yes' : 'no') : formatCell(value, column.data_type)}</td>;
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// The reading screen. Nothing is shown except the book.
//
// The book is drawn in 3D by book3d/engine.js. This component fetches the
// pages, tells the engine what to show, and answers what is tapped on them.
export default function Reader() {
  const { bookId } = useParams();
  const [layout, setLayout] = useState(measureScreen);
  const [loaded, setLoaded] = useState(null); // { book, layout }: pages and the size they were made for
  const [ready, setReady] = useState(''); // the style whose fonts have loaded
  const [error, setError] = useState('');
  const [engine, setEngine] = useState(null);
  const [open, setOpen] = useState([]); // the pages that show now
  const [menu, setMenu] = useState(false);
  const [hint, setHint] = useState(true);
  const [night, setNight] = useState(() => recall('booklet.night') === '1');
  const [sound, setSound] = useState(false);
  const [query, setQuery] = useState('');
  const [note, setNote] = useState(null); // { text, undo }
  const [overrides, setOverrides] = useState({}); // ticks changed on the page: rowId -> {columnId: value}
  const [highlightRowId, setHighlightRowId] = useState(null);
  const [adding, setAdding] = useState(null); // table id when the "add a row" window is open
  const host = useRef(null);
  const place = useRef(loadPlace(bookId));
  const opened = useRef(false); // the cover has been opened once
  const noteTimer = useRef(0);
  const book = loaded?.book;

  const tell = useCallback((text, undo = null) => {
    window.clearTimeout(noteTimer.current);
    setNote({ text, undo });
    noteTimer.current = window.setTimeout(() => setNote(null), undo ? 6000 : 3500);
  }, []);
  useEffect(() => () => window.clearTimeout(noteTimer.current), []);

  // Follow the size of the screen, but not while a phone's keyboard covers half of it.
  useEffect(() => {
    let timer;
    const onResize = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (document.activeElement?.matches('input, select, textarea')) return;
        setLayout((current) =>
          current.viewWidth === window.innerWidth && current.viewHeight === window.innerHeight ? current : measureScreen()
        );
      }, 180);
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('focusout', onResize);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('focusout', onResize);
    };
  }, []);

  const load = useCallback(() => {
    let cancelled = false;
    api(`/books/${bookId}/booklet/?columns_per_page=${layout.columns}&rows_per_page=${layout.rows}`)
      .then((fetched) => {
        if (cancelled) return;
        setLoaded({ book: fetched, layout });
        setOverrides({});
        setError('');
        loadFonts(fetched.style, JSON.stringify([fetched.pages, fetched.subtitle])).then(() => !cancelled && setReady(fetched.style));
      })
      .catch((problem) => !cancelled && setError(problem.message));
    return () => {
      cancelled = true;
    };
  }, [bookId, layout]);
  useEffect(load, [load]);

  const pages = useMemo(() => (loaded ? bind(loaded.book.pages, loaded.layout.single) : []), [loaded]);
  const look = useMemo(() => (book ? lookOf(book.style, book.color, night) : null), [book, night]);
  const today = useMemo(todayISO, []);

  const valueOf = useCallback(
    (row, column, index) => {
      const changed = overrides[row.id];
      return changed && column.id in changed ? changed[column.id] : row.cells[index];
    },
    [overrides]
  );

  // The engine keeps one drawing function for its whole life; it reads the latest values here.
  const latest = useRef({});
  latest.current = { valueOf, foundRowId: highlightRowId, today, canEdit: book?.can_edit };
  const touched = useRef(null);
  const turned = useRef(null);

  // Make the book once.
  useEffect(() => {
    if (!host.current) return undefined;
    const options = {
      host: host.current,
      onTouch: (what) => touched.current(what),
      onTurn: () => turned.current(),
      calm: prefersReducedMotion(),
    };
    let made;
    try {
      made = new Book3D(options);
    } catch {
      made = new FlatBook(options); // this browser has no 3D graphics
    }
    setEngine(made);
    return () => {
      setEngine(null);
      made.destroy();
    };
  }, []);

  turned.current = () => {
    const indexes = engine.showing();
    const first = pages[indexes[0]];
    const rowPage = indexes.map((index) => pages[index]).find((page) => page.type === 'table' && page.rows.length);
    place.current = { index: first ? first.page_number - 1 : 0, rowId: rowPage?.rows[0].id ?? null };
    remember(placeKey(bookId), JSON.stringify(place.current));
    setOpen(indexes);
    setHint(false);
  };

  // Where the reader left off, in the pages as they are laid out now.
  const placeIndex = useCallback(() => {
    const { index, rowId } = place.current;
    if (index === 0 && !rowId) return -1;
    const same = rowId ? pages.findIndex((page) => page?.type === 'table' && page.column_part === 1 && page.rows.some((row) => row.id === rowId)) : -1;
    return same >= 0 ? same : pages.findIndex((page) => page && page.page_number - 1 === Math.min(index, book.page_count - 1));
  }, [pages, book]);

  // Put the pages in the book: at the start, and when they or the screen change.
  useEffect(() => {
    if (!engine || !book || !look || ready !== book.style) return undefined;
    const index = placeIndex();
    const { single } = loaded.layout;
    const starts = book.tables.map((table) => ({
      name: table.name,
      index: pages.findIndex((page) => page?.type === 'table' && page.table_id === table.id),
    }));
    engine.show({
      look,
      layout: loaded.layout,
      pages,
      tabs: starts.filter((tab) => tab.index >= 0),
      title: book.title,
      subtitle: book.subtitle || book.pages[0].owner,
      draw: (page, back) => drawPage(page, { look, layout: loaded.layout, back, ...latest.current }),
      // The first time, the closed book is seen for a moment and then opens itself.
      turned: opened.current && index >= 0 ? turnsFor(index, single) : 0,
    });
    setOpen(engine.showing());
    if (opened.current || index < 0) {
      opened.current = true;
      return undefined;
    }
    const timer = window.setTimeout(() => {
      opened.current = true;
      engine.toPage(index);
    }, 550);
    return () => window.clearTimeout(timer);
  }, [engine, loaded, pages, look, ready, book, placeIndex]);

  // Ticks and found rows change what is written on a page.
  const written = useRef({ overrides, highlightRowId });
  useEffect(() => {
    if (written.current.overrides === overrides && written.current.highlightRowId === highlightRowId) return;
    written.current = { overrides, highlightRowId };
    engine?.refresh?.();
  }, [engine, overrides, highlightRowId]);

  useEffect(() => remember('booklet.night', night ? '1' : '0'), [night]);
  useEffect(() => {
    if (engine) engine.sound = sound;
  }, [engine, sound]);

  touched.current = (what) => {
    if (what.type === 'page') engine.toPage(pages.findIndex((page) => page?.page_number === what.number));
    else if (what.type === 'tick') tick(what.row, what.column, what.value);
    else if (what.type === 'write') {
      setMenu(false);
      setAdding(what.tableId);
    } else setMenu((shown) => !shown);
  };

  useEffect(() => {
    const onKey = (event) => {
      if (!engine || event.target.closest('input, textarea, select, dialog, button, a')) return;
      if (['ArrowRight', 'PageDown', ' '].includes(event.key)) {
        event.preventDefault();
        engine.by(1);
      } else if (['ArrowLeft', 'PageUp'].includes(event.key)) {
        event.preventDefault();
        engine.by(-1);
      } else if (event.key === 'Home') engine.turnTo(0);
      else if (event.key === 'End') engine.toEnd();
      else if (event.key === 'Escape') setMenu((shown) => !shown);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [engine]);

  // Jump to a page and show which row was meant.
  const showRow = (index, rowId) => {
    setMenu(false);
    setQuery('');
    engine.toPage(index);
    setHighlightRowId(rowId);
    window.setTimeout(() => setHighlightRowId((current) => (current === rowId ? null : current)), 4000);
  };

  // Today: the first row dated today, or else the first thing left unticked.
  const goToToday = () => {
    const tablePages = pages.map((leaf, index) => [leaf, index]).filter(([leaf]) => leaf?.type === 'table' && leaf.column_part === 1);
    for (const [leaf, index] of tablePages) {
      const dateIndexes = leaf.columns.map((c, i) => (c.data_type === 'date' ? i : -1)).filter((i) => i >= 0);
      const row = leaf.rows.find((r) => dateIndexes.some((i) => r.cells[i] === today));
      if (row) return showRow(index, row.id);
    }
    for (const [leaf, index] of pages.map((l, i) => [l, i]).filter(([l]) => l?.type === 'table')) {
      const boxIndexes = leaf.columns.map((c, i) => (c.data_type === 'checkbox' ? i : -1)).filter((i) => i >= 0);
      const row = leaf.rows.find((r) => boxIndexes.some((i) => !valueOf(r, leaf.columns[i], i)));
      if (row) return showRow(index, row.id);
    }
    return tell('Nothing is dated today, and nothing is left unticked.');
  };

  const results = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (needle.length < 1) return [];
    const found = [];
    pages.forEach((leaf, index) => {
      if (leaf?.type !== 'table') return;
      leaf.rows.forEach((row) => {
        const hitIndex = row.cells.findIndex((_, i) => {
          const column = leaf.columns[i];
          const value = valueOf(row, column, i);
          return value !== null && value !== undefined && typeof value !== 'boolean' &&
            (String(value).toLowerCase().includes(needle) || formatCell(value, column.data_type, false).toLowerCase().includes(needle));
        });
        if (hitIndex >= 0 && !found.some((f) => f.rowId === row.id)) {
          const matched = formatCell(row.cells[hitIndex], leaf.columns[hitIndex].data_type, false);
          const label = rowLabel(leaf, row);
          found.push({
            rowId: row.id,
            index,
            table: leaf.table_name,
            label: matched === label ? label : `${matched} · ${label}`,
            page: leaf.page_number,
          });
        }
      });
    });
    return found.slice(0, 20);
  }, [query, pages, valueOf]);

  const tick = async (row, column, value) => {
    const before = overrides;
    setOverrides((current) => ({ ...current, [row.id]: { ...(current[row.id] || {}), [column.id]: value } }));
    try {
      await api(`/rows/${row.id}/`, { method: 'PATCH', body: { data: { [column.id]: value } } });
    } catch (problem) {
      setOverrides(before);
      tell(problem.message);
    }
  };

  const addedRow = (row) => {
    setAdding(null);
    place.current = { index: 0, rowId: row.id };
    opened.current = true;
    load();
    setHighlightRowId(row.id);
    window.setTimeout(() => setHighlightRowId((current) => (current === row.id ? null : current)), 2500);
    tell('Written in the book.', async () => {
      setNote(null);
      try {
        await confirmDelete(`/rows/${row.id}/`);
        load();
      } catch (problem) {
        tell(problem.message);
      }
    });
  };

  if (error) {
    return (
      <div className="reader">
        <div className="reader-message">
          <p>{error}</p>
          <Link to={`/books/${bookId}`} className="button">
            Back to the book
          </Link>
        </div>
      </div>
    );
  }

  const openPages = open.map((index) => pages[index]).filter(Boolean);
  const numbered = openPages[0]?.page_number;
  const currentTableId = openPages.find((page) => page.table_id)?.table_id ?? book?.tables[0]?.id;
  const addingTable = adding ? book.tables.find((table) => table.id === adding) : null;

  return (
    <div className={`reader is-${look?.name ?? 'leather'}${night ? ' is-night' : ''}`} style={look ? { '--desk-top': look.desk, '--desk-ink': look.deskInk } : undefined}>
      <div ref={host} className="book-host" />
      {!book && <p className="reader-message">Opening the book…</p>}
      <div className="visually-hidden" aria-live="polite">
        {openPages.length === 0 && book && <p>{book.title}, closed. Press the right arrow key to open it.</p>}
        {openPages.map((page) => (
          <SpokenPage key={page.page_number} page={page} valueOf={valueOf} />
        ))}
      </div>

      {menu && book && (
        <div className="reader-menu" role="dialog" aria-label="Book menu">
          <div className="menu-row">
            <Link to={`/books/${bookId}`} className="button">
              Close book
            </Link>
            <span className="menu-title">
              {book.title}
              {numbered ? `, page ${numbered} of ${book.page_count}` : ''}
            </span>
          </div>
          <div className="menu-row">
            <button type="button" className="button" onClick={goToToday}>
              Today
            </button>
            {book.can_edit && (
              <button type="button" className="button" onClick={() => setAdding(currentTableId)} disabled={!book.tables.length}>
                Add a row
              </button>
            )}
            <button type="button" className="button" onClick={() => setNight((on) => !on)} aria-pressed={night}>
              {night ? 'Day' : 'Night'}
            </button>
            <button
              type="button"
              className="button"
              aria-pressed={sound}
              onClick={() => {
                allowSound();
                setSound((on) => !on);
              }}
            >
              Page sound
            </button>
            <Link to={`/books/${bookId}/print`} className="button">
              Print
            </Link>
          </div>
          <div className="menu-row">
            <input
              type="search"
              className="menu-search"
              placeholder="Search this book"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              aria-label="Search this book"
            />
          </div>
          {query.trim() && (
            <ul className="menu-results">
              {results.length === 0 && <li className="menu-none">Nothing found.</li>}
              {results.map((hit) => (
                <li key={hit.rowId}>
                  <button type="button" onClick={() => showRow(hit.index, hit.rowId)}>
                    <span className="hit-label">{hit.label}</span>
                    <span className="hit-where">
                      {hit.table}, page {hit.page}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {note && (
        <p className="reader-hint" role="status">
          {note.text}
          {note.undo && (
            <button type="button" onClick={note.undo}>
              Undo
            </button>
          )}
        </p>
      )}
      {hint && book && !menu && !note && (
        <p className="reader-hint">
          {layout.compact
            ? 'Drag a page to turn it. Tap the middle for the menu.'
            : 'Drag a page to turn it, or use the arrow keys. Click the middle for the menu.'}
        </p>
      )}

      {addingTable && (
        <Dialog title={`Add a row to ${addingTable.name}`} onClose={() => setAdding(null)}>
          {book.tables.length > 1 && (
            <label className="field">
              <span>Table</span>
              <select value={addingTable.id} onChange={(event) => setAdding(Number(event.target.value))}>
                {book.tables.map((table) => (
                  <option key={table.id} value={table.id}>
                    {table.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {addingTable.columns.length === 0 ? (
            <ErrorNote>This table has no columns yet. Add columns in the editor first.</ErrorNote>
          ) : (
            <RowForm key={addingTable.id} table={addingTable} onSaved={addedRow} />
          )}
        </Dialog>
      )}
    </div>
  );
}
