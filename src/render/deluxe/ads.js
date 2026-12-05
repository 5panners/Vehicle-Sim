// Advertising for made-up products, painted on canvases: each brand has its own colours, slogan and product picture.
import * as THREE from 'three';

const rr = (g, x, y, w, h, r) => { g.beginPath(); g.roundRect(x, y, w, h, r); };
const circle = (g, x, y, r, c) => { g.fillStyle = c; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); };
const poly = (g, pts, c) => { g.fillStyle = c; g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.fill(); };

// product pictures, each drawn in a box 100 units tall centred on (0,0)
const ART = {
  can(g) {
    g.rotate(0.18);
    const gr = g.createLinearGradient(-24, 0, 24, 0); gr.addColorStop(0, '#0b0b12'); gr.addColorStop(0.35, '#3a3a55'); gr.addColorStop(1, '#07070b');
    g.fillStyle = gr; rr(g, -24, -43, 48, 86, 8); g.fill();
    g.fillStyle = '#cfd4da'; rr(g, -21, -49, 42, 8, 3); g.fill(); rr(g, -21, 41, 42, 7, 3); g.fill();
    poly(g, [[6, -30], [-14, 6], [-1, 6], [-8, 32], [16, -7], [2, -7]], '#d8ff2e');
  },
  tyre(g) {
    circle(g, 0, 0, 47, '#14161a');
    g.strokeStyle = '#2f333a'; g.lineWidth = 5; for (let i = 0; i < 28; i++) { const a = (i / 28) * 6.283; g.beginPath(); g.moveTo(Math.cos(a) * 37, Math.sin(a) * 37); g.lineTo(Math.cos(a + 0.14) * 47, Math.sin(a + 0.14) * 47); g.stroke(); }
    circle(g, 0, 0, 27, '#d7dce2'); circle(g, 0, 0, 22, '#8c939c');
    g.strokeStyle = '#e9edf1'; g.lineWidth = 6; for (let i = 0; i < 5; i++) { const a = (i / 5) * 6.283 - 1.57; g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(a) * 23, Math.sin(a) * 23); g.stroke(); }
    circle(g, 0, 0, 7, '#e63a2e');
  },
  bottle(g) {
    g.rotate(-0.2);
    poly(g, [[-8, -36], [8, -36], [9, -22], [19, -6], [19, 40], [13, 48], [-13, 48], [-19, 40], [-19, -6], [-9, -22]], '#4a1507');
    g.fillStyle = '#f4f1ea'; g.fillRect(-19, 2, 38, 24); circle(g, 0, 14, 8, '#d3202c');
    g.fillStyle = '#d3202c'; rr(g, -10, -47, 20, 11, 3); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(-14, -4, 4, 46);
    for (const [x, y, r] of [[28, -24, 5], [34, -40, 3], [-30, -14, 4], [30, 4, 2.5]]) circle(g, x, y, r, 'rgba(255,255,255,0.85)');
  },
  burger(g) {
    g.fillStyle = '#e09a3e'; g.beginPath(); g.ellipse(0, -10, 46, 32, 0, Math.PI, 0); g.fill();
    for (const [x, y] of [[-22, -28], [-4, -36], [16, -30], [30, -19], [-32, -18], [4, -22]]) { g.fillStyle = '#fff0c8'; g.beginPath(); g.ellipse(x, y, 3.4, 1.8, 0.5, 0, 6.283); g.fill(); }
    g.fillStyle = '#59b52f'; for (let x = -42; x <= 42; x += 12) circle(g, x, -4, 8, '#59b52f');
    g.fillStyle = '#d9301f'; rr(g, -44, -2, 88, 9, 4); g.fill();
    g.fillStyle = '#ffc928'; poly(g, [[-45, 6], [45, 6], [30, 11], [22, 22], [14, 11], [-45, 11]], '#ffc928');
    g.fillStyle = '#6b3318'; rr(g, -46, 10, 92, 15, 7); g.fill();
    g.fillStyle = '#d98f36'; rr(g, -44, 27, 88, 17, 8); g.fill();
  },
  oil(g) {
    g.fillStyle = '#f2a900'; rr(g, -30, -30, 56, 74, 9); g.fill();
    poly(g, [[-30, -28], [-16, -46], [6, -46], [6, -30]], '#f2a900');
    g.fillStyle = '#14161a'; rr(g, -14, -52, 18, 8, 2); g.fill(); rr(g, -24, -8, 44, 36, 4); g.fill();
    g.fillStyle = '#f2a900'; g.beginPath(); g.moveTo(-2, -3); g.quadraticCurveTo(14, 18, -2, 22); g.quadraticCurveTo(-18, 18, -2, -3); g.fill();
    g.strokeStyle = '#f2a900'; g.lineWidth = 7; g.beginPath(); g.moveTo(26, -18); g.quadraticCurveTo(42, -6, 26, 8); g.stroke();
  },
  phone(g) {
    g.rotate(0.16);
    g.fillStyle = '#0d0f14'; rr(g, -27, -50, 54, 100, 10); g.fill();
    const gr = g.createLinearGradient(-22, -44, 22, 44); gr.addColorStop(0, '#59e0ff'); gr.addColorStop(0.5, '#8f6bff'); gr.addColorStop(1, '#ff6fae');
    g.fillStyle = gr; rr(g, -23, -45, 46, 90, 6); g.fill();
    for (const [x, y, r] of [[-6, 6, 13], [8, 4, 11], [1, -3, 12]]) circle(g, x, y, r, '#fff'); g.fillStyle = '#fff'; g.fillRect(-12, 6, 28, 11);
    g.fillStyle = '#0d0f14'; rr(g, -8, -45, 16, 5, 2); g.fill();
  },
  shoe(g) {
    g.rotate(-0.22);
    poly(g, [[-46, -8], [-30, -26], [-10, -20], [8, -4], [40, 6], [48, 18], [-46, 18]], '#ff5a1f');
    g.fillStyle = '#fff'; rr(g, -48, 16, 98, 14, 7); g.fill();
    g.fillStyle = '#12b3a8'; for (let x = -40; x < 46; x += 11) g.fillRect(x, 28, 7, 5);
    g.strokeStyle = '#fff'; g.lineWidth = 3; for (let i = 0; i < 4; i++) { g.beginPath(); g.moveTo(-18 + i * 9, -18 + i * 6); g.lineTo(-8 + i * 9, -23 + i * 7); g.stroke(); }
    poly(g, [[-40, 6], [-6, 2], [26, 12], [-40, 13]], '#14161a');
    g.fillStyle = 'rgba(255,255,255,0.8)'; for (let i = 0; i < 3; i++) g.fillRect(-68 + i * 4, -6 + i * 11, 16, 3);
  },
  cone(g) {
    poly(g, [[-23, 2], [23, 2], [0, 50]], '#d99441');
    g.strokeStyle = '#a8661f'; g.lineWidth = 2; for (let i = -2; i <= 2; i++) { g.beginPath(); g.moveTo(i * 10 - 8, 2); g.lineTo(i * 5 + 8, 34); g.stroke(); g.beginPath(); g.moveTo(i * 10 + 8, 2); g.lineTo(i * 5 - 8, 34); g.stroke(); }
    circle(g, -11, -8, 17, '#ff8fb8'); circle(g, 12, -8, 17, '#8fe3c8'); circle(g, 0, -25, 17, '#fff0c2'); circle(g, 3, -43, 6, '#d3202c');
  },
};

