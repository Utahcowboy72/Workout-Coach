// Small canvas charts. No libraries.
function setup(canvas, h) {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth || 320;
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  canvas.style.height = h + 'px';
  const g = canvas.getContext('2d');
  g.scale(dpr, dpr);
  return { g, w, h };
}

const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();

function niceMax(v) {
  if (v <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

const fmtDate = (d) => { const x = new Date(d); return `${x.getMonth() + 1}/${x.getDate()}`; };

// points: [{x: date, y: number}], unit label
export function lineChart(canvas, points, { unit = '', height = 180, color } = {}) {
  const { g, w, h } = setup(canvas, height);
  const ink = css('--chalk'), dim = css('--dim'), line = color || css('--iron');
  const L = 44, R = 12, T = 22, B = 26;
  g.font = '11px system-ui, sans-serif';
  if (!points.length) { g.fillStyle = dim; g.fillText('No data yet', L, h / 2); return; }
  const ys = points.map((p) => p.y);
  const max = niceMax(Math.max(...ys) * 1.1);
  const min = 0;
  const X = (i) => points.length === 1 ? (L + w - R) / 2 : L + (i * (w - L - R)) / (points.length - 1);
  const Y = (v) => T + (1 - (v - min) / (max - min)) * (h - T - B);
  g.strokeStyle = css('--line'); g.lineWidth = 1; g.fillStyle = dim; g.textAlign = 'right';
  for (let k = 0; k <= 4; k++) {
    const v = min + (k * (max - min)) / 4;
    g.beginPath(); g.moveTo(L, Y(v)); g.lineTo(w - R, Y(v)); g.stroke();
    g.fillText(String(+v.toFixed(1)), L - 6, Y(v) + 4);
  }
  g.textAlign = 'center';
  const step = Math.ceil(points.length / 6);
  points.forEach((p, i) => { if (i % step === 0 || i === points.length - 1) g.fillText(fmtDate(p.x), X(i), h - 8); });
  g.strokeStyle = line; g.lineWidth = 2.5; g.lineJoin = 'round';
  g.beginPath();
  points.forEach((p, i) => (i ? g.lineTo(X(i), Y(p.y)) : g.moveTo(X(i), Y(p.y))));
  g.stroke();
  g.fillStyle = line;
  points.forEach((p, i) => { g.beginPath(); g.arc(X(i), Y(p.y), 3.5, 0, Math.PI * 2); g.fill(); });
  const last = points[points.length - 1];
  g.fillStyle = dim; g.textAlign = 'left'; g.fillText(unit, 4, 11);
  g.fillStyle = ink; g.textAlign = 'right'; g.font = 'bold 12px system-ui, sans-serif';
  g.fillText(`Latest ${Math.round(last.y)} ${unit}`, w - R, 12);
}

// bars: [{label, y}]
export function barChart(canvas, bars, { unit = '', height = 160 } = {}) {
  const { g, w, h } = setup(canvas, height);
  const dim = css('--dim'), fill = css('--iron'), ink = css('--chalk');
  const L = 10, R = 10, T = 18, B = 24;
  g.font = '11px system-ui, sans-serif';
  const max = niceMax(Math.max(1, ...bars.map((b) => b.y)));
  const bw = (w - L - R) / bars.length;
  bars.forEach((b, i) => {
    const bh = (b.y / max) * (h - T - B);
    const x = L + i * bw + bw * 0.18;
    g.fillStyle = b.y ? fill : css('--line');
    g.fillRect(x, h - B - Math.max(bh, 2), bw * 0.64, Math.max(bh, 2));
    g.fillStyle = dim; g.textAlign = 'center';
    g.fillText(b.label, x + bw * 0.32, h - 8);
    if (b.y) { g.fillStyle = ink; g.fillText(b.short ?? Math.round(b.y), x + bw * 0.32, h - B - bh - 5); }
  });
  if (unit) { g.fillStyle = dim; g.textAlign = 'left'; g.fillText(unit, L, 11); }
}
