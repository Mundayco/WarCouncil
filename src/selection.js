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
    return !!composition && ROLES.every(role => Number.isInteger(composition[role]) && composition[role] >= 1) &&
      ROLES.reduce((sum, role) => sum + composition[role], 0) === raid.size;
  }

  // In a raid, a character may fulfil the role assigned to them, not just their main spec.
  // Old saved raids have no assignedRoles and continue to use main spec automatically.
  function assignedRole(member, raid) {
    return (raid?.assignedRoles && raid.assignedRoles[member.name]) || member.role;
  }

  function countByRole(names, members, assignedRoles = {}) {
    const counts = { TANK: 0, HEALER: 0, DPS: 0 };
    const namesSet = new Set(names);
    for (const member of members) {
      if (!namesSet.has(member.name)) continue;
      const role = assignedRoles[member.name] || member.role;
      if (ROLES.includes(role)) counts[role]++;
    }
    return counts;
  }

  function attendanceCount(raids, name) {
    return Object.values(raids || {}).filter(raid => raid.completed && Array.isArray(raid.attended) && raid.attended.includes(name)).length;
  }

  // Date (archive key, YYYY-MM-DD) of the last completed raid the character attended; '' if never.
  function lastRaidDate(raids, name) {
    let last = '';
    for (const [day, raid] of Object.entries(raids || {})) {
      if (raid && raid.completed && Array.isArray(raid.attended) && raid.attended.includes(name) && day > last) last = day;
    }
    return last;
  }

  const classKey = member => typeof member.className === 'string' && member.className.trim() ? member.className.trim().toLowerCase() : null;

  // DPS order without roster context: points, then whoever raided longest ago
  // (never raided first), then fewer raids overall, then name. Used for reserves and the leaderboard.
  function compareDps(a, b, raids) {
    return b.priority - a.priority ||
      lastRaidDate(raids, a.name).localeCompare(lastRaidDate(raids, b.name)) ||
      attendanceCount(raids, a.name) - attendanceCount(raids, b.name) ||
      a.name.localeCompare(b.name, 'it');
  }

  // Fills the DPS slots one at a time. Points always decide first; with equal points
  // the class less represented in the roster so far wins (support players included),
  // then the usual rotation order. Characters without a known class never count as duplicates.
  function pickDps(candidates, slots, raids, alreadySelected) {
    const classCounts = new Map();
    const addClass = member => {
      const key = classKey(member);
      if (key) classCounts.set(key, (classCounts.get(key) || 0) + 1);
    };
    alreadySelected.forEach(addClass);
    const sameClass = member => classCounts.get(classKey(member)) || 0;
    const pool = [...candidates];
    const picked = [];
    while (picked.length < slots && pool.length) {
      pool.sort((a, b) => b.priority - a.priority || sameClass(a) - sameClass(b) || compareDps(a, b, raids));
      const next = pool.shift();
      picked.push(next);
      addClass(next);
    }
    return picked;
  }

  function rankedMain(a, b) {
    return Number(!!b.fixed) - Number(!!a.fixed) || b.priority - a.priority || a.name.localeCompare(b.name, 'it');
  }

  // Maximum-cardinality, minimum-cost assignment of Tank / Healer slots.
  // Main specs always win where possible; Off Specs enter ONLY if they help cover
  // a support-role shortage. The matching can reassign a surplus main-support to
  // their Off Spec when this is necessary to fill both roles without duplicates.
  function assignSupport(members, raid, targets) {
    const available = new Set(raid.available || []);
    const candidates = members.filter(member => available.has(member.name) && (
      member.role === 'TANK' || member.role === 'HEALER' ||
      member.offSpec === 'TANK' || member.offSpec === 'HEALER'
    )).sort((a, b) => a.name.localeCompare(b.name, 'it'));
    const count = candidates.length, src = 0, tankNode = count + 1, healNode = count + 2, sink = count + 3;
    const graph = Array.from({ length: sink + 1 }, () => []);
    function add(from, to, capacity, cost) {
      const a = { to, cap: capacity, cost, reverse: graph[to].length };
      const b = { to: from, cap: 0, cost: -cost, reverse: graph[from].length };
      graph[from].push(a);
      graph[to].push(b);
      return a;
    }
    add(tankNode, sink, targets.TANK, 0);
    add(healNode, sink, targets.HEALER, 0);
    const edges = [];
    for (let i = 0; i < count; i++) {
      const member = candidates[i], node = i + 1;
      add(src, node, 1, 0);
      for (const [role, destination] of [['TANK', tankNode], ['HEALER', healNode]]) {
        const main = member.role === role;
        if (!main && member.offSpec !== role) continue;
        // Main Tank / Healer before substitutes; fixed mains before non-fixed.
        const cost = main ? (member.fixed ? 0 : 5000) + (999 - member.priority) * 2 + i
          : 20000 + (999 - member.priority) * 2 + i;
        edges.push({ member, role, edge: add(node, destination, 1, cost) });
      }
    }
    // Bellman-Ford handles residual reverse edges, allowing an optimal reassignment.
    while (true) {
      const distance = Array(graph.length).fill(Infinity);
      const predecessor = Array(graph.length).fill(null);
      distance[src] = 0;
      for (let pass = 0; pass < graph.length - 1; pass++) {
        let changed = false;
        for (let from = 0; from < graph.length; from++) {
          if (!Number.isFinite(distance[from])) continue;
          for (let index = 0; index < graph[from].length; index++) {
            const edge = graph[from][index];
            if (edge.cap <= 0 || distance[from] + edge.cost >= distance[edge.to]) continue;
            distance[edge.to] = distance[from] + edge.cost;
            predecessor[edge.to] = { from, index };
            changed = true;
          }
        }
        if (!changed) break;
      }
      if (!predecessor[sink]) break;
      let position = sink;
      while (position !== src) {
        const { from, index } = predecessor[position];
        const edge = graph[from][index];
        edge.cap--;
        graph[position][edge.reverse].cap++;
        position = from;
      }
    }
    const assignments = new Map();
    for (const { member, role, edge } of edges) if (edge.cap === 0) assignments.set(member.name, role);
    return assignments;
  }

  function propose(members, raid, raids) {
    if (!validComposition(raid)) return { selected: [], missing: null, assignedRoles: {} };
    const targets = compositionFor(raid);
    const support = assignSupport(members, raid, targets);
    const available = new Set(raid.available || []);
    const assignedRoles = Object.fromEntries(support);
    const selected = [];
    for (const role of ['TANK', 'HEALER']) {
      selected.push(...members.filter(member => support.get(member.name) === role)
        .sort((a, b) => (a.role === role ? 0 : 1) - (b.role === role ? 0 : 1) || rankedMain(a, b))
        .map(member => member.name));
    }
    const supportMembers = members.filter(member => support.has(member.name));
    const dps = pickDps(members.filter(member => member.role === 'DPS' && available.has(member.name) && !support.has(member.name)),
      targets.DPS, raids, supportMembers);
    for (const member of dps) { selected.push(member.name); assignedRoles[member.name] = 'DPS'; }
    const counts = countByRole(selected, members, assignedRoles);
    const missing = Object.fromEntries(ROLES.map(role => [role, targets[role] - counts[role]]));
    return { selected, missing, assignedRoles };
  }

  function validRoster(members, raid) {
    if (!validComposition(raid)) return false;
    const selected = new Set(raid.selected || []);
    if (selected.size !== raid.size || selected.size !== raid.selected.length) return false;
    const available = new Set(raid.available || []);
    if ([...selected].some(name => !available.has(name))) return false;
    for (const name of selected) {
      const member = members.find(item => item.name === name);
      if (!member) return false;
      const role = assignedRole(member, raid);
      if (!ROLES.includes(role)) return false;
      if (role !== member.role && (member.offSpec !== role || role === 'DPS')) return false;
    }
    const counts = countByRole(raid.selected, members, raid.assignedRoles);
    const targets = compositionFor(raid);
    return ROLES.every(role => counts[role] === targets[role]);
  }

  function scoreCompletedRaid(members, raid) {
    const attended = new Set(raid.attended || []);
    const available = new Set(raid.available || []);
    const originallySelected = new Set(raid.selected || []);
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

  return { ROLES, FORMATS, compositionFor, validComposition, countByRole, assignedRole, propose, validRoster, scoreCompletedRaid,
    lastRaidDate, compareDps };
});
