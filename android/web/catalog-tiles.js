const cards = new Map();
const packs = new Map();
const tiles = new Map();
const MAX_TILES = 256;
const WIDTH = 224;
const HEIGHT = 320;

export function setupCatalogTiles(catalogCards, catalogPacks) {
  cards.clear();
  packs.clear();
  tiles.clear();
  for (const card of catalogCards) if (card.reference_tile) cards.set(card.id, card);
  for (const pack of catalogPacks) if (pack.catalog_pool) packs.set(pack.id, pack);
}

function wrappedName(context, value, maxWidth) {
  // Measure the same font that will be drawn, including long single words.
  const lines = [];
  for (const word of String(value).trim().split(/\s+/)) {
    const previous = lines.at(-1);
    if (previous && context.measureText(previous + ' ' + word).width <= maxWidth) {
      lines[lines.length - 1] = previous + ' ' + word;
    } else {
      lines.push(word);
    }
  }
  return lines.length > 5 ? [...lines.slice(0, 4), lines[4] + '…'] : lines;
}

function drawTile(key, name, category, details, accent) {
  const existing = tiles.get(key);
  if (existing) return existing;
  if (!globalThis.document) return 'assets/card-back.jpg';
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const context = canvas.getContext('2d');
  if (!context) return 'assets/card-back.jpg';
  context.fillStyle = '#101e29';
  context.fillRect(0, 0, WIDTH, HEIGHT);
  context.fillStyle = accent;
  context.fillRect(0, 0, WIDTH, 8);
  context.fillRect(18, 79, 48, 3);
  context.fillStyle = '#edf6fb';
  context.font = '600 13px system-ui, sans-serif';
  context.fillText(category, 18, 54, WIDTH - 36);
  context.font = '700 25px system-ui, sans-serif';
  const lines = wrappedName(context, name, WIDTH - 36);
  lines.forEach((line, index) => context.fillText(line, 18, 119 + index * 30, WIDTH - 36));
  context.fillStyle = '#192d3d';
  context.fillRect(0, HEIGHT - 58, WIDTH, 58);
  context.fillStyle = '#dae7f0';
  context.font = '600 15px system-ui, sans-serif';
  context.fillText(details, 18, HEIGHT - 25, WIDTH - 36);
  const url = canvas.toDataURL('image/jpeg', 0.8);
  if (tiles.size >= MAX_TILES) tiles.delete(tiles.keys().next().value);
  tiles.set(key, url);
  return url;
}

export function cardArtSrc(id) {
  const card = cards.get(Number(id));
  if (!card) return id == null ? 'assets/card-back.jpg' : `assets/cards/${id}.jpg`;
  const type = Number(card.data?.type) || 0;
  const monster = Boolean(type & 1);
  const stats = [card.atk ?? card.data?.attack, card.defense ?? card.data?.defense].map(n => n < 0 || n == null ? '?' : n);
  const details = monster ? (type & 0x4000000 ? `ATK ${stats[0]} · LINK ${card.level}` : `ATK ${stats[0]} · DEF ${stats[1]}`) : card.race || '';
  return drawTile(`card:${id}`, card.name, card.type || 'Card', details, type & 2 ? '#69bfab' : type & 4 ? '#d392bf' : '#f3bd7b');
}

export function packArtSrc(pack) {
  const id = typeof pack === 'object' ? pack?.id : pack;
  const box = packs.get(id) || (typeof pack === 'object' && pack?.catalog_pool ? pack : null);
  if (!box || box.bundled_cover) return id == null ? 'assets/card-back.jpg' : `assets/packs/${id}.jpg`;
  return drawTile(`pack:${id}`, box.name, 'Booster', box.date || '', '#91c7eb');
}
