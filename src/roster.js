'use strict';
const engine = window.WarCouncilSelection;
const storageKey = 'warcouncil-rosters-v1';
let stored;
try { stored = JSON.parse(localStorage.getItem(storageKey) || '{}'); } catch { stored = {}; }
const state = {
  members: Array.isArray(stored.members) ? stored.members.map(member => ({
    name: String(member.name),
    role: engine.ROLES.includes(member.role) ? member.role : 'DPS',
    fixed: !!member.fixed && (member.role === 'TANK' || member.role === 'HEALER'),
    priority: Number.isInteger(Number(member.priority)) ? Math.max(0, Math.min(999, Number(member.priority))) : 0,
  })) : [],
  raids: stored.raids && typeof stored.raids === 'object' ? stored.raids : {},
};

const $ = selector => document.querySelector(selector);
const memberForm = $('#member-form');
const memberError = $('#member-error');
const members = $('#members');
const date = $('#date');
const size = $('#size');
const compositionSummary = $('#composition-summary');
const compositionEditor = $('#composition-editor');
const targets = { TANK: $('#target-tank'), HEALER: $('#target-healer'), DPS: $('#target-dps') };
const availability = $('#availability');
const roster = $('#roster');
const status = $('#status');
const roleCounts = $('#role-counts');
const generate = $('#generate');
const confirm = $('#confirm');
const reopen = $('#reopen');
const complete = $('#complete');
const attendanceHelp = $('#attendance-help');

const now = new Date();
const localNow = new Date(now.getTime() - now.getTimezoneOffset() * 60_000);
date.value = localNow.toISOString().slice(0, 10);

function currentRaid() {
  if (!state.raids[date.value]) {
    state.raids[date.value] = { size: 20, composition: null, available: [], selected: [], proposed: false, confirmed: false, completed: false, attended: [] };
  }
  const raid = state.raids[date.value];
  // Compatibilità con i roster creati prima dell'introduzione dei ruoli.
  if (![10, 20, 40].includes(raid.size)) raid.size = [10, 20, 40].includes(raid.capacity) ? raid.capacity : 20;
  if (!Array.isArray(raid.available)) raid.available = [];
  if (!Array.isArray(raid.selected)) raid.selected = [];
  if (!Array.isArray(raid.attended)) raid.attended = [...raid.selected];
  if (!raid.composition && raid.size === 40) raid.composition = { TANK: null, HEALER: null, DPS: null };
  return raid;
}

function save() { localStorage.setItem(storageKey, JSON.stringify(state)); }

function labelForRole(role) { return ({ TANK: 'Tank', HEALER: 'Healer', DPS: 'DPS' })[role]; }

function inputCheckbox(name, checked, disabled, onChange, description) {
  const label = document.createElement('label');
  label.className = 'choice';
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.checked = checked;
  input.disabled = disabled;
  input.addEventListener('change', () => { onChange(input.checked); save(); renderRaid(); });
  label.append(input, document.createTextNode(name + (description ? ' · ' + description : '')));
  return label;
}

function selectInput(items, selected, onChange, ariaLabel) {
  const select = document.createElement('select');
  select.setAttribute('aria-label', ariaLabel);
  for (const [value, text] of items) {
    const opt = document.createElement('option');
    opt.value = value;
    opt.textContent = text;
    opt.selected = value === selected;
    select.append(opt);
  }
  select.addEventListener('change', () => { onChange(select.value); save(); renderMembers(); renderRaid(); });
  return select;
}

