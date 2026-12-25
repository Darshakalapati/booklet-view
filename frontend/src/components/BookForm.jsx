import { useState } from 'react';
import { CoverArt } from '../book3d/CoverArt';
import { COLORS, STYLES } from '../book3d/looks';
import { ErrorNote } from './Dialog';

// Title, short label, kind of book and cover colour. The two books are shown
// as they will look, with the title already on them.
export function BookForm({ initial = {}, submitLabel, onSubmit }) {
  const [title, setTitle] = useState(initial.title ?? '');
  const [subtitle, setSubtitle] = useState(initial.subtitle ?? '');
  const [style, setStyle] = useState(initial.style ?? STYLES[0][0]);
  const [color, setColor] = useState(initial.color ?? STYLES[0][3]);
  const [colorChosen, setColorChosen] = useState(Boolean(initial.id));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // Each kind of book has its own usual colour, until a colour is picked.
  const colorFor = (value, usual) => (value === style || colorChosen ? color : usual);

  const submit = async (event) => {
    event.preventDefault();
    if (!title.trim()) {
      setError('Enter a title.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await onSubmit({ title: title.trim(), subtitle: subtitle.trim(), style, color });
    } catch (problem) {
      setError(problem.message);
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="stack">
      <label className="field">
        <span>Title</span>
        <input value={title} onChange={(event) => setTitle(event.target.value)} autoFocus maxLength={200} />
      </label>
      <label className="field">
        <span>Short label on the cover</span>
        <input value={subtitle} onChange={(event) => setSubtitle(event.target.value)} maxLength={60} placeholder="Home accounts, Shop stock…" />
      </label>
      <fieldset className="book-styles">
        <legend>Book</legend>
        {STYLES.map(([value, label, about, usual]) => (
          <label key={value} className={`style-choice${style === value ? ' is-chosen' : ''}`}>
            <input
              type="radio"
              name="style"
              value={value}
              checked={style === value}
              onChange={() => {
                setColor(colorFor(value, usual));
                setStyle(value);
              }}
            />
            <CoverArt style={value} color={colorFor(value, usual)} title={title.trim() || 'Your title'} subtitle={subtitle.trim()} width={320} />
            <span className="style-name">{label}</span>
            <span className="style-about">{about}</span>
          </label>
        ))}
      </fieldset>
      <fieldset className="cloths">
        <legend>Colour</legend>
        {COLORS.map(([value, label]) => (
          <label key={value} className={`cloth-choice${color === value ? ' is-chosen' : ''}`} data-cloth={value} data-style={style} title={label}>
            <input
              type="radio"
              name="cloth"
              value={value}
              checked={color === value}
              onChange={() => {
                setColor(value);
                setColorChosen(true);
              }}
            />
            <span className="visually-hidden">{label}</span>
          </label>
        ))}
      </fieldset>
      <ErrorNote>{error}</ErrorNote>
      <div className="row-actions">
        <button type="submit" className="button primary" disabled={busy}>
          {submitLabel}
        </button>
      </div>
    </form>
  );
}
