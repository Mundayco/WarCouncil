(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.WarCouncilMembers = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  // Remove a guild member without altering the immutable record of completed raids.
  // Pending confirmed raids must be reopened before a person on their availability
  // list can be removed, otherwise the confirmed attendance would silently change.
  function removeMember(state, name) {
    const member = state.members.find(item => item.name === name);
    if (!member) return { ok: false, reason: 'not-found' };

    const blockedDates = Object.entries(state.raids)
      .filter(([, raid]) => raid.confirmed && !raid.completed &&
        ['available', 'selected', 'attended'].some(key => Array.isArray(raid[key]) && raid[key].includes(name)))
      .map(([date]) => date);
    if (blockedDates.length) return { ok: false, reason: 'confirmed', blockedDates };

    for (const raid of Object.values(state.raids)) {
      if (raid.completed) {
        // Historical participation names remain in the raid data. Remember roles
        // for deleted characters so old role compositions stay visible.
        const names = new Set([...(raid.selected || []), ...(raid.attended || [])]);
        if (names.has(name)) {
          raid.memberRoles ??= {};
          for (const item of state.members) {
            if (names.has(item.name) && !raid.memberRoles[item.name]) raid.memberRoles[item.name] = item.role;
          }
        }
        continue;
      }
      if (raid.confirmed) continue;
      for (const key of ['available', 'selected', 'attended']) {
        if (Array.isArray(raid[key])) raid[key] = raid[key].filter(item => item !== name);
      }
      if (raid.assignedRoles) delete raid.assignedRoles[name];
      // A partially empty draft can still be manually completed with a reserve;
      // confirmation stays disabled until the composition becomes valid.
      if (raid.proposed && raid.selected.length === 0) raid.proposed = false;
    }
    state.members = state.members.filter(item => item.name !== name);
    return { ok: true };
  }

  function historicalMember(state, raid, name) {
    return state.members.find(member => member.name === name) ||
      (raid.memberRoles && raid.memberRoles[name]
        ? { name, role: raid.memberRoles[name], fixed: false, priority: 0 }
        : null);
  }

  // Rename an existing character everywhere, including historical raids and
  // legacy score records. Validate before mutating to avoid partial changes.
  function renameMember(state, oldName, requestedName) {
    const member = state.members.find(item => item.name === oldName);
    if (!member) return { ok: false, reason: 'not-found' };
    const name = String(requestedName ?? '').trim();
    if (!name || name.length > 60) return { ok: false, reason: 'invalid-name' };
    if (state.members.some(item => item !== member && item.name.toLocaleLowerCase('it') === name.toLocaleLowerCase('it'))) {
      return { ok: false, reason: 'duplicate' };
    }
    if (name === oldName) return { ok: true, unchanged: true, name };
    // Do not merge an existing historical player identity into this character.
    if (Object.values(state.raids).some(raid => ['available', 'selected', 'attended'].some(key =>
      Array.isArray(raid[key]) && raid[key].some(value => value === name && value !== oldName)))) {
      return { ok: false, reason: 'historical-duplicate' };
    }
    // Remember the previous spelling so calendar imports (Guilds of WoW) keep
    // matching this character instead of re-creating the old name.
    const fold = value => value.toLocaleLowerCase('it');
    const aliases = (Array.isArray(member.aliases) ? member.aliases : []).filter(alias => fold(alias) !== fold(name));
    if (fold(oldName) !== fold(name) && !aliases.some(alias => fold(alias) === fold(oldName))) aliases.push(oldName);
    if (aliases.length) member.aliases = aliases.slice(-10);
    else delete member.aliases;
    member.name = name;
    for (const raid of Object.values(state.raids)) {
      for (const key of ['available', 'selected', 'attended']) {
        if (Array.isArray(raid[key])) raid[key] = raid[key].map(value => value === oldName ? name : value);
      }
      for (const key of ['memberRoles', 'assignedRoles']) {
        const map = raid[key];
        if (map && Object.hasOwn(map, oldName)) {
          map[name] = map[oldName];
          delete map[oldName];
        }
      }
      if (Array.isArray(raid.scoreChanges)) {
        for (const entry of raid.scoreChanges) if (entry.name === oldName) entry.name = name;
      }
    }
    return { ok: true, name };
  }

  return { removeMember, renameMember, historicalMember };
});