export const BRANDS = [
  { name: 'ZAPP', line: 'ENERGY WITH A KICK', art: 'can', a: '#1b1140', b: '#6b2bd9', ink: '#d8ff2e', sub: '#ffffff' },
  { name: 'GRIPMAXX', line: 'STICK TO THE LINE', art: 'tyre', a: '#f5c400', b: '#ff8a00', ink: '#14161a', sub: '#14161a' },
  { name: 'Fizzlo', line: 'cherry cola · ice cold', art: 'bottle', a: '#d3202c', b: '#8d0f1d', ink: '#ffffff', sub: '#ffd9d9', italic: true },
  { name: 'BIG BUN CO.', line: 'DOUBLE STACKED, FAST', art: 'burger', a: '#14614a', b: '#0a3b2d', ink: '#ffd23f', sub: '#ffffff' },
  { name: 'SLIPSTREAM', line: 'SYNTHETIC RACE OIL', art: 'oil', a: '#14161a', b: '#33383f', ink: '#ffb400', sub: '#e9edf1' },
  { name: 'nimbus', line: 'the phone with its head in the cloud', art: 'phone', a: '#eef3ff', b: '#c4d6ff', ink: '#2a2f6b', sub: '#4a5296' },
  { name: 'ZOOMIES', line: 'RUN LIKE YOU’RE LATE', art: 'shoe', a: '#12b3a8', b: '#06706f', ink: '#ffffff', sub: '#d5fffb' },
  { name: 'Frostee', line: 'three scoops · no brakes', art: 'cone', a: '#bfe9ff', b: '#7fc6f2', ink: '#c2186a', sub: '#14406b', italic: true },
];

