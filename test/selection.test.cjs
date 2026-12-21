const test = require('node:test');
const assert = require('node:assert/strict');
const s = require('../src/selection.js');

const member = (name, role, priority = 0, fixed = false) => ({ name, role, priority, fixed });

test('composizioni predefinite da 10 e 20', () => {
  assert.deepEqual(s.compositionFor({ size: 10 }), { TANK: 2, HEALER: 2, DPS: 6 });
  assert.deepEqual(s.compositionFor({ size: 20 }), { TANK: 2, HEALER: 4, DPS: 14 });
});

test('raid da 40 bloccato finché i numeri per ruolo non sono configurati', () => {
  assert.equal(s.validComposition({ size: 40, composition: null }), false);
  assert.equal(s.validComposition({ size: 40, composition: { TANK: 2, HEALER: 6, DPS: 31 } }), false);
  assert.equal(s.validComposition({ size: 40, composition: { TANK: 2, HEALER: 6, DPS: 32 } }), true);
});

test('i titolari Tank e Healer precedono le riserve anche con meno punti', () => {
  const roster = [member('tank riserva', 'TANK', 99), member('tank titolare', 'TANK', 0, true),
    member('tank titolare 2', 'TANK', 0, true), member('heal1', 'HEALER', 10, true),
    member('heal2', 'HEALER', 9, true), member('heal riserva', 'HEALER', 99),
    ...Array.from({ length: 7 }, (_, i) => member('dps' + i, 'DPS', i))];
  const raid = { size: 10, available: roster.map(m => m.name) };
  const result = s.propose(roster, raid, {});
  assert.deepEqual(result.selected.slice(0, 2), ['tank titolare', 'tank titolare 2']);
  assert.deepEqual(result.selected.slice(2, 4), ['heal1', 'heal2']);
  assert.equal(result.selected.includes('dps0'), false);
  assert.equal(result.selected.length, 10);
});

test('se manca un titolare viene usata una riserva dello stesso ruolo', () => {
  const roster = [member('t1', 'TANK', 0, true), member('t2', 'TANK', 0, true), member('tr', 'TANK'),
    member('h1', 'HEALER', 0, true), member('h2', 'HEALER', 0, true), ...Array.from({ length: 6 }, (_, i) => member('d' + i, 'DPS'))];
  const raid = { size: 10, available: roster.filter(m => m.name !== 't2').map(m => m.name) };
  assert.equal(s.propose(roster, raid, {}).selected.includes('tr'), true);
});

test('raid incompleto non è confermabile e non si sostituiscono ruoli mancanti', () => {
  const roster = [member('t1', 'TANK', 0, true), member('h1', 'HEALER', 0, true),
    ...Array.from({ length: 9 }, (_, i) => member('d' + i, 'DPS'))];
  const raid = { size: 10, available: roster.map(m => m.name), selected: [] };
  const result = s.propose(roster, raid, {});
  assert.equal(result.missing.TANK, 1);
  assert.equal(result.missing.HEALER, 1);
  assert.equal(result.selected.length, 8);
  raid.selected = result.selected;
  assert.equal(s.validRoster(roster, raid), false);
});

test('DPS pari punti ruotano grazie allo storico delle partecipazioni', () => {
  const roster = [member('t1', 'TANK', 0, true), member('t2', 'TANK', 0, true),
    member('h1', 'HEALER', 0, true), member('h2', 'HEALER', 0, true),
    ...Array.from({ length: 7 }, (_, i) => member('d' + i, 'DPS'))];
  const raid = { size: 10, available: roster.map(m => m.name) };
  const result = s.propose(roster, raid, { yesterday: { completed: true, attended: ['d0'] } });
  assert.equal(result.selected.includes('d0'), false);
});

test('alla conclusione solo DPS presenti perdono punti e i DPS esclusi ne guadagnano', () => {
  const roster = [member('tank', 'TANK', 1, true), member('heal', 'HEALER', 1, true),
    member('presente', 'DPS', 3), member('escluso', 'DPS', 2),
    member('assente', 'DPS', 2), member('no-show', 'DPS', 2)];
  const raid = { available: ['tank', 'heal', 'presente', 'escluso', 'no-show'],
    selected: ['tank', 'heal', 'presente', 'no-show'], attended: ['tank', 'heal', 'presente'] };
  const changes = s.scoreCompletedRaid(roster, raid);
  assert.deepEqual(changes.map(c => c.name), ['presente', 'escluso']);
  assert.deepEqual(roster.map(m => m.priority), [1, 1, 2, 3, 2, 2]);
});

