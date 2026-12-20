'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {isRosterKey,purge} = require('../src/local-reset.js');
function storageFrom(data) {
  const entries = new Map(Object.entries(data));
  return {
    get length() { return entries.size; },
    key(index) { return [...entries.keys()][index]??null; },
    removeItem(key) { entries.delete(key); },
    getItem(key) { return entries.get(key)??null; }
  };
}
test('reset cancella solo dati roster, cache, pending e backup',()=>{
  const storage = storageFrom({
    'warcouncil-rosters-v1':'old-members',
    'warcouncil-cloud-cache-uuid':'old-cloud-cache',
    'warcouncil-cloud-pending-uuid':'unsent-edits',
    'warcouncil-backup-uuid-1':'backup',
    'warcouncil-cloud-config-v1':'public-supabase-config',
    'random-other-app':'unrelated'
  });
  assert.equal(purge(storage).length,4);
  assert.equal(storage.getItem('warcouncil-cloud-config-v1'),'public-supabase-config');
  assert.equal(storage.getItem('random-other-app'),'unrelated');
  assert.equal(storage.getItem('warcouncil-rosters-v1'),null);
  assert.equal(storage.getItem('warcouncil-cloud-pending-uuid'),null);
});
test('non elimina le credenziali pubbliche/configurazioni',()=>{
  assert.equal(isRosterKey('warcouncil-cloud-config-v1'),false);
  assert.equal(isRosterKey('warcouncil-rosters-v1'),true);
  assert.equal(isRosterKey('warcouncil-cloud-cache-xyz'),true);
});
