// The book as an object: a cover, a block of pages and sheets of paper that
// bend as they turn and follow the finger that holds them.
//
// A turning sheet is a curve that starts at the spine. The free edge runs ahead
// and the part at the spine follows, by an amount called `bend`; the paper keeps
// its length all the way, which is what makes it look like paper.
import {
  BackSide, BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, Color, DirectionalLight, DoubleSide,
  FrontSide, Group, HemisphereLight, Mesh, MeshPhongMaterial, PCFSoftShadowMap, PerspectiveCamera, Plane,
  PlaneGeometry, Raycaster, RepeatWrapping, Scene, ShadowMaterial, Shape, ShapeGeometry, Sphere, SRGBColorSpace,
  Vector2, Vector3, WebGLRenderer,
} from 'three';
import { clamp, drawCover, drawEdges, drawLining, drawTab, forgetPaper, mixWithBlack } from './draw';
import { lastTurn, sheetCount, showing, turnsFor } from './layout';
import { rustle } from './sound';

const { PI } = Math;
const ACROSS = 44; // how finely a sheet is divided, to bend smoothly
const DOWN = 8;
const VIEW = (28 * PI) / 180;
const TILT = 0.15; // the book is seen a little from below its foot
const KEPT_PAGES = 8; // drawn pages kept ready
const mix = (a, b, t) => a + (b - a) * t;
const easeInOut = (x) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2);
const easeOut = (x) => 1 - (1 - x) ** 3;
const rise = (s) => 1 - Math.exp(-s * 11); // pages dip into the spine

const picture = (canvas) => {
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
};

// Fills `out` with x, z pairs along a sheet turned by `t` (0 right, 1 left).
function curve(t, bend, out) {
  const push = t * (1 + bend);
  const tip = PI * clamp(push);
  const root = PI * clamp(push - bend);
  let x = 0;
  let z = 0;
  out[0] = 0;
  out[1] = 0;
  for (let i = 1; i <= ACROSS; i += 1) {
    const angle = root + (tip - root) * ((i - 0.5) / ACROSS) ** 0.85;
    x += Math.cos(angle) / ACROSS;
    z += Math.sin(angle) / ACROSS;
    out[i * 2] = x;
    out[i * 2 + 1] = z;
  }
  return tip;
}

