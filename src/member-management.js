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

  return { removeMember, historicalMember };
});
