const test = require('node:test');
const assert = require('node:assert/strict');
const { removeMember, historicalMember } = require('../src/member-management.js');
const member = (name, role) => ({ name, role, fixed: role !== 'DPS', priority: 0 });

test('la cancellazione rimuove membro e riferimenti da bozze e disponibilità', () => {
  const state = {
    members: [member('A', 'TANK'), member('B', 'DPS')],
    raids: {
      '2026-12-15': { available: ['A', 'B'], selected: ['A'], attended: [], proposed: true, confirmed: false, completed: false },
      '2026-12-16': { available: ['B'], selected: [], proposed: false, confirmed: false, completed: false },
    },
  };
  assert.deepEqual(removeMember(state, 'A'), { ok: true });
  assert.deepEqual(state.members.map(m => m.name), ['B']);
  assert.deepEqual(state.raids['2026-12-15'].available, ['B']);
  assert.deepEqual(state.raids['2026-12-15'].selected, []);
  assert.equal(state.raids['2026-12-15'].proposed, false);
});

test('raid confermato non concluso blocca la cancellazione senza modificare lo stato', () => {
  const state = {
    members: [member('A', 'HEALER')],
    raids: { '2026-12-15': { available: ['A'], selected: ['A'], confirmed: true, completed: false, attended: ['A'] } },
  };
  const before = JSON.stringify(state);
  assert.deepEqual(removeMember(state, 'A'), { ok: false, reason: 'confirmed', blockedDates: ['2026-12-15'] });
  assert.equal(JSON.stringify(state), before);
});

test('raid concluso mantiene il nome e il ruolo anche dopo la cancellazione dalla gilda', () => {
  const state = {
    members: [member('A', 'TANK'), member('B', 'DPS')],
    raids: { '2026-12-10': { available: ['A','B'], selected: ['A','B'], attended: ['A','B'], confirmed: true, completed: true } },
  };
  assert.equal(removeMember(state, 'A').ok, true);
  assert.deepEqual(state.raids['2026-12-10'].selected, ['A','B']);
  assert.deepEqual(state.raids['2026-12-10'].attended, ['A','B']);
  assert.equal(historicalMember(state, state.raids['2026-12-10'], 'A').role, 'TANK');
});

test('non si può rimuovere un membro inesistente e nulla cambia', () => {
  const state = { members: [member('B','DPS')], raids: {} };
  assert.deepEqual(removeMember(state,'A'), { ok: false, reason: 'not-found' });
  assert.equal(state.members.length, 1);
});

test('i raid conclusi restano immutati quando non riguardano il membro rimosso', () => {
  const state = {members:[member('A','DPS'),member('B','DPS')],raids:{x:{selected:['B'], attended:['B'], completed:true}}};
  removeMember(state,'A');
  assert.equal(state.raids.x.memberRoles, undefined);
});

test('la rinomina conserva il vecchio nome come alias per le importazioni', () => {
  const { renameMember } = require('../src/member-management.js');
  const state = { members: [{ name: 'Thrallgod', role: 'TANK', offSpec: null, fixed: false, priority: 0 }], raids: {} };
  assert.equal(renameMember(state, 'Thrallgod', 'Thrall').ok, true);
  assert.deepEqual(state.members[0].aliases, ['Thrallgod']);
  // Changing only the case is not a new identity.
  assert.equal(renameMember(state, 'Thrall', 'THRALL').ok, true);
  assert.deepEqual(state.members[0].aliases, ['Thrallgod']);
  // Renaming back removes the alias that matches the current name.
  assert.equal(renameMember(state, 'THRALL', 'Thrallgod').ok, true);
  assert.deepEqual(state.members[0].aliases, ['THRALL']);
});
