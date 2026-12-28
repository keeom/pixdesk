import { shapeElements } from './shapes';

export const ELEMENT_DRAG_TYPE = 'application/x-pixdesk-element';
export const ELEMENT_COLORS = ['#8b5cf6', '#ef4444', '#f59e0b', '#22c55e', '#0ea5e9', '#ec4899', '#ffffff', '#111827'];
export const ELEMENT_CATEGORIES = [
  ['all', 'All'],
  ['shapes', 'Shapes'],
  ['blobs', 'Blobs'],
  ['icons', 'Icons'],
  ['flags', 'Flags'],
  ['logos', 'Logos'],
  ['emoji', 'Emoji'],
];

/** Spanish → English search terms: the icon set only has English names. */
const SPANISH_TERMS = {
  abajo: 'down', abeja: 'bee', agua: 'water drop', aguila: 'bird', alarma: 'alarm', altavoz: 'speaker', amigos: 'users',
  amor: 'heart', anillo: 'ring', apagar: 'power', arbol: 'tree', archivo: 'file', arriba: 'up', auriculares: 'headphones',
  auto: 'car', avion: 'airplane', bandera: 'flag', barco: 'boat', basura: 'trash', bateria: 'battery', bicicleta: 'bicycle',
  bloquear: 'lock', bolsa: 'bag', bombilla: 'lightbulb', brillo: 'sparkle', brujula: 'compass', buscar: 'magnifying',
  caballo: 'horse', cafe: 'coffee', caja: 'box package', calendario: 'calendar', cama: 'bed', camara: 'camera',
  camion: 'truck', campana: 'bell', candado: 'lock', cara: 'smiley', carpeta: 'folder', carrito: 'cart', carro: 'car',
  carta: 'envelope', casa: 'house', cerebro: 'brain', cerveza: 'beer', cine: 'film', circulo: 'circle', ciudad: 'city',
  codigo: 'code', cohete: 'rocket', comida: 'food', compartir: 'share', compras: 'shopping', computadora: 'desktop laptop',
  corazon: 'heart', correcto: 'check', correo: 'envelope', corona: 'crown', cuadrado: 'square', cuadro: 'square',
  cubo: 'cube', deporte: 'sports', derecha: 'right', descargar: 'download', diamante: 'diamond', dinero: 'money',
  edificio: 'building', engranaje: 'gear', error: 'warning', escudo: 'shield', escuela: 'student', estrella: 'star',
  fantasma: 'ghost', flecha: 'arrow', flor: 'flower', foco: 'lightbulb', foto: 'image camera', fuego: 'fire flame',
  futbol: 'soccer', gato: 'cat', globo: 'globe balloon', grafica: 'chart', guitarra: 'guitar', hamburguesa: 'hamburger',
  helado: 'ice', herramienta: 'wrench', hoja: 'leaf', hombre: 'man', huella: 'paw fingerprint', idea: 'lightbulb',
  imagen: 'image', izquierda: 'left', juego: 'game', lapiz: 'pencil', libro: 'book', linea: 'line', llave: 'key',
  lluvia: 'rain', luna: 'moon', luz: 'light', mano: 'hand', mapa: 'map', medalla: 'medal', mensaje: 'chat',
  microfono: 'microphone', montana: 'mountain', mujer: 'woman', mundo: 'globe', musica: 'music', nieve: 'snowflake',
  nota: 'note', nube: 'cloud', oficina: 'office', ojo: 'eye', oreja: 'ear', pajaro: 'bird', palmera: 'palm',
  pantalla: 'monitor', papel: 'paper', paraguas: 'umbrella', pelicula: 'film', pelota: 'ball', perro: 'dog', persona: 'person user',
  pez: 'fish', pincel: 'brush', planta: 'plant', pregunta: 'question', premio: 'trophy', rayo: 'lightning', regalo: 'gift',
  reloj: 'clock watch', reproducir: 'play', robot: 'robot', rueda: 'wheel', senal: 'signal', silla: 'chair', sol: 'sun',
  sonido: 'speaker', sonrisa: 'smiley', subir: 'upload', suscribir: 'bell', tarjeta: 'card', telefono: 'phone',
  television: 'television', tiempo: 'clock', tienda: 'storefront', tijeras: 'scissors', tren: 'train', triangulo: 'triangle',
  trofeo: 'trophy', usuario: 'user', velocidad: 'speedometer', ventana: 'window', viento: 'wind', zapato: 'sneaker',
};

