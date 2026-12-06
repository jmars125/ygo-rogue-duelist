import assert from 'node:assert/strict';
import {DuelEngine, L, P} from './web/engine.js';
import {OcgDuelMode, OcgQueryFlags as Q} from './web/vendor/package/dist/index.js';

const pendulum = {
  code: 101, type: 0x1000011, race: 1, level: 4, attribute: 1, setcodes: [],
  attack: 1000, defense: 1000, lscale: 3, rscale: 8,
};
const link = {
  code: 102, type: 0x4000021, race: 1, level: 2, attribute: 1, setcodes: [],
  attack: 1000, defense: 10, link_marker: 0,
};
const engine = await new DuelEngine([]).init([{101: pendulum, 102: link}, {}]);
const core = engine.core;
assert.equal(link.link_marker, 10);
assert.equal(link.defense, 0);
const team = {startingLP: 8000, startingDrawCount: 0, drawCountPerTurn: 1};
const duel = core.createDuel({
  flags: OcgDuelMode.MODE_MR5, seed: [1n, 2n, 3n, 4n], team1: team, team2: team,
  cardReader: code => engine.data[code] || null,
  scriptReader: name => /^c10[12]\.lua$/.test(name)
    ? `function ${name.slice(0, -4)}.initial_effect(c) end` : null,
  errorHandler: (type, message) => { throw Error(message); },
});
try {
  for (const [sequence, code] of [101, 102].entries()) {
    core.duelNewCard(duel, {
      code, team: 0, duelist: 0, controller: 0, location: L.MZONE,
      sequence, position: P.FACEUP_ATTACK,
    });
  }
  const query = (sequence, flags) => core.duelQuery(duel, {controller: 0, location: L.MZONE, sequence, flags});
  const scales = query(0, Q.LSCALE | Q.RSCALE);
  assert.deepEqual(scales, {leftScale: 3, rightScale: 8});
  assert.deepEqual(query(1, Q.LINK).link, {rating: 2, marker: 10});
} finally {
  core.destroyDuel(duel);
}
console.log('PASS WASM preserves asymmetric Pendulum scales and legacy Link markers');