export function adTexture(brand, w = 1024, h = 192) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'), wide = w / h > 3;
  const gr = g.createLinearGradient(0, 0, w, h); gr.addColorStop(0, brand.a); gr.addColorStop(1, brand.b);
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
  // speed slashes and a burst behind the product
  g.fillStyle = 'rgba(255,255,255,0.08)';
  for (let i = 0; i < 4; i++) poly(g, [[w * (0.5 + i * 0.12), 0], [w * (0.56 + i * 0.12), 0], [w * (0.44 + i * 0.12), h], [w * (0.38 + i * 0.12), h]], 'rgba(255,255,255,0.08)');
  const artX = wide ? h * 0.62 : w * 0.23, artY = h * 0.5, artS = (h * (wide ? 0.86 : 0.74)) / 100;
  for (let i = 0; i < 18; i++) { const a = (i / 18) * 6.283; poly(g, [[artX, artY], [artX + Math.cos(a) * h, artY + Math.sin(a) * h], [artX + Math.cos(a + 0.17) * h, artY + Math.sin(a + 0.17) * h]], 'rgba(255,255,255,0.07)'); }
  g.save(); g.translate(artX, artY); g.scale(artS, artS); g.shadowColor = 'rgba(0,0,0,0.35)'; g.shadowBlur = 8; ART[brand.art](g); g.restore();
  const x0 = wide ? h * 1.28 : w * 0.43, room = w - x0 - h * 0.14;
  const font = (px, weight = 900) => `${brand.italic ? 'italic ' : ''}${weight} ${px}px "Barlow Condensed", "Arial Narrow", system-ui, sans-serif`;
  const fit = (text, px, weight) => { g.font = font(px, weight); const m = g.measureText(text).width; if (m > room) g.font = font(px * room / m, weight); };
  g.textBaseline = 'middle'; g.textAlign = 'center';
  const tx = x0 + room / 2;
  g.shadowColor = 'rgba(0,0,0,0.3)'; g.shadowOffsetY = h * 0.025; g.fillStyle = brand.ink;
  fit(brand.name, h * (wide ? 0.6 : 0.3), 900); g.fillText(brand.name, tx, h * (wide ? 0.4 : 0.4));
  g.shadowColor = 'transparent'; g.fillStyle = brand.sub;
  fit(brand.line, h * (wide ? 0.2 : 0.11), 700); g.fillText(brand.line, tx, h * (wide ? 0.8 : 0.66));
  g.strokeStyle = 'rgba(255,255,255,0.8)'; g.lineWidth = h * 0.03; g.strokeRect(h * 0.015, h * 0.015, w - h * 0.03, h - h * 0.03);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

const made = new Map();
/** shared board material for a brand: long trackside strip, or a big hoarding */
export function adMaterial(i, big = false) {
  const key = `${i % BRANDS.length}|${big}`;
  if (!made.has(key)) {
    const map = adTexture(BRANDS[i % BRANDS.length], 1024, big ? 512 : 180);
    made.set(key, new THREE.MeshLambertMaterial({ map, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.3 }));
  }
  return made.get(key);
}
