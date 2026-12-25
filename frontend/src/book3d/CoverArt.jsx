import { useEffect, useRef } from 'react';
import { drawCover } from './draw';
import { loadFonts, lookOf } from './looks';

// The front cover of a book as a picture: on the shelf, on the sign-in page
// and as a live preview while a book is being named.
export function CoverArt({ style, color, title, subtitle, width = 480, className = '' }) {
  const canvas = useRef(null);

  useEffect(() => {
    let current = true;
    const paint = () => {
      if (!current || !canvas.current) return;
      const drawn = drawCover({ look: lookOf(style, color), title: title || 'Untitled', subtitle, width, height: Math.round(width * 1.36) });
      canvas.current.width = drawn.width;
      canvas.current.height = drawn.height;
      canvas.current.getContext('2d').drawImage(drawn, 0, 0);
    };
    loadFonts(style, `${title}${subtitle}`).then(paint);
    return () => {
      current = false;
    };
  }, [style, color, title, subtitle, width]);

  return <canvas ref={canvas} className={`cover-art ${className}`} width={width} height={Math.round(width * 1.36)} aria-hidden="true" />;
}
