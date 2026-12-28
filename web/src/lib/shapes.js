/** Basic shapes drawn by KeeAksha. Everything uses currentColor so it can be recoloured. */

const fixed = (n) => Number(n.toFixed(1));

function polygonPoints(sides, radius = 48, rotation = -90) {
  return Array.from({ length: sides }, (_, i) => {
    const a = ((rotation + (360 / sides) * i) * Math.PI) / 180;
    return `${fixed(50 + radius * Math.cos(a))},${fixed(50 + radius * Math.sin(a))}`;
  }).join(' ');
}

function starPoints(spikes, inner, outer = 49) {
  return Array.from({ length: spikes * 2 }, (_, i) => {
    const r = i % 2 ? inner : outer;
    const a = ((-90 + (180 / spikes) * i) * Math.PI) / 180;
    return `${fixed(50 + r * Math.cos(a))},${fixed(50 + r * Math.sin(a))}`;
  }).join(' ');
}

/** Small seeded generator, so every blob looks the same on each load. */
function seeded(seed) {
  let state = seed * 7919 + 17;
  return () => {
    state = (state * 16807) % 2147483647;
    return state / 2147483647;
  };
}

/** Smooth closed curve through points placed around a centre. */
function blobPath(random, { cx = 50, cy = 50, radius = 48, points = 7, wobble = 0.35 }) {
  const pts = Array.from({ length: points }, (_, i) => {
    const a = (Math.PI * 2 * i) / points;
    const r = radius * (1 - wobble * random());
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  });
  const at = (i) => pts[(i + points) % points];
  let d = `M${fixed(pts[0][0])} ${fixed(pts[0][1])}`;
  for (let i = 0; i < points; i += 1) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += `C${[...c1, ...c2, ...p2].map(fixed).join(' ')}`;
  }
  return `${d}Z`;
}

function splatBody(seed) {
  const random = seeded(seed);
  const spikes = 11 + Math.floor(random() * 5);
  const main = blobPath(random, { radius: 36, points: spikes, wobble: 0.5 });
  const drops = Array.from({ length: 8 }, () => {
    const a = random() * Math.PI * 2;
    const distance = 36 + random() * 9;
    const r = 1.2 + random() * 3;
    return `<circle cx="${fixed(50 + distance * Math.cos(a))}" cy="${fixed(50 + distance * Math.sin(a))}" r="${fixed(r)}"/>`;
  }).join('');
  return `<path d="${main}"/>${drops}`;
}

const solid = (inner) => `<g fill="currentColor">${inner}</g>`;
const outline = (inner, width = 6) =>
  `<g fill="none" stroke="currentColor" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round">${inner}</g>`;

