(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.WarCouncilSelection = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  const ROLES = ['TANK', 'HEALER', 'DPS'];
  const FORMATS = {
    10: { TANK: 2, HEALER: 2, DPS: 6 },
    20: { TANK: 2, HEALER: 4, DPS: 14 },
  };

  function compositionFor(raid) {
    if (FORMATS[raid.size]) return { ...FORMATS[raid.size] };
    return raid.size === 40 ? raid.composition : null;
  }

  function validComposition(raid) {
    const composition = compositionFor(raid);
    return !!composition && ROLES.every(role => Number.isInteger(composition[role]) && composition[role] >= 0) &&
      composition.TANK >= 1 && composition.HEALER >= 1 && composition.DPS >= 1 &&
      ROLES.reduce((sum, role) => sum + composition[role], 0) === raid.size;
  }

  function countByRole(names, members) {
    const namesSet = new Set(names);
    const result = { TANK: 0, HEALER: 0, DPS: 0 };
    for (const member of members) if (namesSet.has(member.name) && ROLES.includes(member.role)) result[member.role]++;
    return result;
  }

  function attendanceCount(raids, name) {
    return Object.values(raids).filter(raid => raid.completed && Array.isArray(raid.attended) && raid.attended.includes(name)).length;
  }

  function propose(members, raid, raids) {
    if (!validComposition(raid)) return { selected: [], missing: null };
    const targets = compositionFor(raid);
    const available = new Set(raid.available);
    const selected = [];
    const missing = {};
    for (const role of ROLES) {
      const candidates = members.filter(member => member.role === role && available.has(member.name));
      candidates.sort((a, b) => {
        if (role !== 'DPS' && !!a.fixed !== !!b.fixed) return a.fixed ? -1 : 1;
        if (b.priority !== a.priority) return b.priority - a.priority;
        if (role === 'DPS') {
          const countDiff = attendanceCount(raids, a.name) - attendanceCount(raids, b.name);
          if (countDiff) return countDiff;
        }
        return a.name.localeCompare(b.name, 'it');
      });
      const chosen = candidates.slice(0, targets[role]);
      selected.push(...chosen.map(member => member.name));
      missing[role] = targets[role] - chosen.length;
    }
    return { selected, missing };
  }

  function validRoster(members, raid) {
    if (!validComposition(raid)) return false;
    const selected = new Set(raid.selected);
    if (selected.size !== raid.size || selected.size !== raid.selected.length) return false;
    const available = new Set(raid.available);
    if ([...selected].some(name => !available.has(name) || !members.some(member => member.name === name))) return false;
    const counts = countByRole(raid.selected, members);
    const targets = compositionFor(raid);
    return ROLES.every(role => counts[role] === targets[role]);
  }

  function scoreCompletedRaid(members, raid) {
    const attended = new Set(raid.attended || []);
    const available = new Set(raid.available);
    const originallySelected = new Set(raid.selected);
    const changes = [];
    for (const member of members) {
      if (member.role !== 'DPS') continue;
      let delta = 0;
      if (attended.has(member.name)) delta = -1;
      else if (available.has(member.name) && !originallySelected.has(member.name)) delta = 1;
      if (!delta) continue;
      const before = member.priority;
      member.priority = Math.max(0, Math.min(999, before + delta));
      if (member.priority !== before) changes.push({ name: member.name, before, after: member.priority });
    }
    return changes;
  }

  return { ROLES, FORMATS, compositionFor, validComposition, countByRole, propose, validRoster, scoreCompletedRaid };
});