// 10-player raid: 2 Tank + 2 Healer fixed, the DPS slots are what the tests below exercise.
const support = (tankClass = null) => [
  { ...member('t1', 'TANK', 0, true), className: tankClass || undefined }, member('t2', 'TANK', 0, true),
  member('h1', 'HEALER', 0, true), member('h2', 'HEALER', 0, true)];
const dpsOf = (roster, raids = {}) => {
  const raid = { size: 10, available: roster.map(m => m.name) };
  const result = s.propose(roster, raid, raids);
  return result.selected.filter(name => result.assignedRoles[name] === 'DPS');
};
const done = attended => ({ completed: true, attended });

test('DPS: a parità di punti entra chi ha raidato meno di recente, e chi non ha mai raidato prima di tutti', () => {
  const roster = [...support(), ...['recente', 'vecchio', 'mai', 'x1', 'x2', 'x3', 'x4'].map(n => member(n, 'DPS'))];
  const raids = { '2026-12-15': done(['recente', 'x1', 'x2', 'x3', 'x4']), '2026-12-01': done(['vecchio']) };
  const dps = dpsOf(roster, raids);
  assert.equal(dps.length, 6);
  assert.ok(dps.includes('mai'));
  assert.ok(dps.includes('vecchio'));
  // One of the five who raided on the 15th stays out; 'vecchio' (1 Dec) is preferred to them.
  assert.equal(['recente', 'x1', 'x2', 'x3', 'x4'].filter(n => dps.includes(n)).length, 4);
});

test('DPS: l’ultimo raid conta più del numero totale di raid', () => {
  const roster = [...support(), ...Array.from({ length: 5 }, (_, i) => member('f' + i, 'DPS', 5)),
    member('tanti-ma-lontani', 'DPS'), member('pochi-ma-ieri', 'DPS')];
  const raids = { '2026-11-01': done(['tanti-ma-lontani']), '2026-11-08': done(['tanti-ma-lontani']), '2026-12-20': done(['pochi-ma-ieri']) };
  const dps = dpsOf(roster, raids);
  assert.ok(dps.includes('tanti-ma-lontani'));
  assert.ok(!dps.includes('pochi-ma-ieri'));
});

test('DPS: a parità di punti si preferisce la classe meno presente, contando anche Tank e Healer', () => {
  const cls = (name, className, priority = 0) => ({ ...member(name, 'DPS', priority), className });
  const roster = [...support('Warrior'),
    cls('a-hunter', 'Hunter'), cls('b-hunter', 'Hunter'), cls('c-hunter', 'Hunter'),
    cls('d-warrior', 'Warrior'), cls('e-mage', 'Mage'), cls('f-rogue', 'Rogue'), cls('g-warlock', 'Warlock'), cls('h-priest', 'Priest')];
  const dps = dpsOf(roster);
  // Six slots, seven classes-worth of candidates: one of each class first, the Warrior last (tank is a Warrior).
  assert.deepEqual([...dps].sort(), ['a-hunter', 'e-mage', 'f-rogue', 'g-warlock', 'h-priest', 'b-hunter'].sort());
  assert.ok(!dps.includes('d-warrior'));
});

test('DPS: i punti vincono sempre sulla varietà di classe', () => {
  const cls = (name, className, priority = 0) => ({ ...member(name, 'DPS', priority), className });
  const roster = [...support(), ...Array.from({ length: 6 }, (_, i) => cls('hunter' + i, 'Hunter', 3)), cls('mage', 'Mage', 2)];
  const dps = dpsOf(roster);
  assert.ok(!dps.includes('mage'));
  assert.equal(dps.length, 6);
});

test('ordine DPS per riserve e classifica: punti, ultimo raid, raid totali, nome', () => {
  const raids = { '2026-12-10': done(['b', 'c']), '2026-12-01': done(['c']) };
  const list = [member('b', 'DPS', 2), member('a', 'DPS', 2), member('z', 'DPS', 5), member('c', 'DPS', 2)];
  assert.deepEqual(list.sort((x, y) => s.compareDps(x, y, raids)).map(m => m.name), ['z', 'a', 'b', 'c']);
  assert.equal(s.lastRaidDate(raids, 'c'), '2026-12-10');
  assert.equal(s.lastRaidDate(raids, 'a'), '');
});