function renderMembers() {
  members.replaceChildren();
  for (const member of state.members) {
    const row = document.createElement('div');
    row.className = 'member';
    const name = document.createElement('strong');
    name.textContent = member.name;
    const role = selectInput(engine.ROLES.map(value => [value, labelForRole(value)]), member.role, value => {
      member.role = value;
      if (value === 'DPS') member.fixed = false;
      invalidateDrafts();
    }, 'Ruolo di ' + member.name);
    const fixedLabel = document.createElement('label');
    fixedLabel.className = 'inline-label';
    const fixed = document.createElement('input');
    fixed.type = 'checkbox';
    fixed.checked = member.fixed;
    fixed.disabled = member.role === 'DPS';
    fixed.addEventListener('change', () => { member.fixed = fixed.checked; save(); renderRaid(); });
    fixedLabel.append(fixed, document.createTextNode(' Titolare fisso'));
    const priorityLabel = document.createElement('label');
    priorityLabel.textContent = member.role === 'DPS' ? 'Punti ' : 'Precedenza ';
    const priority = document.createElement('input');
    priority.type = 'number';
    priority.min = '0';
    priority.max = '999';
    priority.required = true;
    priority.value = member.priority;
    priority.setAttribute('aria-label', 'Priorità di ' + member.name);
    priority.addEventListener('change', () => {
      if (priority.checkValidity()) { member.priority = priority.valueAsNumber; save(); }
      else { priority.reportValidity(); priority.value = member.priority; }
    });
    priorityLabel.append(priority);
    row.append(name, role, fixedLabel, priorityLabel);
    members.append(row);
  }
}

function invalidateDrafts() {
  for (const raid of Object.values(state.raids)) {
    if (raid.proposed && !raid.confirmed && !raid.completed) {
      raid.proposed = false;
      raid.selected = [];
    }
  }
}

function renderRaid() {
  availability.replaceChildren();
  roster.replaceChildren();
  if (!date.value) {
    status.textContent = 'Scegli una data per il raid.';
    generate.disabled = true;
    return;
  }
  const raid = currentRaid();
  size.value = String(raid.size);
  size.disabled = raid.confirmed || raid.completed;
  const composition = engine.compositionFor(raid);
  const valid = engine.validComposition(raid);
  compositionEditor.hidden = raid.size !== 40;
  for (const role of engine.ROLES) {
    targets[role].value = raid.size === 40 ? (raid.composition?.[role] ?? '') : composition[role];
    targets[role].disabled = raid.confirmed || raid.completed;
  }
  compositionSummary.textContent = valid
    ? `Composizione: ${composition.TANK} Tank · ${composition.HEALER} Healer · ${composition.DPS} DPS`
    : 'Raid da 40: configura Tank, Healer e DPS, per un totale di 40 posti.';
  generate.disabled = raid.confirmed || raid.completed || !valid || raid.available.length === 0;
  confirm.hidden = raid.confirmed || raid.completed;
  reopen.hidden = !raid.confirmed || raid.completed;
  complete.hidden = !raid.confirmed || raid.completed;
  attendanceHelp.hidden = !raid.confirmed || raid.completed;

  const availableSet = new Set(raid.available);
  const selectedSet = new Set(raid.selected);
  const selectedCounts = engine.countByRole(raid.selected, state.members);
  const availableCounts = engine.countByRole(raid.available, state.members);
  const noMembers = state.members.length === 0;
  if (noMembers) availability.textContent = 'Aggiungi almeno un membro per registrare le disponibilità.';
  for (const member of state.members) {
    availability.append(inputCheckbox(member.name, availableSet.has(member.name), raid.confirmed || raid.completed, checked => {
      if (checked && !raid.available.includes(member.name)) raid.available.push(member.name);
      if (!checked) {
        raid.available = raid.available.filter(name => name !== member.name);
        raid.selected = raid.selected.filter(name => name !== member.name);
      }
      raid.proposed = false;
      raid.selected = [];
    }, labelForRole(member.role)));
  }

  if (!raid.proposed) {
    status.textContent = 'Segna i disponibili e genera una proposta.';
    roleCounts.textContent = valid ? engine.ROLES.map(role => `${labelForRole(role)} disponibili: ${availableCounts[role]}/${composition[role]}`).join(' · ') : '';
    confirm.disabled = true;
    return;
  }
  status.textContent = raid.completed ? 'Raid concluso · ' + raid.selected.length + ' partecipanti previsti'
    : raid.confirmed ? 'Roster confermato · ' + raid.selected.length + '/' + raid.size + ' posti'
      : 'Bozza · ' + raid.selected.length + '/' + raid.size + ' posti';
  roleCounts.textContent = engine.ROLES.map(role => `${labelForRole(role)}: ${selectedCounts[role]}/${composition[role]}`).join(' · ');
  if (!raid.confirmed) {
    confirm.disabled = !engine.validRoster(state.members, raid);
    if (!engine.validRoster(state.members, raid)) status.textContent += ' · composizione incompleta';
    for (const member of state.members.filter(member => availableSet.has(member.name))) {
      const included = selectedSet.has(member.name);
      const full = selectedCounts[member.role] >= composition[member.role];
      roster.append(inputCheckbox(member.name, included, !included && full, checked => {
        raid.selected = checked ? [...raid.selected, member.name] : raid.selected.filter(name => name !== member.name);
      }, labelForRole(member.role) + (member.fixed && member.role !== 'DPS' ? ' · titolare' : '')));
    }
  } else {
    const attendedSet = new Set(raid.attended);
    const heading = document.createElement('h3');
    heading.textContent = raid.completed ? 'Partecipanti registrati' : 'Presenze effettive';
    roster.append(heading);
    for (const member of state.members.filter(member => availableSet.has(member.name))) {
      if (raid.completed && !attendedSet.has(member.name)) continue;
      roster.append(inputCheckbox(member.name, attendedSet.has(member.name), raid.completed, checked => {
        raid.attended = checked ? [...raid.attended, member.name] : raid.attended.filter(name => name !== member.name);
      }, labelForRole(member.role)));
    }
  }
}

