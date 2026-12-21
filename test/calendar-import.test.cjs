'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { mergeCalendar, sizeFromTitle } = require('../src/calendar-import.js');

const baseState = () => ({ members: [{ name: 'Tank', role: 'TANK', offSpec: 'DPS', fixed: true, priority: 0 }], raids: {} });
const event = (date, id, invites, title = 'MC') => ({ date, id, title, time: '21:30', complete: true, invites });
const data = events => ({ version: 1, events });

test('solo gli RSVP Attending sono disponibili e i ruoli esistenti restano invariati', () => {
  const source = data([event('2026-12-21', '101', [
    { name: 'Tank', status: 1 }, { name: 'Healer', status: 1 }, { name: 'Maybe', status: 2 }, { name: 'Declined', status: 0 },
  ])]);
  const first = mergeCalendar(baseState(), source, '2026-12-20');
  assert.deepEqual(first.state.raids['2026-12-21'].available, ['Healer', 'Tank']);
  assert.equal(first.state.members.find(member => member.name === 'Tank').role, 'TANK');
  assert.equal(first.report.newMembers, 3);
  assert.ok(first.state.members.filter(member => member.name !== 'Tank').every(member => member.provisional && member.role === 'DPS'));
  assert.equal(mergeCalendar(first.state, source, '2026-12-20').report.changed, false);
});

test('i nomi GoW con maiuscole diverse o con il realm corrispondono al membro esistente', () => {
  const result = mergeCalendar(baseState(), data([event('2026-12-21', '1', [{ name: 'tank', status: 1 }, { name: 'TANK-Realm', status: 1 }])]), '2026-12-20');
  assert.equal(result.report.newMembers, 0);
  assert.equal(result.state.members.length, 1);
  assert.deepEqual(result.state.raids['2026-12-21'].available, ['Tank']);
});

test('un personaggio rinominato viene riconosciuto tramite il vecchio nome', () => {
  const state = { members: [{ name: 'Thrall', aliases: ['Thrallgod'], role: 'TANK', offSpec: null, fixed: false, priority: 0 }], raids: {} };
  const result = mergeCalendar(state, data([event('2026-12-21', '1', [{ name: 'Thrallgod', status: 1 }])]), '2026-12-20');
  assert.equal(result.report.newMembers, 0);
  assert.deepEqual(result.state.raids['2026-12-21'].available, ['Thrall']);
});

test('una bozza resta valida se cambia solo un RSVP non disponibile', () => {
  const state = baseState();
  state.raids['2026-12-21'] = { size: 10, available: ['Tank'], selected: ['Tank'], assignedRoles: { Tank: 'TANK' }, proposed: true, confirmed: false, completed: false };
  const result = mergeCalendar(state, data([event('2026-12-21', '1', [{ name: 'Tank', status: 1 }, { name: 'Other', status: 2 }])]), '2026-12-20');
  const raid = result.state.raids['2026-12-21'];
  assert.equal(raid.proposed, true);
  assert.deepEqual(raid.selected, ['Tank']);
  assert.equal(raid.size, 10);
  assert.equal(raid.wowCalendar.title, 'MC');
});

test('una nuova disponibilità invalida la bozza', () => {
  const state = baseState();
  state.raids['2026-12-21'] = { size: 10, available: ['Tank'], selected: ['Tank'], assignedRoles: {}, proposed: true, confirmed: false, completed: false };
  const result = mergeCalendar(state, data([event('2026-12-21', '1', [{ name: 'Tank', status: 1 }, { name: 'Other', status: 1 }])]), '2026-12-20');
  assert.equal(result.state.raids['2026-12-21'].proposed, false);
  assert.deepEqual(result.state.raids['2026-12-21'].selected, []);
});

test('raid confermati protetti, date con più eventi ignorate, eventi passati scartati', () => {
  const state = baseState();
  state.raids['2026-12-21'] = { confirmed: true, selected: ['Tank'], available: ['Tank'] };
  assert.deepEqual(mergeCalendar(state, data([event('2026-12-21', 'x', [])]), '2026-12-20').state, state);
  const duplicates = mergeCalendar(baseState(), data([event('2026-12-21', 'x', []), event('2026-12-21', 'y', [])]), '2026-12-20');
  assert.equal(duplicates.report.skippedMultiple, 2);
  assert.equal(mergeCalendar(baseState(), data([event('2026-12-19', 'p', [])]), '2026-12-20').report.skippedInvalid, 1);
});

