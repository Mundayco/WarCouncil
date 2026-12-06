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
