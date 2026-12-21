/* Merges Guilds of WoW events and RSVPs into the roster archive. Pure function, no I/O. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.WarCouncilCalendarImport = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  const ATTENDING = 1;
  const VALID_STATUSES = new Set([0, 1, 2]);
  const MAX_EVENTS = 200;
  const MAX_INVITES = 300;

  const keyOf = name => name.toLocaleLowerCase('it');
  const isDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(Date.parse(value + 'T12:00:00Z')) && new Date(value + 'T12:00:00Z').toISOString().slice(0, 10) === value;
  // WoW character names cannot contain "-": anything after it is the realm.
  const cleanName = value => typeof value === 'string' ? value.split('-')[0].trim() : '';
  const sameSet = (a, b) => a.length === b.length && a.every(item => b.includes(item));

  // Case-insensitive lookup of existing characters, including names they had before a rename.
  function memberIndex(members) {
    const index = new Map();
    for (const member of members) {
      for (const alias of Array.isArray(member.aliases) ? member.aliases : []) {
        if (typeof alias === 'string' && alias.trim()) index.set(keyOf(alias.trim()), member.name);
      }
    }
    // Current names always win over old aliases.
    for (const member of members) index.set(keyOf(member.name), member.name);
    return index;
  }

  function sizeFromTitle(title) {
    const match = String(title).match(/(?:^|\D)(10|20|40)(?:\D|$)/);
    return match ? Number(match[1]) : 20;
  }

  function newRaid(title) {
    return { size: sizeFromTitle(title), composition: null, available: [], selected: [], proposed: false,
      confirmed: false, completed: false, attended: [], assignedRoles: {} };
  }

  function mergeCalendar(original, exportData, today) {
    if (!original || !Array.isArray(original.members) || !original.raids || typeof original.raids !== 'object' || Array.isArray(original.raids)) {
      throw new Error('Archivio roster non valido.');
    }
    if (!exportData || exportData.version !== 1 || !Array.isArray(exportData.events) || exportData.events.length > MAX_EVENTS) {
      throw new Error('Formato calendario non valido.');
    }
    const state = JSON.parse(JSON.stringify(original));
    const report = { changed: false, newMembers: 0, newRaids: 0, updatedRaids: 0, unchanged: 0,
      skippedConfirmed: 0, skippedIncomplete: 0, skippedMultiple: 0, skippedInvalid: 0, dates: [] };

    const groups = new Map();
    for (const event of exportData.events) {
      if (!event || !isDate(event.date) || event.date < today || typeof event.title !== 'string' || typeof event.id !== 'string' ||
        !Array.isArray(event.invites) || event.invites.length > MAX_INVITES) { report.skippedInvalid++; continue; }
      if (!event.complete) { report.skippedIncomplete++; continue; }
      if (!groups.has(event.date)) groups.set(event.date, []);
      groups.get(event.date).push(event);
    }

    const index = memberIndex(state.members);
    for (const [date, events] of groups) {
      if (events.length !== 1) { report.skippedMultiple += events.length; continue; }
      const event = events[0];
      const existing = state.raids[date];
      if (existing && (existing.confirmed || existing.completed)) { report.skippedConfirmed++; continue; }

      const seen = new Set();
      const invites = [];
      for (const invite of event.invites) {
        const name = cleanName(invite?.name);
        const status = Number(invite?.status);
        if (!name || name.length > 60 || !VALID_STATUSES.has(status) || seen.has(keyOf(name))) continue;
        seen.add(keyOf(name));
        invites.push({ name, status });
      }
      invites.sort((a, b) => a.name.localeCompare(b.name, 'it'));
      const fingerprint = JSON.stringify({ id: event.id, date, title: event.title, time: event.time, invites });
      if (existing?.wowCalendar?.fingerprint === fingerprint) { report.unchanged++; continue; }

      // New GoW characters join the guild as provisional DPS; known ones keep their exact spelling.
      for (const { name } of invites) {
        if (index.has(keyOf(name))) continue;
        state.members.push({ name, role: 'DPS', offSpec: null, fixed: false, priority: 0, provisional: true });
        index.set(keyOf(name), name);
        report.newMembers++;
      }
      const available = invites.filter(invite => invite.status === ATTENDING).map(invite => index.get(keyOf(invite.name)));

      const raid = existing || newRaid(event.title);
      // Keep a draft roster if the RSVP change does not alter who is available.
      if (!existing || !sameSet(raid.available || [], available)) {
        raid.available = available;
        raid.selected = [];
        raid.assignedRoles = {};
        raid.proposed = false;
      }
      raid.wowCalendar = { id: event.id, title: event.title, time: String(event.time || ''), fingerprint, invites };
      state.raids[date] = raid;
      if (existing) report.updatedRaids++;
      else report.newRaids++;
      report.dates.push(date);
      report.changed = true;
    }
    return { state, report };
  }

  const ROLES = ['TANK', 'HEALER', 'DPS'];
  const MAX_ROSTER = 1000;

  // Adds max-level GoW guild characters. Officer decisions win: a member already
  // reviewed (not provisional) keeps role, off spec and priority untouched. A
  // provisional member (created from an RSVP) takes the role GoW reports.
  function mergeRoster(original, rosterData) {
    if (!original || !Array.isArray(original.members) || !original.raids || typeof original.raids !== 'object' || Array.isArray(original.raids)) {
      throw new Error('Archivio roster non valido.');
    }
    if (!rosterData || rosterData.version !== 1 || !Array.isArray(rosterData.members) || rosterData.members.length > MAX_ROSTER) {
      throw new Error('Formato roster GoW non valido.');
    }
    const state = JSON.parse(JSON.stringify(original));
    const report = { changed: false, newMembers: 0, confirmedMembers: 0, itemLevels: 0, unchanged: 0, skippedInvalid: 0 };
    const index = memberIndex(state.members);
    for (const character of rosterData.members) {
      const name = cleanName(character?.name);
      if (!name || name.length > 60) { report.skippedInvalid++; continue; }
      const role = ROLES.includes(character.role) ? character.role : 'DPS';
      const itemLevel = Number.isInteger(character.itemLevel) && character.itemLevel > 0 && character.itemLevel < 1000 ? character.itemLevel : null;
      const className = typeof character.className === 'string' ? character.className.trim().slice(0, 30) : '';
      const classColor = typeof character.classColor === 'string' && /^#[0-9a-f]{6}$/i.test(character.classColor)
        ? character.classColor.toLowerCase() : null;
      const known = index.get(keyOf(name));
      if (!known) {
        const member = { name, role, offSpec: null, fixed: false, priority: 0 };
        if (itemLevel) member.itemLevel = itemLevel;
        if (className) member.className = className;
        if (classColor) member.classColor = classColor;
        state.members.push(member);
        index.set(keyOf(name), name);
        report.newMembers++;
        report.changed = true;
        continue;
      }
      const member = state.members.find(item => item.name === known);
      if (!member) { report.unchanged++; continue; }
      let touched = false;
      // Item level is GoW data, not an officer decision: always kept current.
      if (itemLevel && member.itemLevel !== itemLevel) {
        member.itemLevel = itemLevel;
        report.itemLevels++;
        touched = true;
      }
      // Same for the class, used to colour the player cards.
      if (className && member.className !== className) { member.className = className; touched = true; }
      if (classColor && member.classColor !== classColor) { member.classColor = classColor; touched = true; }
      if (member.provisional) {
        member.role = role;
        if (member.offSpec === role) member.offSpec = null;
        if (role === 'DPS') member.fixed = false;
        delete member.provisional;
        report.confirmedMembers++;
        touched = true;
      }
      if (touched) report.changed = true;
      else report.unchanged++;
    }
    return { state, report };
  }

  return { mergeCalendar, mergeRoster, sizeFromTitle };
});