test('il formato del nuovo raid si deduce dal titolo', () => {
  assert.equal(sizeFromTitle('Molten Core 10'), 10);
  assert.equal(sizeFromTitle('AQ40 full clear'), 40);
  assert.equal(sizeFromTitle('Blackwing Lair'), 20);
  assert.equal(sizeFromTitle('Raid 2026'), 20);
  const result = mergeCalendar(baseState(), data([event('2026-12-21', '1', [], 'Onyxia 40')]), '2026-12-20');
  assert.equal(result.state.raids['2026-12-21'].size, 40);
});

test('roster GoW: aggiunge i nuovi, aggiorna i provvisori, non tocca i membri già verificati', () => {
  const { mergeRoster } = require('../src/calendar-import.js');
  const start = { members: [
    { name: 'Tank', role: 'TANK', offSpec: 'DPS', fixed: true, priority: 3 },
    { name: 'healz', role: 'DPS', offSpec: 'HEALER', fixed: false, priority: 0, provisional: true },
  ], raids: {} };
  const roster = { version: 1, level: 60, total: 4, members: [
    { name: 'TANK', role: 'DPS' }, { name: 'Healz', role: 'HEALER' }, { name: 'Nuovo', role: 'TANK' }, { name: 'Boh', role: null },
  ] };
  const { state, report } = mergeRoster(start, roster);
  assert.deepEqual(report, { changed: true, newMembers: 2, confirmedMembers: 1, itemLevels: 0, unchanged: 1, skippedInvalid: 0 });
  assert.deepEqual(state.members.find(m => m.name === 'Tank'), start.members[0]);
  const healz = state.members.find(m => m.name === 'healz');
  assert.equal(healz.role, 'HEALER');
  assert.equal(healz.offSpec, null);
  assert.equal(healz.provisional, undefined);
  assert.equal(state.members.find(m => m.name === 'Nuovo').role, 'TANK');
  assert.equal(state.members.find(m => m.name === 'Boh').role, 'DPS');
  assert.equal(mergeRoster(state, roster).report.changed, false);
  assert.throws(() => mergeRoster(start, { version: 2, members: [] }), /non valido/);
});

test('roster GoW: l’item level si aggiorna anche per i membri verificati, senza toccare il ruolo', () => {
  const { mergeRoster } = require('../src/calendar-import.js');
  const start = { members: [{ name: 'Tank', role: 'TANK', offSpec: null, fixed: true, priority: 2, itemLevel: 58 }], raids: {} };
  const roster = ilvl => ({ version: 1, level: 60, total: 2, members: [{ name: 'Tank', role: 'DPS', itemLevel: ilvl }, { name: 'Nuovo', role: 'HEALER', itemLevel: 55 }] });
  const { state, report } = mergeRoster(start, roster(61));
  assert.equal(report.itemLevels, 1);
  assert.deepEqual(state.members[0], { ...start.members[0], itemLevel: 61 });
  assert.equal(state.members.find(m => m.name === 'Nuovo').itemLevel, 55);
  assert.equal(mergeRoster(state, roster(61)).report.changed, false);
  // A missing item level never erases the known one.
  assert.equal(mergeRoster(state, roster(null)).state.members[0].itemLevel, 61);
});

test('roster GoW: classe e colore si aggiornano per tutti, i colori non validi vengono scartati', () => {
  const { mergeRoster } = require('../src/calendar-import.js');
  const start = { members: [{ name: 'Tank', role: 'TANK', offSpec: null, fixed: true, priority: 2 }], raids: {} };
  const roster = { version: 1, level: 60, total: 2, members: [
    { name: 'Tank', role: 'DPS', className: 'Warrior', classColor: '#C69B6D' },
    { name: 'Nuovo', role: 'DPS', className: 'Mage', classColor: 'javascript:alert(1)' },
  ] };
  const { state, report } = mergeRoster(start, roster);
  assert.equal(report.changed, true);
  assert.deepEqual(state.members[0], { ...start.members[0], className: 'Warrior', classColor: '#c69b6d' });
  const nuovo = state.members.find(m => m.name === 'Nuovo');
  assert.equal(nuovo.className, 'Mage');
  assert.equal(nuovo.classColor, undefined);
  assert.equal(mergeRoster(state, roster).report.changed, false);
});