memberForm.addEventListener('submit', event => {
  event.preventDefault();
  const field = memberForm.elements.character;
  const name = field.value.trim();
  if (!name || state.members.some(member => member.name.toLocaleLowerCase('it') === name.toLocaleLowerCase('it'))) {
    memberError.textContent = name ? 'Questo membro è già presente.' : 'Inserisci il nome del personaggio.';
    field.focus();
    return;
  }
  const role = memberForm.elements.role.value;
  state.members.push({ name, role, fixed: role !== 'DPS' && memberForm.elements.fixed.checked, priority: 0 });
  memberError.textContent = '';
  save();
  memberForm.reset();
  renderMembers();
  renderRaid();
  field.focus();
});

date.addEventListener('change', renderRaid);
size.addEventListener('change', () => {
  const raid = currentRaid();
  if (raid.confirmed || raid.completed) return;
  raid.size = Number(size.value);
  raid.composition = raid.size === 40 ? { TANK: null, HEALER: null, DPS: null } : null;
  raid.selected = [];
  raid.proposed = false;
  save();
  renderRaid();
});
for (const role of engine.ROLES) {
  targets[role].addEventListener('change', () => {
    const raid = currentRaid();
    if (raid.size !== 40 || raid.confirmed || raid.completed) return;
    const input = targets[role];
    raid.composition[role] = input.value === '' ? null : Number(input.value);
    raid.proposed = false;
    raid.selected = [];
    save();
    renderRaid();
  });
}

generate.addEventListener('click', () => {
  const raid = currentRaid();
  if (!engine.validComposition(raid) || raid.confirmed || raid.completed) return;
  raid.selected = engine.propose(state.members, raid, state.raids).selected;
  raid.proposed = true;
  save();
  renderRaid();
});
confirm.addEventListener('click', () => {
  const raid = currentRaid();
  if (!raid.proposed || !engine.validRoster(state.members, raid) || raid.completed) return;
  raid.confirmed = true;
  raid.attended = [...raid.selected];
  save();
  renderRaid();
});
reopen.addEventListener('click', () => {
  const raid = currentRaid();
  if (raid.completed) return;
  raid.confirmed = false;
  raid.attended = [];
  save();
  renderRaid();
});
complete.addEventListener('click', () => {
  const raid = currentRaid();
  if (!raid.confirmed || raid.completed) return;
  raid.scoreChanges = engine.scoreCompletedRaid(state.members, raid);
  raid.completed = true;
  save();
  renderMembers();
  renderRaid();
});

renderMembers();
renderRaid();