export class Book3D {
  // onTouch({type, ...}) is told what was tapped; onTurn() that another page shows.
  constructor({ host, onTouch, onTurn, calm = false }) {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'book-canvas';
    this.renderer = new WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: true }); // throws without 3D graphics
    host.appendChild(this.canvas);
    this.onTouch = onTouch;
    this.onTurn = onTurn;
    this.calm = calm;
    this.sound = false;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFSoftShadowMap;
    this.renderer.setClearColor(0, 0);

    this.scene = new Scene();
    this.camera = new PerspectiveCamera(28, 1, 0.1, 40);
    this.sky = new HemisphereLight(0xffffff, 0xf1e8dc, 0.66 * PI);
    this.lamp = new DirectionalLight(0xfff6e8, 0.42 * PI);
    this.lamp.position.set(-1.7, 2.1, 4.2);
    this.lamp.castShadow = true;
    this.lamp.shadow.mapSize.set(1024, 1024);
    this.lamp.shadow.bias = -0.0012;
    this.lamp.shadow.normalBias = 0.012;
    this.lamp.shadow.radius = 5;
    Object.assign(this.lamp.shadow.camera, { left: -1.8, right: 1.8, top: 1.8, bottom: -1.8, near: 1, far: 9 });
    this.desk = new Mesh(new PlaneGeometry(14, 14), new ShadowMaterial({ opacity: 0.34 }));
    this.desk.position.z = -0.035;
    this.desk.receiveShadow = true;
    this.scene.add(this.sky, this.lamp, this.desk);

    this.ray = new Raycaster();
    this.pointer = new Vector2();
    this.hand = new Plane(new Vector3(0, 0, 1), -0.05);
    this.spot = new Vector3();
    this.strip = new Float32Array((ACROSS + 1) * 2);
    this.pictures = new Map(); // drawn pages
    this.moves = new Map(); // sheets that are turning by themselves
    this.t = [0]; // how far each sheet is turned
    this.lean = [0]; // which corner leads
    this.turned = 0;
    this.last = 0;
    this.drag = null;
    this.frame = 0;

    this.listeners = {
      pointerdown: (event) => this.press(event),
      pointermove: (event) => this.pull(event),
      pointerup: (event) => this.release(event),
      pointercancel: (event) => this.release(event),
      webglcontextlost: (event) => event.preventDefault(),
      webglcontextrestored: () => this.shown && this.show({ ...this.shown, turned: this.turned }),
    };
    Object.entries(this.listeners).forEach(([name, listener]) => this.canvas.addEventListener(name, listener));
  }

  destroy() {
    cancelAnimationFrame(this.frame);
    window.clearTimeout(this.idle);
    Object.entries(this.listeners).forEach(([name, listener]) => this.canvas.removeEventListener(name, listener));
    this.clear();
    this.desk.geometry.dispose();
    this.desk.material.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.canvas.remove();
  }

  // ---------- Building the book ----------

  // `draw(page, back)` returns { canvas, spots } for one page.
  show({ look, layout, pages, tabs, title, subtitle, draw, turned = 0 }) {
    this.clear();
    this.shown = { look, layout, pages, tabs, title, subtitle, draw };
    this.look = look;
    this.layout = layout;
    this.pages = pages;
    this.draw = draw;
    this.sheets = sheetCount(pages, layout.single);
    this.last = lastTurn(pages, layout.single);
    this.turned = clamp(turned, 0, this.last);
    this.t = Array.from({ length: this.sheets + 1 }, (_, i) => (i < this.turned ? 1 : 0));
    this.lean = this.t.map(() => 0);
    this.moves.clear();
    this.drag = null;

    const { viewWidth, viewHeight, span, ratio } = layout;
    const half = Math.tan(VIEW / 2);
    this.camera.aspect = viewWidth / viewHeight;
    this.camera.updateProjectionMatrix();
    this.distance = Math.max((ratio + 0.17) / 2 / half, span / 2 / half / this.camera.aspect) + look.thickness;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2.5));
    this.renderer.setSize(viewWidth, viewHeight, false);
    this.desk.material.opacity = look.shadow;
    this.sky.intensity = (look.night ? 0.62 : 0.66) * PI;
    this.lamp.intensity = (look.night ? 0.32 : 0.42) * PI;

    this.book = new Group();
    this.scene.add(this.book);
    this.makeCovers(title, subtitle);
    this.leftBlock = this.makeBlock(-1);
    this.rightBlock = this.makeBlock(1);
    this.pool = [];
    this.makeTabs(tabs);
    this.wake();
    this.prepare();
  }

  clear() {
    if (this.book) {
      this.scene.remove(this.book);
      const drawn = new Set(Array.from(this.pictures.values(), (made) => made.texture));
      this.book.traverse((object) => {
        object.geometry?.dispose();
        [object.material].flat().forEach((material) => {
          if (!material) return;
          if (material.map && !drawn.has(material.map)) material.map.dispose();
          material.dispose();
        });
      });
      this.book = null;
    }
    this.forgetPages();
    forgetPaper();
  }

  forgetPages() {
    this.pictures.forEach(({ texture }) => texture.dispose());
    this.pictures.clear();
  }

  // Something written in the book changed: draw the pages again.
  refresh() {
    if (!this.book) return;
    this.forgetPages();
    this.wake();
    this.prepare();
  }

  makeCovers(title, subtitle) {
    const { look } = this;
    const { ratio } = this.layout;
    const wide = 1.035;
    const high = ratio + 0.05;
    const deep = 0.024;
    const cover = picture(drawCover({ look, title, subtitle, width: 1020, height: Math.round((1020 * high) / wide) }));
    cover.anisotropy = this.sharpness();
    const lining = new MeshPhongMaterial({ map: picture(drawLining(look, ratio)), specular: 0 });
    const side = new MeshPhongMaterial({ color: new Color(mixWithBlack(look.cover, 0.88)), specular: 0 });
    const front = new MeshPhongMaterial({ map: cover, bumpMap: cover, bumpScale: 0.6, specular: new Color(look.shine), shininess: look.gloss });
    if (look.night) front.color.set('#9a9a9a');
    const board = new BoxGeometry(wide, high, deep);
    board.translate(wide / 2, 0, deep / 2);

    this.cover = new Mesh(board, [side, side, side, side, front, lining]);
    this.cover.userData = { sheet: 0 };
    const backCover = new Mesh(board, [side, side, side, side, lining, side]);
    backCover.position.z = -deep;
    const spine = new Mesh(new BoxGeometry(0.05, high, deep), side);
    spine.position.z = -deep / 2;
    [this.cover, backCover].forEach((mesh) => {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
    });
    this.book.add(this.cover, backCover, spine);

    // the ribbon that hangs out at the foot
    const ribbon = new Shape();
    ribbon.moveTo(-0.021, 0);
    ribbon.lineTo(0.021, 0);
    ribbon.lineTo(0.025, -0.115);
    ribbon.lineTo(0.002, -0.09);
    ribbon.lineTo(-0.019, -0.117);
    const cloth = new MeshPhongMaterial({ color: new Color(look.name === 'leather' ? '#b3202a' : '#d79a2b'), side: DoubleSide, specular: 0 });
    const mark = new Mesh(new ShapeGeometry(ribbon), cloth);
    mark.position.set(0.16, -ratio / 2 - 0.01, 0.02);
    mark.castShadow = true;
    this.book.add(mark);
  }

  // The pages lying on one side, seen from their cut edges.
  makeBlock(side) {
    const steps = 24;
    const corners = (steps * 2 + 1) * 6;
    const positions = new Float32Array(corners * 3);
    const uvs = new Float32Array(corners * 2);
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(positions, 3));
    geometry.setAttribute('uv', new BufferAttribute(uvs, 2));
    const edges = picture(drawEdges(this.look));
    edges.wrapS = RepeatWrapping;
    edges.wrapT = RepeatWrapping;
    const mesh = new Mesh(geometry, new MeshPhongMaterial({ map: edges, side: DoubleSide, specular: this.look.name === 'leather' ? new Color('#6a4f1c') : 0, shininess: 20 }));
    if (this.look.night) mesh.material.color.set('#7d7d7d');
    mesh.frustumCulled = false;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.book.add(mesh);
    const half = this.layout.ratio / 2;

    return (height) => {
      mesh.visible = height > 0.004;
      if (!mesh.visible) return;
      let p = 0;
      let q = 0;
      const point = (x, y, z, u, v) => {
        positions[p++] = x * side;
        positions[p++] = y;
        positions[p++] = z;
        uvs[q++] = u;
        uvs[q++] = v;
      };
      const wall = (a, b, u1, u2) => {
        const v1 = a[2] * 9;
        const v2 = b[2] * 9;
        point(a[0], a[1], 0, u1, 0);
        point(b[0], b[1], 0, u2, 0);
        point(b[0], b[1], b[2], u2, v2);
        point(a[0], a[1], 0, u1, 0);
        point(b[0], b[1], b[2], u2, v2);
        point(a[0], a[1], a[2], u1, v1);
      };
      for (const y of [-half, half]) {
        for (let i = 0; i < steps; i += 1) {
          const a = i / steps;
          const b = (i + 1) / steps;
          wall([a, y, height * rise(a)], [b, y, height * rise(b)], a * 4, b * 4);
        }
      }
      wall([1, -half, height], [1, half, height], 0, 6);
      geometry.attributes.position.needsUpdate = true;
      geometry.attributes.uv.needsUpdate = true;
      geometry.computeVertexNormals();
    };
  }

  makeTabs(tabs) {
    const { ratio, single } = this.layout;
    const shown = tabs.slice(0, 12);
    const wide = 0.056;
    const gap = 0.03;
    const high = Math.min(0.27, (ratio - 0.24) / Math.max(shown.length, 1) - gap);
    this.tabs = shown.map(({ name, index }, n) => {
      const texture = picture(drawTab(this.look, name, this.look.tabs[n % this.look.tabs.length], high / wide));
      texture.wrapS = RepeatWrapping;
      const mesh = new Mesh(new PlaneGeometry(wide, high), new MeshPhongMaterial({ map: texture, side: DoubleSide, specular: 0 }));
      if (this.look.night) mesh.material.color.set('#8c8c8c');
      mesh.userData = { page: index };
      mesh.castShadow = true;
      this.book.add(mesh);
      return { mesh, sheet: single ? index + 1 : (index >> 1) + 1, y: ratio / 2 - 0.12 - high / 2 - n * (high + gap) };
    });
  }

  sharpness() {
    return Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
  }

  // ---------- Sheets of paper ----------

  makeSheet() {
    const front = new PlaneGeometry(1, this.layout.ratio, ACROSS, DOWN);
    const back = new BufferGeometry();
    back.setIndex(front.index);
    back.setAttribute('position', front.attributes.position);
    back.setAttribute('normal', front.attributes.normal);
    const uv = front.attributes.uv.clone();
    for (let i = 0; i < uv.count; i += 1) uv.setX(i, 1 - uv.getX(i));
    back.setAttribute('uv', uv);
    const reach = new Sphere(new Vector3(), 3);
    front.boundingSphere = reach;
    back.boundingSphere = reach;
    const face = (geometry, side) => {
      const mesh = new Mesh(geometry, new MeshPhongMaterial({ side, specular: 0, shininess: 1 }));
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.userData = { back: side === BackSide };
      this.book.add(mesh);
      return mesh;
    };
    const sheet = { front: face(front, FrontSide), back: face(back, BackSide), number: -1 };
    sheet.front.castShadow = true;
    sheet.front.material.shadowSide = DoubleSide;
    return sheet;
  }

  // How far a sheet is turned at one height, from 1 (head) to -1 (foot): the corner
  // that is held runs ahead of the other.
  turnAt(number, v) {
    const t = this.t[number];
    return clamp(t + this.lean[number] * v * 0.44 * t * (1 - t));
  }

  // `right` and `left` are the heights of the pages lying on each side: the part of
  // the sheet still above one side rests on that side's pages.
  bendSheet(sheet, number, right, left) {
    const { bend } = this.look;
    const { ratio } = this.layout;
    const t = this.t[number];
    const above = t > 0 && t < 1 ? 0.007 : 0.002;
    const position = sheet.front.geometry.attributes.position;
    for (let y = 0; y <= DOWN; y += 1) {
      const v = 1 - (2 * y) / DOWN;
      curve(this.turnAt(number, v), bend, this.strip);
      for (let x = 0; x <= ACROSS; x += 1) {
        const at = this.strip[x * 2];
        const under = (at > 0 ? right : left) * rise(Math.abs(at));
        position.setXYZ(y * (ACROSS + 1) + x, at, (v * ratio) / 2, this.strip[x * 2 + 1] + under + above);
      }
    }
    position.needsUpdate = true;
    sheet.front.geometry.computeVertexNormals();
  }

  // The picture of a page. `index` -1 is a blank ruled page.
  pageOf(index, back) {
    const key = `${index}${back ? 'b' : 'f'}`;
    let made = this.pictures.get(key);
    if (made) {
      this.pictures.delete(key); // move to the end: most recently used
    } else {
      const { canvas, spots } = this.draw(index < 0 ? null : this.pages[index], back);
      const texture = picture(canvas);
      texture.anisotropy = this.sharpness();
      // Once the graphics chip has its copy, give the memory back: phones have little.
      texture.onUpdate = () => {
        canvas.width = 0;
        canvas.height = 0;
        texture.onUpdate = null;
      };
      made = { texture, spots };
    }
    this.pictures.set(key, made);
    if (this.pictures.size > KEPT_PAGES) {
      for (const [other, { texture }] of this.pictures) {
        if (this.pictures.size <= KEPT_PAGES) break;
        if (this.inUse?.has(other)) continue;
        texture.dispose();
        this.pictures.delete(other);
      }
    }
    return made;
  }

  facesOf(number) {
    if (this.layout.single) return [[number - 1, false], [-1, true]];
    const index = 2 * number - 2;
    return [[index < this.pages.length ? index : -1, false], [index + 1 < this.pages.length ? index + 1 : -1, true]];
  }

  // Draw the neighbouring pages while nothing moves, so that a turn starts at once.
  prepare() {
    window.clearTimeout(this.idle);
    const waiting = [this.turned + 1, this.turned, this.turned - 1].filter((n) => n >= 1 && n <= this.sheets).flatMap((n) => this.facesOf(n));
    const next = () => {
      if (this.moves.size || this.drag?.moved) return;
      const face = waiting.shift();
      if (!face || !this.book) return;
      this.renderer.initTexture(this.pageOf(...face).texture);
      this.idle = window.setTimeout(next, 30);
    };
    this.idle = window.setTimeout(next, 80);
  }

  // Puts everything where it belongs for how far each sheet is turned.
  pose() {
    const { sheets, t } = this;
    const { thickness, bend } = this.look;
    const opened = t[0];
    let over = 0;
    for (let i = 1; i <= sheets; i += 1) over += t[i];
    const left = sheets ? (thickness * over) / sheets : 0;
    const right = thickness - left;
    this.leftBlock(left - 0.003);
    this.rightBlock(right - 0.003);
    this.cover.rotation.y = -PI * opened;
    this.cover.position.z = (thickness + 0.004) * (1 - opened);

    // Only sheets that can be seen: the top one on each side and those in the air.
    const seen = [];
    let topRight = 0;
    let topLeft = 0;
    if (opened > 0) {
      for (let i = 1; i <= sheets; i += 1) {
        if (t[i] === 0 && !topRight) topRight = i;
        else if (t[i] === 1) topLeft = i;
        else if (t[i] > 0) seen.push(i);
      }
      if (topRight) seen.push(topRight);
      if (topLeft) seen.push(topLeft);
    }
    this.inUse = new Set(seen.flatMap((n) => this.facesOf(n).map(([index, back]) => `${index}${back ? 'b' : 'f'}`)));
    const free = this.pool.filter((sheet) => !seen.includes(sheet.number));
    free.forEach((sheet) => {
      sheet.front.visible = false;
      sheet.back.visible = false;
    });
    for (const number of seen) {
      let sheet = this.pool.find((each) => each.number === number);
      if (!sheet) {
        sheet = free.pop();
        if (!sheet) {
          sheet = this.makeSheet();
          this.pool.push(sheet);
        }
        sheet.number = number;
      }
      this.bendSheet(sheet, number, right, left);
      this.facesOf(number).forEach(([index, back]) => {
        const mesh = back ? sheet.back : sheet.front;
        const { texture, spots } = this.pageOf(index, back);
        mesh.visible = true;
        mesh.userData.spots = spots;
        if (mesh.material.map !== texture) {
          const first = !mesh.material.map;
          mesh.material.map = texture;
          if (first) mesh.material.needsUpdate = true;
        }
      });
    }

    for (const { mesh, sheet, y } of this.tabs) {
      const tip = curve(this.turnAt(sheet, y / (this.layout.ratio / 2)), bend, this.strip);
      const depth = sheets ? sheet / sheets : 0;
      const height = mix(right * (1 - depth * 0.8), left * depth, t[sheet]) - 0.003;
      mesh.position.set(this.strip[ACROSS * 2] + Math.cos(tip) * 0.026, y, this.strip[ACROSS * 2 + 1] + Math.max(0.004, height));
      mesh.rotation.y = -tip;
      mesh.material.map.repeat.x = t[sheet] > 0.5 ? -1 : 1; // readable from both sides
    }

    const x = this.layout.single ? mix(0.5, 0.507, opened) : mix(0.5, 0, opened);
    this.camera.position.set(x, -Math.sin(TILT) * this.distance, Math.cos(TILT) * this.distance);
    this.camera.lookAt(x, 0, 0);
  }

  // ---------- Turning ----------

  // Draws only while something moves, to spare the battery.
  wake() {
    if (this.frame || !this.book) return;
    this.frame = requestAnimationFrame((now) => this.step(now));
  }

  step(now) {
    this.frame = 0;
    if (!this.book) return;
    for (const [number, move] of this.moves) {
      const x = (now - move.start) / move.time;
      if (x < 0) continue;
      if (!move.heard) {
        move.heard = true;
        if (this.sound) rustle(this.look.sound, move.time);
      }
      this.t[number] = x >= 1 ? move.to : mix(move.from, move.to, move.ease(x));
      if (x >= 1) this.moves.delete(number);
    }
    this.pose();
    this.renderer.render(this.scene, this.camera);
    if (this.moves.size) this.wake();
    else if (!this.drag?.moved && this.settling) {
      this.settling = false;
      this.prepare();
    }
  }

  send(number, to, { delay = 0, ease = easeInOut, time = this.look.turnTime } = {}) {
    this.moves.set(number, { from: this.t[number], to, start: performance.now() + delay, time: this.calm ? 1 : time, ease, heard: false });
    this.settling = true;
    this.wake();
  }

  turnTo(target) {
    const goal = clamp(target, 0, this.last);
    if (goal === this.turned || this.drag?.moved) return;
    const forward = goal > this.turned;
    const list = [];
    if (forward) for (let i = this.turned; i < goal; i += 1) list.push(i);
    else for (let i = this.turned - 1; i >= goal; i -= 1) list.push(i);
    // A long way: a few sheets are seen to turn and the rest go with them.
    const seen = list.length > 7 ? [...list.slice(0, 4), ...list.slice(-3)] : list;
    list.filter((i) => !seen.includes(i)).forEach((i) => {
      this.moves.delete(i);
      this.t[i] = forward ? 1 : 0;
    });
    const gap = seen.length > 1 ? Math.min(120, 620 / seen.length) : 0;
    seen.forEach((i, n) => {
      this.lean[i] = forward ? -0.5 : 0.4;
      this.send(i, forward ? 1 : 0, { delay: n * gap });
    });
    this.turned = goal;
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

  get resting() {
    return this.moves.size === 0 && !this.drag?.moved;
  }

  // ---------- The hand ----------

  aim(event) {
    const box = this.canvas.getBoundingClientRect();
    this.pointer.set(((event.clientX - box.left) / box.width) * 2 - 1, 1 - ((event.clientY - box.top) / box.height) * 2);
    this.ray.setFromCamera(this.pointer, this.camera);
    this.ray.ray.intersectPlane(this.hand, this.spot);
    return this.spot;
  }

  press(event) {
    if (this.drag || (event.pointerType === 'mouse' && event.button !== 0)) return;
    const { x, y } = this.aim(event);
    this.drag = { id: event.pointerId, x, y, startX: event.clientX, startY: event.clientY, lastX: event.clientX, lastTime: event.timeStamp, speed: 0, moved: false };
    try {
      this.canvas.setPointerCapture(event.pointerId);
    } catch {
      /* the finger already left */
    }
  }

  pull(event) {
    const { drag } = this;
    if (!drag || event.pointerId !== drag.id) return;
    if (!drag.moved) {
      const dx = event.clientX - drag.startX;
      const dy = event.clientY - drag.startY;
      if (Math.hypot(dx, dy) < 7) return;
      drag.wandered = true;
      if (Math.abs(dx) < Math.abs(dy) * 0.6) return;
      const forward = dx < 0;
      if (forward ? this.turned >= this.last : this.turned === 0) return;
      const number = forward ? this.turned : this.turned - 1;
      if (this.moves.has(number)) return; // still landing from the turn before
      Object.assign(drag, { moved: true, forward, number });
      this.lean[number] = clamp(drag.y / (this.layout.ratio / 2), -1, 1);
      this.canvas.classList.add('is-held');
    }
    // The free edge of the sheet goes where the finger goes.
    const at = this.aim(event);
    const reach = this.layout.single ? 1.75 : drag.forward ? clamp(2 / (drag.x + 1), 1, 2) : clamp(2 / (1 - drag.x), 1, 2);
    const edge = clamp((drag.forward ? 1 : -1) + (at.x - drag.x) * reach, -1, 1);
    this.t[drag.number] = clamp(this.turnFor(edge, drag.number ? this.look.bend : 0), 0.0015, 0.9985);
    this.lean[drag.number] = mix(this.lean[drag.number], clamp(at.y / (this.layout.ratio / 2), -1, 1), 0.15);
    const passed = event.timeStamp - drag.lastTime;
    if (passed > 0) {
      drag.speed = mix(drag.speed, (event.clientX - drag.lastX) / passed, 0.5);
      drag.lastX = event.clientX;
      drag.lastTime = event.timeStamp;
    }
    this.wake();
  }

  // How far a sheet is turned when its free edge is at `x`.
  turnFor(x, bend) {
    let low = 0;
    let high = 1;
    for (let i = 0; i < 16; i += 1) {
      const middle = (low + high) / 2;
      curve(middle, bend, this.strip);
      if (this.strip[ACROSS * 2] > x) low = middle;
      else high = middle;
    }
    return (low + high) / 2;
  }

  release(event) {
    const { drag } = this;
    if (!drag || event.pointerId !== drag.id) return;
    this.drag = null;
    this.canvas.classList.remove('is-held');
    const lifted = event.type === 'pointerup';
    if (!drag.moved) {
      if (lifted && !drag.wandered) this.tap(event);
      return;
    }
    const now = this.t[drag.number];
    const gone = drag.forward ? now : 1 - now;
    const speed = drag.forward ? -drag.speed : drag.speed;
    const finish = lifted && ((gone > 0.22 && speed > -0.15) || speed > 0.35);
    const to = Number(drag.forward === finish);
    this.send(drag.number, to, { ease: easeOut, time: Math.max(260, this.look.turnTime * (0.35 + 0.55 * Math.abs(to - now))) });
    if (finish) {
      this.turned += drag.forward ? 1 : -1;
      this.onTurn();
    }
  }

  tap(event) {
    this.aim(event);
    const touchable = this.book.children.filter((mesh) => mesh.visible && (mesh.userData.spots || mesh.userData.page !== undefined || mesh.userData.sheet === 0));
    const hit = this.ray.intersectObjects(touchable, false)[0];
    const box = this.canvas.getBoundingClientRect();
    const across = (event.clientX - box.left) / box.width;
    if (hit) {
      const { page, sheet, spots } = hit.object.userData;
      if (page !== undefined) return this.toPage(page);
      if (sheet === 0) return this.by(this.turned === 0 ? 1 : -1);
      const x = hit.uv.x * this.layout.width;
      const y = (1 - hit.uv.y) * this.layout.height;
      const found = spots.find((spot) => y >= spot.top && y < spot.bottom && (spot.left === undefined || (x >= spot.left && x < spot.right)));
      const atEdge = across < 0.12 || across > 0.88;
      if (found && !(found.does.type === 'write' && atEdge)) return this.onTouch(found.does);
    }
    if (across > 0.72) return this.by(1);
    if (across < 0.28) return this.by(-1);
    return this.onTouch({ type: 'menu' });
  }
}
