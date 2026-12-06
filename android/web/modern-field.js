const LINK = 0x4000000;
const PENDULUM = 0x1000000;
const XYZ = 0x800000;
const SYNCHRO = 0x2000;

// Sequences 5 and 6 are numbered from each duelist's side. Each physical zone has two addresses.
export function sharedExtraZones(players, monsterLocation, legalPlaces, selectedPlaces) {
 return [5, 6].map(sequence => {
  const mirror = 11 - sequence;
  const own = players[0].monsters[sequence];
  const enemy = players[1].monsters[mirror];
  const matches = place => place.location === monsterLocation && (
   place.player === 0 && place.sequence === sequence || place.player === 1 && place.sequence === mirror
  );
  const owner = own ? 0 : enemy ? 1 : null;
  const placement = selectedPlaces.find(matches) ||
   legalPlaces.find(place => place.player === owner && matches(place)) || legalPlaces.find(matches);
  const player = owner ?? placement?.player ?? 0;
  return {
   card: own || enemy, player, sequence: player ? mirror : sequence,
   column: sequence === 5 ? 4 : 6, placement,
  };
 });
}

export function pendulumZoneLabel(rules, sequence) {
 if (rules === 3) {
  if (sequence === 6) return 'Left Pendulum Zone';
  if (sequence === 7) return 'Right Pendulum Zone';
 } else if (rules >= 4) {
  if (sequence === 0) return 'Left Pendulum Zone';
  if (sequence === 4) return 'Right Pendulum Zone';
 }
 return '';
}

export function duelBoardLayout(snapshot, locations, legalPlaces = [], selectedPlaces = []) {
 const {MZONE, SZONE} = locations;
 const extraZones = snapshot.rules >= 4;
 const ownMonsterRow = extraZones ? 5 : 4;
 const ownSpellRow = ownMonsterRow + 1;
 const slots = [];
 const pile = (player, kind, column, row) => slots.push({player, kind, column, row});
 const zone = (player, location, sequence, column, row) => {
  const card = snapshot.players[player][location === MZONE ? 'monsters' : 'spells'][sequence];
  const help = location === SZONE ? pendulumZoneLabel(snapshot.rules, sequence) : '';
  const label = help ? (snapshot.rules === 3 ? 'Pendulum' : 'P') : location === SZONE && sequence === 5 ? 'Field' : '';
  const placement = legalPlaces.find(p => p.player === player && p.location === location && p.sequence === sequence);
  slots.push({card, player, location, sequence, column, row, label, help, placement});
 };
 pile(1, 'deck', 2, 1);
 pile(1, 'extra', 8, 1);
 pile(1, 'grave', 2, 2);
 pile(1, 'banished', 1, 2);
 zone(1, SZONE, 5, 8, 2);
 const compact = snapshot.speed || snapshot.rush;
 for (let i = 0; i < (compact ? 3 : 5); i++) {
  const offset = compact ? 1 : 0;
  const sequence = i + offset;
  zone(1, SZONE, sequence, 7 - sequence, 1);
  zone(1, MZONE, sequence, 7 - sequence, 2);
  zone(0, MZONE, sequence, sequence + 3, ownMonsterRow);
  zone(0, SZONE, sequence, sequence + 3, ownSpellRow);
 }
 if (snapshot.rules === 3) {
  zone(1, SZONE, 6, 9, 1);
  zone(1, SZONE, 7, 1, 1);
  zone(0, SZONE, 6, 1, ownSpellRow);
  zone(0, SZONE, 7, 9, ownSpellRow);
 }
 if (extraZones) {
  const shared = sharedExtraZones(snapshot.players, MZONE, legalPlaces, selectedPlaces);
  for (const slot of shared) slots.push({...slot, location: MZONE, row: 3, label: 'Extra', help: 'Extra Monster Zone'});
 }
 zone(0, SZONE, 5, 2, ownMonsterRow);
 pile(0, 'extra', 2, ownSpellRow);
 pile(0, 'grave', 8, ownMonsterRow);
 pile(0, 'banished', 9, ownMonsterRow);
 pile(0, 'deck', 8, ownSpellRow);
 const chain = snapshot.rules === 3 ? {column: 1, row: ownMonsterRow} : {column: 9, row: ownSpellRow};
 return {extraZones, slots, chain};
}

const arrowDirections = [
 [0x40, '↖', 'top left'], [0x80, '↑', 'top'], [0x100, '↗', 'top right'],
 [0x20, '→', 'right'], [0x4, '↘', 'bottom right'], [0x2, '↓', 'bottom'],
 [0x1, '↙', 'bottom left'], [0x8, '←', 'left'],
];

export function linkArrows(marker, reversed = false) {
 return arrowDirections.flatMap(([bit, arrow, label], index) => {
  if (!(marker & bit)) return [];
  if (!reversed) return [{arrow, label}];
  const [, reversedArrow, reversedLabel] = arrowDirections[(index + 4) % arrowDirections.length];
  return [{arrow: reversedArrow, label: reversedLabel}];
 });
}

export function modernMonsterFacts(card, live = null) {
 const data = card?.data || {};
 const type = live?.type || data.type || 0;
 const isLink = !!(type & LINK);
 const isXyz = !!(type & XYZ);
 const isPendulum = !!(type & PENDULUM);
 return {
  isLink, isXyz, isPendulum,
  kind: isLink ? 'Link' : isXyz ? 'Xyz' : type & SYNCHRO ? 'Synchro' : '',
  rating: isLink ? live?.link?.rating || card?.linkval || data.level || 0 : null,
  marker: isLink ? live?.link?.marker || data.link_marker || (data.defense > 0 ? data.defense : 0) : 0,
  rank: isXyz ? live?.rank ?? card?.rank ?? card?.level ?? data.level : null,
  leftScale: isPendulum ? live?.leftScale ?? data.lscale ?? card?.scale : null,
  rightScale: isPendulum ? live?.rightScale ?? data.rscale ?? card?.scale : null,
  materials: isXyz ? live?.overlayCards || [] : [],
 };
}

export function fieldMonsterBadge(facts, player, monsterZone) {
 if (!facts) return null;
 if (facts.isLink && monsterZone) {
  const arrows = linkArrows(facts.marker, player === 1);
  const label = `Link ${facts.rating}${arrows.length ? ', arrows ' + arrows.map(x => x.label).join(', ') : ''}`;
  return {label, text: `L${facts.rating} ${arrows.map(x => x.arrow).join('')}`};
 }
 if (facts.isXyz && monsterZone) {
  return {label: `Rank ${facts.rank}, ${facts.materials.length} materials`, text: `R${facts.rank} · ${facts.materials.length}`};
 }
 if (facts.isPendulum && !monsterZone && facts.leftScale != null) {
  const text = facts.leftScale === facts.rightScale ? String(facts.leftScale) : `${facts.leftScale}/${facts.rightScale}`;
  return {label: `Pendulum scales ${facts.leftScale} and ${facts.rightScale}`, text};
 }
 return null;
}