function normalize(text) {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9ñ]+/g, ' ')
    .trim();
}

/** The word plus its singular and its English equivalents. */
function wordVariants(word) {
  const singular = [word];
  if (word.length > 3 && word.endsWith('s')) singular.push(word.slice(0, -1));
  if (word.length > 4 && word.endsWith('es')) singular.push(word.slice(0, -2));
  // "corazones" → "corazon", "luces" → "luz"
  if (word.length > 4 && word.endsWith('ces')) singular.push(`${word.slice(0, -3)}z`);
  const english = singular.flatMap((w) => (SPANISH_TERMS[w] ? SPANISH_TERMS[w].split(' ') : []));
  return [...singular, ...english];
}

function indexElement(element) {
  const label = normalize(element.label);
  return { element, label, text: ` ${label} ${normalize(element.keywords)}` };
}

const byId = new Map();
function register(elements) {
  elements.forEach((element) => byId.set(element.id, element));
  return elements.map(indexElement);
}

const shapeIndex = register(shapeElements);
let libraryPromise = null;

/** Icons, flags, logos and emoji load on demand: they are a separate, larger chunk. */
export function loadLibrary() {
  if (!libraryPromise) {
    libraryPromise = import('virtual:elements-catalog')
      .then(({ default: catalog }) => {
        const convert = (category, recolor) => (entry) => ({ ...entry, category, recolor });
        return register([
          ...catalog.icons.map(convert('icons', true)),
          ...catalog.flags.map(convert('flags', false)),
          ...catalog.logos.map(convert('logos', false)),
          ...catalog.emoji.map(convert('emoji', false)),
        ]);
      })
      .catch((err) => {
        libraryPromise = null; // allow a retry
        throw err;
      });
  }
  return libraryPromise;
}

export function getElement(id) {
  return byId.get(id) || null;
}

/** Every word must start some word of the element. Shapes come first, then label matches. */
export function searchElements(library, query, category) {
  let entries = [...shapeIndex, ...library];
  if (category !== 'all') entries = entries.filter(({ element }) => element.category === category);
  const words = normalize(query).split(' ').filter(Boolean).map(wordVariants);
  if (!words.length) return entries.map(({ element }) => element);

  const scored = [];
  for (const { element, label, text } of entries) {
    if (!words.every((variants) => variants.some((v) => text.includes(` ${v}`)))) continue;
    // Basic shapes and blobs always come first.
    const basic = element.recolor && element.category !== 'icons';
    let score = basic ? 0 : 3;
    if (!basic && words.length === 1) {
      if (words[0].includes(label)) score = 0;
      else if (words[0].some((v) => ` ${label} `.includes(` ${v} `))) score = 1;
      else if (words[0].some((v) => `${text} `.includes(` ${v} `))) score = 2;
    }
    scored.push([score, element]);
  }
  return scored.sort((a, b) => a[0] - b[0]).map(([, element]) => element);
}

function elementSvg(element, color, pixelWidth = element.width) {
  const pixelHeight = (pixelWidth * element.height) / element.width;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ` +
    `viewBox="0 0 ${element.width} ${element.height}" width="${pixelWidth}" height="${pixelHeight}" color="${color}">${element.body}</svg>`
  );
}

export function elementUrl(element, color, pixelWidth) {
  return `data:image/svg+xml,${encodeURIComponent(elementSvg(element, color, pixelWidth))}`;
}

const MAX_RASTER_SIDE = 4096;

/** Draw the element at the size it has in the video, so it stays sharp in the export. */
export async function rasterizeElement(element, color, targetWidth) {
  const ratio = element.height / element.width;
  const limit = MAX_RASTER_SIDE / Math.max(1, ratio);
  const width = Math.max(1, Math.round(Math.min(limit, targetWidth)));
  const height = Math.max(1, Math.round(width * ratio));
  const img = new Image();
  img.src = `data:image/svg+xml,${encodeURIComponent(elementSvg(element, color, width))}`;
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.getContext('2d').drawImage(img, 0, 0, width, height);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error(`Could not draw ${element.label}`);
  return new File([blob], 'element.png', { type: 'image/png' });
}
