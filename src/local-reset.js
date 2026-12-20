(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.WarCouncilLocalReset = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';
  // Never delete connection settings or credentials. Only roster data,
  // historical local snapshots, pending edits and backups are removed.
  function isRosterKey(key) {
    return key === 'warcouncil-rosters-v1' ||
      key.startsWith('warcouncil-cloud-cache-') ||
      key.startsWith('warcouncil-cloud-pending-') ||
      key.startsWith('warcouncil-backup-');
  }
  function purge(storage) {
    const keys = [];
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key && isRosterKey(key)) keys.push(key);
    }
    for (const key of keys) storage.removeItem(key);
    return keys;
  }
  return { isRosterKey, purge };
});