/** [id, label, extra keywords, body, width = 100, height = 100] */
const SHAPES = [
  ['square', 'Cuadrado', 'cuadro square box', solid('<rect width="100" height="100"/>')],
  ['rounded-square', 'Cuadrado redondeado', 'cuadro rounded square', solid('<rect width="100" height="100" rx="18"/>')],
  ['rectangle', 'Rectángulo', 'cuadro rectangle banner', solid('<rect width="160" height="90"/>'), 160, 90],
  ['rounded-rectangle', 'Rectángulo redondeado', 'cuadro rounded rectangle button boton', solid('<rect width="160" height="90" rx="18"/>'), 160, 90],
  ['pill', 'Píldora', 'pill capsule capsula button boton', solid('<rect width="160" height="60" rx="30"/>'), 160, 60],
  ['circle', 'Círculo', 'circle round redondo dot punto', solid('<circle cx="50" cy="50" r="50"/>')],
  ['ellipse', 'Óvalo', 'ellipse elipse oval', solid('<ellipse cx="80" cy="50" rx="80" ry="50"/>'), 160, 100],
  ['semicircle', 'Semicírculo', 'half circle medio', solid('<path d="M0 50a50 50 0 0 1 100 0Z"/>'), 100, 50],
  ['triangle', 'Triángulo', 'triangle', solid('<path d="M50 0 100 88H0Z"/>'), 100, 88],
  ['right-triangle', 'Triángulo rectángulo', 'right triangle esquina corner', solid('<path d="M0 0V100H100Z"/>')],
  ['diamond', 'Rombo', 'diamond rhombus diamante', solid('<path d="M50 0 100 50 50 100 0 50Z"/>')],
  ['parallelogram', 'Paralelogramo', 'parallelogram', solid('<path d="M35 0H160L125 80H0Z"/>'), 160, 80],
  ['trapezoid', 'Trapecio', 'trapezoid', solid('<path d="M30 0H130L160 80H0Z"/>'), 160, 80],
  ['pentagon', 'Pentágono', 'pentagon polygon poligono', solid(`<polygon points="${polygonPoints(5)}"/>`)],
  ['hexagon', 'Hexágono', 'hexagon polygon poligono', solid(`<polygon points="${polygonPoints(6)}"/>`)],
  ['octagon', 'Octágono', 'octagon polygon poligono', solid(`<polygon points="${polygonPoints(8, 50, -67.5)}"/>`)],
  ['star', 'Estrella', 'star', solid(`<polygon points="${starPoints(5, 20)}"/>`)],
  ['star-4', 'Destello', 'star sparkle brillo estrella', solid('<path d="M50 0Q55 45 100 50 55 55 50 100 45 55 0 50 45 45 50 0Z"/>')],
  ['star-8', 'Estrella de 8 puntas', 'star', solid(`<polygon points="${starPoints(8, 30)}"/>`)],
  ['burst', 'Explosión', 'burst explosion badge sello oferta sale estrella', solid(`<polygon points="${starPoints(16, 38)}"/>`)],
  ['heart', 'Corazón', 'heart love amor', solid('<path d="M50 90C15 62 0 45 0 26A26 26 0 0 1 50 17 26 26 0 0 1 100 26C100 45 85 62 50 90Z"/>'), 100, 90],
  ['cross', 'Cruz', 'cross plus mas', solid('<path d="M35 0H65V35H100V65H65V100H35V65H0V35H35Z"/>')],
  ['cloud', 'Nube', 'cloud', solid('<path d="M35 90A28 28 0 0 1 30 35 38 38 0 0 1 102 27 32 32 0 0 1 120 90Z"/>'), 156, 92],
  ['drop', 'Gota', 'drop water agua', solid('<path d="M40 0C55 30 80 48 80 72A40 40 0 0 1 0 72C0 48 25 30 40 0Z"/>'), 80, 112],
  ['moon', 'Luna', 'moon crescent', solid('<path d="M70 5A50 50 0 1 0 95 72 42 42 0 0 1 70 5Z"/>')],
  ['arrow-right', 'Flecha', 'arrow right derecha', solid('<path d="M0 28H90V0L150 45 90 90V62H0Z"/>'), 150, 90],
  ['arrow-double', 'Flecha doble', 'arrow double', solid('<path d="M0 45 45 0V28H115V0L160 45 115 90V62H45V90Z"/>'), 160, 90],
  ['arrow-curved', 'Flecha curva', 'arrow curved', outline('<path d="M10 90C10 40 50 20 118 28"/><path d="M95 8 120 28 98 50"/>', 9), 130, 98],
  ['chevron', 'Chevrón', 'chevron arrow flecha', solid('<path d="M0 0H40L80 50 40 100H0L40 50Z"/>'), 80, 100],
  ['line', 'Línea', 'line raya divider', solid('<rect width="200" height="8" rx="4"/>'), 200, 8],
  ['line-dashed', 'Línea punteada', 'line dashed raya', outline('<path d="M4 4H196" stroke-dasharray="14 14"/>', 7), 200, 8],
  ['wave', 'Onda', 'wave line linea ola', outline('<path d="M5 20Q24-10 43 20T81 20 119 20 157 20 195 20"/>', 8), 200, 40],
  ['zigzag', 'Zigzag', 'zigzag line linea', outline('<path d="M5 35 30 5 55 35 80 5 105 35 130 5 155 35 180 5 195 23"/>', 8), 200, 40],
  ['square-outline', 'Marco cuadrado', 'cuadro square outline frame borde contorno', outline('<rect x="3" y="3" width="94" height="94"/>')],
  ['rectangle-outline', 'Marco rectangular', 'cuadro rectangle outline frame borde contorno', outline('<rect x="3" y="3" width="154" height="84" rx="8"/>'), 160, 90],
  ['circle-outline', 'Marco circular', 'circulo circle ring outline frame anillo borde contorno', outline('<circle cx="50" cy="50" r="47"/>')],
  ['triangle-outline', 'Marco triangular', 'triangulo triangle outline frame borde contorno', outline('<path d="M50 5 95 85H5Z"/>'), 100, 90],
  ['circle-sketch', 'Círculo a mano', 'circle hand drawn sketch highlight resaltar encerrar dibujado', outline('<path d="M120 15C80-2 12 8 6 42 0 82 60 92 100 86 150 78 162 40 128 20 105 6 60 6 30 18"/>', 5), 160, 96],
  ['underline', 'Subrayado a mano', 'underline hand drawn sketch highlight resaltar dibujado', outline('<path d="M5 14Q90 0 195 9 100 12 45 24 110 18 165 22"/>', 6), 200, 30],
  ['speech', 'Globo de texto', 'speech bubble chat dialogo burbuja', solid('<path d="M18 0H142A18 18 0 0 1 160 18V72A18 18 0 0 1 142 90H65L35 116V90H18A18 18 0 0 1 0 72V18A18 18 0 0 1 18 0Z"/>'), 160, 116],
  ['speech-round', 'Globo redondo', 'speech bubble chat dialogo burbuja texto', solid('<path d="M80 0C124 0 160 22 160 50S124 100 80 100Q66 100 54 97L22 118 30 87C11 78 0 65 0 50 0 22 36 0 80 0Z"/>'), 160, 118],
  ['ribbon', 'Cinta', 'ribbon banner liston etiqueta', solid('<path d="M0 0H200L175 30 200 60H0L25 30Z"/>'), 200, 60],
  ['tag', 'Etiqueta', 'tag label precio price', solid('<path fill-rule="evenodd" d="M40 0H160V80H40L0 40ZM42 30A10 10 0 1 0 42 50 10 10 0 1 0 42 30Z"/>'), 160, 80],
];

const BLOBS = Array.from({ length: 10 }, (_, i) => {
  const random = seeded(i + 1);
  const body = solid(`<path d="${blobPath(random, { points: 5 + (i % 4), wobble: 0.3 + (i % 3) * 0.1 })}"/>`);
  return [`blob-${i + 1}`, `Mancha ${i + 1}`, 'blob stain organic organica forma', body];
});

const SPLATS = Array.from({ length: 8 }, (_, i) => [
  `splat-${i + 1}`,
  `Salpicadura ${i + 1}`,
  'mancha splat splash paint pintura tinta ink stain',
  solid(splatBody(i + 21)),
]);

const toElement = (category) => ([id, label, keywords, body, width = 100, height = 100]) => ({
  id: `shape:${id}`,
  category,
  label,
  keywords,
  body,
  width,
  height,
  recolor: true,
});

export const shapeElements = [
  ...SHAPES.map(toElement('shapes')),
  ...[...BLOBS, ...SPLATS].map(toElement('blobs')),
];
