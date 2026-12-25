// The same book without 3D, for the few computers whose browser cannot draw it.
// Pages are shown flat and change at once; everything on them still works.
import { clamp, drawCover } from './draw';
import { lastTurn, showing, turnsFor } from './layout';

export class FlatBook {
  constructor({ host, onTouch, onTurn }) {
    this.host = document.createElement('div');
    this.host.className = 'flat-book';
    host.appendChild(this.host);
    this.onTouch = onTouch;
    this.onTurn = onTurn;
    this.resting = true;
    this.host.addEventListener('click', (event) => this.tap(event));
  }

  destroy() {
    this.host.remove();
  }

  show({ turned = 0, ...shown }) {
    Object.assign(this, shown);
    this.last = lastTurn(this.pages, this.layout.single);
    this.turned = clamp(turned, 0, this.last);
    this.refresh();
  }

  refresh() {
    if (!this.pages) return;
    const { layout, look } = this;
    const size = (canvas) => {
      canvas.style.height = `${Math.min(layout.viewHeight * 0.94, (layout.viewWidth * 0.94 * layout.ratio) / (layout.single ? 1 : 2))}px`;
      return canvas;
    };
    if (this.turned === 0) {
      this.host.replaceChildren(size(drawCover({ look, title: this.title, subtitle: this.subtitle, width: 1020, height: Math.round(1020 * layout.ratio) })));
      return;
    }
    const indexes = layout.single ? [this.turned - 1] : [2 * this.turned - 3, 2 * this.turned - 2];
    this.host.replaceChildren(
      ...indexes.filter((index) => index >= 0 && index < this.pages.length).map((index) => {
        const { canvas, spots } = this.draw(this.pages[index], !layout.single && index % 2 === 1);
        canvas.spots = spots;
        return size(canvas);
      })
    );
  }

  turnTo(target) {
    this.turned = clamp(target, 0, this.last);
    this.refresh();
    this.onTurn();
  }

  by(sheets) {
    this.turnTo(this.turned + sheets);
  }

  toPage(index) {
    this.turnTo(turnsFor(index, this.layout.single));
  }

  toEnd() {
    this.turnTo(this.last);
  }

  showing() {
    return showing(this.turned, this.pages, this.layout.single);
  }

  tap(event) {
    const box = event.target.getBoundingClientRect();
    const x = ((event.clientX - box.left) / box.width) * this.layout.width;
    const y = ((event.clientY - box.top) / box.height) * this.layout.height;
    const found = event.target.spots?.find((spot) => y >= spot.top && y < spot.bottom && (spot.left === undefined || (x >= spot.left && x < spot.right)));
    if (found) return this.onTouch(found.does);
    const across = event.clientX / window.innerWidth;
    if (this.turned === 0 || across > 0.72) return this.by(1);
    if (across < 0.28) return this.by(-1);
    return this.onTouch({ type: 'menu' });
  }
}
