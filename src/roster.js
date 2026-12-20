'use strict';

// La chiave resta invariata per mantenere i dati già presenti in WarCouncil 0.1/0.2.
const engine = window.WarCouncilSelection;
const memberManager = window.WarCouncilMembers;
const storageKey = 'warcouncil-rosters-v1';
let stored;
try { stored = JSON.parse(localStorage.getItem(storageKey) || '{}'); } catch { stored = {}; }
const state = {
  members: Array.isArray(stored.members) ? stored.members.map(member => ({
    name: String(member.name),
    role: engine.ROLES.includes(member.role) ? member.role : 'DPS',
    offSpec: engine.ROLES.includes(member.offSpec) && member.offSpec !== member.role ? member.offSpec : null,
    fixed: !!member.fixed && (member.role === 'TANK' || member.role === 'HEALER'),
    priority: Number.isInteger(Number(member.priority)) ? Math.max(0, Math.min(999, Number(member.priority))) : 0,
  })) : [],
  raids: stored.raids && typeof stored.raids === 'object' && !Array.isArray(stored.raids) ? stored.raids : {},
};

const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
const memberForm = $('#member-form');
const renameDialog = $('#rename-dialog');
const renameForm = $('#rename-form');
const renameInput = $('#rename-input');
const renameError = $('#rename-error');
let nameBeingEdited = null;
const memberError = $('#member-error');
const memberSearch = $('#member-search');
const memberRoleFilter = $('#member-role-filter');
const memberCount = $('#member-count');
const memberEmpty = $('#member-empty');
const members = $('#members');
const date = $('#date');
const size = $('#size');
const compositionSummary = $('#composition-summary');
const compositionEditor = $('#composition-editor');
const targets = { TANK: $('#target-tank'), HEALER: $('#target-healer'), DPS: $('#target-dps') };
const availability = $('#availability');
const roster = $('#roster');
const status = $('#status');
const generate = $('#generate');
const confirm = $('#confirm');
const reopen = $('#reopen');
const complete = $('#complete');
const attendancePanel = $('#attendance-panel');
const attendanceList = $('#attendance-list');
const attendanceHelp = $('#attendance-help');
const leaderboard = $('#leaderboard');
const historyList = $('#history-list');
const rosterTip = $('#roster-tip');
const validationStatus = $('#validation-status');
const roleNames = { TANK: 'Tank', HEALER: 'Healer', DPS: 'DPS' };
const roleContainers = { TANK: $('#roster-tank'), HEALER: $('#roster-healer'), DPS: $('#roster-dps') };
let activeView = 'raid';
let activeTab = 'roster';

const now = new Date();
const localNow = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
date.value = localNow.toISOString().slice(0, 10);

function el(tag, className = '', content = null) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content !== null) node.textContent = content;
  return node;
}
let activeStorageKey = storageKey;
let saveHandler = null;
function save() {
  localStorage.setItem(activeStorageKey, JSON.stringify(state));
  if (saveHandler) saveHandler();
}
function normalizeMembers(raw) {
  return (Array.isArray(raw) ? raw : []).map(member => ({
    name: String(member.name || ''),
    role: engine.ROLES.includes(member.role) ? member.role : 'DPS',
    offSpec: engine.ROLES.includes(member.offSpec) && member.offSpec !== member.role ? member.offSpec : null,
    fixed: !!member.fixed && (member.role === 'TANK' || member.role === 'HEALER'),
    priority: Number.isInteger(Number(member.priority)) ? Math.max(0, Math.min(999, Number(member.priority))) : 0,
  }));
}
window.WarCouncilStore = {
  snapshot: () => JSON.parse(JSON.stringify(state)),
  setSaveHandler: handler => { saveHandler = handler; },
  applyCalendarSnapshot(next) {
    if (!next || !Array.isArray(next.members) || !next.raids || typeof next.raids !== 'object' || Array.isArray(next.raids)) throw new Error('Dati calendario non validi.');
    state.members = normalizeMembers(next.members);
    state.raids = JSON.parse(JSON.stringify(next.raids));
    save();
    renderMembers();
    renderRaid();
    renderHistory();
  },
  replace(next, storage = storageKey) {
    if (!next || !Array.isArray(next.members) || !next.raids || typeof next.raids !== 'object' || Array.isArray(next.raids)) {
      throw new Error('Dati di gilda non validi.');
    }
    state.members = normalizeMembers(next.members);
    state.raids = JSON.parse(JSON.stringify(next.raids));
    activeStorageKey = storage;
    localStorage.setItem(activeStorageKey, JSON.stringify(state));
    renderMembers();
    renderRaid();
    renderHistory();
  },
};
function availableMemberNames(raid) { return new Set(raid.available); }
function memberWithName(name) { return state.members.find(member => member.name === name); }
function attendanceCount(name) {
  return Object.values(state.raids).filter(raid => raid.completed && Array.isArray(raid.attended) && raid.attended.includes(name)).length;
}

function currentRaid() {
  if (!state.raids[date.value]) {
    state.raids[date.value] = { size: 20, composition: null, available: [], selected: [], proposed: false, confirmed: false, completed: false, attended: [] };
  }
  const raid = state.raids[date.value];
  if (![10, 20, 40].includes(raid.size)) raid.size = [10, 20, 40].includes(raid.capacity) ? raid.capacity : 20;
  if (!Array.isArray(raid.available)) raid.available = [];
  if (!Array.isArray(raid.selected)) raid.selected = [];
  if (!Array.isArray(raid.attended)) raid.attended = [...raid.selected];
  if (!raid.assignedRoles || typeof raid.assignedRoles !== 'object') raid.assignedRoles = {};
  if (!raid.composition && raid.size === 40) raid.composition = { TANK: null, HEALER: null, DPS: null };
  return raid;
}

function invalidateDrafts() {
  for (const raid of Object.values(state.raids)) {
    if (raid.proposed && !raid.confirmed && !raid.completed) {
      raid.proposed = false;
      raid.selected = [];
      raid.assignedRoles = {};
    }
  }
}

const viewDetails = {
  raid: {
    eyebrow: 'PANNELLO DI COMANDO DEL RAID',
    title: 'Gestione raid',
    subtitle: 'Organizza i disponibili, genera il roster e conferma i partecipanti.',
  },
  members: {
    eyebrow: 'ANAGRAFICA E PRIORITÀ',
    title: 'Membri della gilda',
    subtitle: 'Ruoli, titolari fissi e punti dei tuoi giocatori.',
  },
  history: {
    eyebrow: 'REGISTRO DELLE SERATE',
    title: 'Storico raid',
    subtitle: 'Consulta i raid passati, le presenze e le rotazioni.',
  },
};

function setView(view) {
  if (!Object.hasOwn(viewDetails, view)) return;
  activeView = view;
  for (const key of Object.keys(viewDetails)) {
    $('#' + key + '-view').hidden = key !== view;
  }
  for (const nav of $$('.nav-item')) {
    const active = nav.dataset.view === view;
    nav.classList.toggle('active', active);
    if (active) nav.setAttribute('aria-current', 'page');
    else nav.removeAttribute('aria-current');
  }
  $('#page-eyebrow').textContent = viewDetails[view].eyebrow;
  $('#page-title').textContent = viewDetails[view].title;
  $('#page-subtitle').textContent = viewDetails[view].subtitle;
  document.title = 'WarCouncil · ' + viewDetails[view].title;
  if (view === 'history') renderHistory();
  if (view === 'members') { renderMembers(); renderLeaderboard(); }
  if (view === 'raid') renderRaid();
  window.scrollTo(0, 0);
}

function setTab(tab) {
  activeTab = tab;
  for (const button of $$('.tab')) {
    const active = button.dataset.tab === tab;
    button.classList.toggle('active', active);
    button.setAttribute('aria-selected', String(active));
    button.tabIndex = active ? 0 : -1;
  }
  for (const item of ['roster', 'availability']) {
    $('#' + item + '-panel').hidden = item !== tab;
  }
}

function selectInput(items, selected, onChange, ariaLabel) {
  const select = el('select');
  select.setAttribute('aria-label', ariaLabel);
  for (const [value, text] of items) {
    const option = el('option', '', text);
    option.value = value;
    option.selected = selected === value;
    select.append(option);
  }
  select.addEventListener('change', () => { onChange(select.value); save(); renderMembers(); renderRaid(); });
  return select;
}

function renderMembers() {
  memberCount.textContent = String(state.members.length);
  $('#members-total').textContent = String(state.members.length);
  for (const role of engine.ROLES) {
    $('#members-' + role.toLowerCase()).textContent = String(state.members.filter(member => member.role === role).length);
  }
  $('#members-fixed').textContent = String(state.members.filter(member => member.fixed && member.role !== 'DPS').length);
  members.replaceChildren();
  const query = memberSearch.value.trim().toLocaleLowerCase('it');
  const roleFilter = memberRoleFilter.value;
  const shown = state.members.filter(member =>
    (roleFilter === 'ALL' || member.role === roleFilter) && member.name.toLocaleLowerCase('it').includes(query));
  memberEmpty.hidden = shown.length > 0;
  for (const member of shown) {
    const row = el('div', 'member-row');
    const identity = el('div', 'member-identity');
    const monogram = el('span', 'monogram', member.name.slice(0, 1).toLocaleUpperCase('it'));
    monogram.setAttribute('aria-hidden', 'true');
    const name = el('span', 'member-name', member.name);
    name.title = member.name;
    identity.append(monogram, name);
    const role = selectInput(engine.ROLES.map(value => [value, roleNames[value]]), member.role, value => {
      member.role = value;
      if (member.offSpec === value) member.offSpec = null;
      if (value === 'DPS') member.fixed = false;
      invalidateDrafts();
    }, 'Ruolo di ' + member.name);
    const offSpec = selectInput([['', '—'], ...engine.ROLES.filter(value => value !== member.role).map(value => [value, roleNames[value]])],
      member.offSpec || '', value => {
        member.offSpec = value || null;
        invalidateDrafts();
      }, 'Off Spec di ' + member.name);
    offSpec.className = 'offspec-select';
    const fixedWrap = el('label', 'fixed-cell');
    const fixed = el('input');
    fixed.type = 'checkbox';
    fixed.checked = member.fixed;
    fixed.disabled = member.role === 'DPS';
    fixed.setAttribute('aria-label', 'Titolare fisso: ' + member.name);
    fixed.addEventListener('change', () => {
      member.fixed = fixed.checked;
      invalidateDrafts();
      save();
      renderRaid();
    });
    fixedWrap.append(fixed);
    const priority = el('input');
    priority.type = 'number';
    priority.min = '0';
    priority.max = '999';
    priority.required = true;
    priority.value = String(member.priority);
    priority.title = member.role === 'DPS' ? 'Punti DPS' : 'Precedenza tra i titolari';
    priority.setAttribute('aria-label', 'Punti o precedenza di ' + member.name);
    priority.addEventListener('change', () => {
      if (priority.checkValidity()) {
        member.priority = priority.valueAsNumber;
        save();
        renderRaid();
      } else {
        priority.reportValidity();
        priority.value = String(member.priority);
      }
    });
    const actions = el('div', 'member-actions');
    const editButton = el('button', 'member-edit', 'Modifica');
    editButton.type = 'button';
    editButton.title = 'Modifica il nome di ' + member.name;
    editButton.setAttribute('aria-label', 'Modifica il nome di ' + member.name);
    editButton.addEventListener('click', () => openRenameDialog(member.name));
    const removeButton = el('button', 'member-remove', 'Rimuovi');
    removeButton.type = 'button';
    removeButton.title = 'Elimina ' + member.name + ' dalla gilda';
    removeButton.setAttribute('aria-label', 'Rimuovi ' + member.name + ' dalla gilda');
    removeButton.addEventListener('click', () => removeGuildMember(member.name));
    actions.append(editButton, removeButton);
    row.append(identity, role, offSpec, fixedWrap, priority, actions);
    members.append(row);
  }
}

function openRenameDialog(name) {
  nameBeingEdited = name;
  renameInput.value = name;
  renameError.textContent = '';
  renameDialog.showModal();
  renameInput.focus();
  renameInput.select();
}

renameForm.addEventListener('submit', event => {
  event.preventDefault();
  if (!nameBeingEdited) return;
  const oldName = nameBeingEdited;
  const result = memberManager.renameMember(state, oldName, renameInput.value);
  if (!result.ok) {
    renameError.textContent = ({
      'invalid-name': 'Inserisci un nome da 1 a 60 caratteri.',
      duplicate: 'Esiste già un personaggio con questo nome.',
      'historical-duplicate': 'Questo nome è già utilizzato nello storico di un altro personaggio.',
      'not-found': 'Il personaggio non è più presente.',
    })[result.reason] || 'Impossibile modificare il nome.';
    return;
  }
  nameBeingEdited = null;
  renameDialog.close();
  memberSearch.value = '';
  memberError.textContent = `Personaggio rinominato da “${oldName}” a “${result.name}”.`;
  save();
  renderMembers();
  renderRaid();
  renderLeaderboard();
  renderHistory();
});
$('#rename-cancel').addEventListener('click', () => renameDialog.close());
renameDialog.addEventListener('close', () => { nameBeingEdited = null; });

function removeGuildMember(name) {
  const pending = Object.entries(state.raids)
    .filter(([, raid]) => raid.confirmed && !raid.completed &&
      ['available', 'selected', 'attended'].some(key => Array.isArray(raid[key]) && raid[key].includes(name)))
    .map(([day]) => day);
  if (pending.length) {
    memberError.textContent = `${name} è presente in un raid confermato (${pending.join(', ')}). Riapri prima il roster per rimuoverlo.`;
    return;
  }
  if (!window.confirm(`Rimuovere “${name}” dai membri della gilda?\n\nSarà eliminato dalle disponibilità e dalle bozze dei raid. Lo storico dei raid conclusi resterà invariato.`)) return;
  const result = memberManager.removeMember(state, name);
  if (!result.ok) {
    memberError.textContent = 'Impossibile rimuovere ' + name + '. Aggiorna la schermata e riprova.';
    return;
  }
  save();
  renderMembers();
  renderLeaderboard();
  renderRaid();
  renderHistory();
  memberError.textContent = `Personaggio “${name}” rimosso dalla gilda.`;
}

function checkbox(name, checked, disabled, onChange, roleLabel = '') {
  const label = el('label', 'choice');
  const input = el('input');
  input.type = 'checkbox';
  input.checked = checked;
  input.disabled = disabled;
  input.setAttribute('aria-label', name + (roleLabel ? ' - ' + roleLabel : ''));
  input.addEventListener('change', () => { onChange(input.checked); save(); renderRaid(); });
  const text = el('span', '', name);
  label.append(input, text);
  if (roleLabel) label.append(el('small', '', roleLabel));
  return label;
}

function renderAvailability(raid) {
  availability.replaceChildren();
  const currentAvailable = availableMemberNames(raid);
  $('#availability-count').textContent = '(' + raid.available.length + ')';
  $('#available-total').textContent = raid.available.length + ' disponibili';
  for (const role of engine.ROLES) {
    const block = el('section', 'availability-role');
    const count = state.members.filter(member => member.role === role && currentAvailable.has(member.name)).length;
    block.append(el('h4', '', roleNames[role] + ' · ' + count + ' disponibili'));
    const roleMembers = state.members.filter(member => member.role === role);
    if (roleMembers.length === 0) block.append(el('p', 'availability-empty', 'Nessun membro per questo ruolo.'));
    for (const member of roleMembers) {
      block.append(checkbox(member.name, currentAvailable.has(member.name), raid.confirmed || raid.completed, checked => {
        if (checked && !raid.available.includes(member.name)) raid.available.push(member.name);
        if (!checked) raid.available = raid.available.filter(name => name !== member.name);
        raid.proposed = false;
        raid.selected = [];
        raid.assignedRoles = {};
      }, [member.fixed ? 'Titolare' : '', member.offSpec ? 'Off Spec: ' + roleNames[member.offSpec] : ''].filter(Boolean).join(' · ')));
    }
    availability.append(block);
  }
}

function roleEntry(member, { reserve, raid, role, full }) {
  const row = el('div', 'role-entry' + (reserve ? ' reserve' : '') + (raid.completed && raid.attended.includes(member.name) ? ' is-attended' : ''));
  const monogram = el('span', 'monogram', member.name.slice(0, 1).toLocaleUpperCase('it'));
  monogram.setAttribute('aria-hidden', 'true');
  const name = el('span', 'role-entry-name', member.name);
  name.title = member.name;
  row.append(monogram, name);
  if (role !== member.role) row.append(el('span', 'offspec-badge', 'OFF SPEC'));
  if (member.fixed && role !== 'DPS' && role === member.role) {
    const star = el('span', 'entry-meta entry-star', '★');
    star.title = 'Titolare fisso';
    row.append(star);
  } else if (role === 'DPS') {
    const points = el('span', 'entry-meta', member.priority + ' pt');
    points.title = 'Punteggio di priorità';
    row.append(points);
  }
  if (!raid.confirmed && !raid.completed && raid.proposed) {
    const button = el('button', 'role-entry-action', reserve ? '+ Aggiungi' : '− Rimuovi');
    button.type = 'button';
    button.disabled = reserve && full;
    button.title = reserve ? (full ? 'Rimuovi prima un giocatore dello stesso ruolo' : 'Inserisci nel roster') : 'Sposta fra le riserve';
    button.setAttribute('aria-label', (reserve ? 'Aggiungi ' : 'Rimuovi ') + member.name);
    button.addEventListener('click', () => {
      if (reserve) {
        const composition = engine.compositionFor(raid);
        const counts = engine.countByRole(raid.selected, state.members);
        if (counts[role] >= composition[role]) return;
        raid.selected.push(member.name);
        raid.assignedRoles[member.name] = role;
      } else {
        raid.selected = raid.selected.filter(name => name !== member.name);
        delete raid.assignedRoles[member.name];
      }
      save();
      renderRaid();
    });
    row.append(button);
  }
  return row;
}

function renderRoleCards(raid, composition, valid) {
  const counts = engine.countByRole(raid.proposed ? raid.selected : [], state.members, raid.assignedRoles);
  const availableSet = availableMemberNames(raid);
  const selectedSet = new Set(raid.proposed ? raid.selected : []);
  for (const role of engine.ROLES) {
    const container = roleContainers[role];
    container.replaceChildren();
    const cap = valid ? composition[role] : 0;
    const selected = raid.proposed ? raid.selected.map(name => memberManager.historicalMember(state, raid, name)).filter(member => member && engine.assignedRole(member, raid) === role) : [];
    const reserves = state.members.filter(member => availableSet.has(member.name) && !selectedSet.has(member.name) &&
      (member.role === role || (role !== 'DPS' && member.offSpec === role)));
    $('#count-' + role.toLowerCase()).textContent = counts[role] + ' / ' + (cap || '—');
    $('#summary-' + role.toLowerCase()).textContent = counts[role] + ' / ' + (cap || '—');
    const selectedHeading = el('div', 'role-list-label');
    selectedHeading.append(el('span', '', 'Selezionati'), el('span', '', selected.length + ' / ' + (cap || '—')));
    container.append(selectedHeading);
    if (selected.length === 0) container.append(el('div', 'empty-slot', raid.proposed ? 'Nessun giocatore selezionato' : 'Genera il roster per visualizzare i selezionati'));
    for (const member of selected) container.append(roleEntry(member, { reserve: false, raid, role, full: false }));
    const reserveSection = el('div', 'role-spacer');
    const reserveHeading = el('div', 'role-list-label');
    reserveHeading.append(el('span', '', raid.proposed ? 'Riserve' : 'Disponibili'), el('span', '', String(reserves.length)));
    reserveSection.append(reserveHeading);
    if (reserves.length === 0) reserveSection.append(el('div', 'empty-slot', 'Nessun altro giocatore disponibile'));
    else for (const member of reserves) reserveSection.append(roleEntry(member, { reserve: true, raid, role, full: counts[role] >= cap }));
    container.append(reserveSection);
  }
  $('#summary-total').textContent = (raid.proposed ? raid.selected.length : 0) + ' / ' + raid.size;
  const rosterValid = raid.proposed && engine.validRoster(state.members, raid);
  validationStatus.className = 'summary-validation' + (rosterValid ? ' valid' : raid.proposed ? ' invalid' : '');
  validationStatus.textContent = raid.completed ? '✓ Raid completato'
    : raid.confirmed ? '✓ Roster confermato'
      : rosterValid ? '✓ Composizione valida'
        : raid.proposed ? '⚠ Composizione incompleta' : 'In attesa del roster';
  rosterTip.textContent = raid.completed ? 'Raid concluso. Puoi consultare lo storico e i punteggi.'
    : raid.confirmed ? 'Roster bloccato. Registra le presenze effettive prima di concludere il raid.'
      : raid.proposed ? 'Puoi sostituire i giocatori con i pulsanti + e −, rispettando i posti di ogni ruolo.'
        : 'Seleziona i disponibili nella scheda “Disponibilità”, poi genera una proposta.';
}

function renderLeaderboard() {
  leaderboard.replaceChildren();
  const dps = state.members.filter(member => member.role === 'DPS').sort((a, b) => b.priority - a.priority || attendanceCount(a.name) - attendanceCount(b.name) || a.name.localeCompare(b.name, 'it'));
  if (dps.length === 0) leaderboard.append(el('div', 'empty-history', 'Non ci sono ancora DPS registrati.'));
  dps.forEach((member, index) => {
    const row = el('div', 'leaderboard-row');
    row.append(el('span', 'leaderboard-position', '#' + (index + 1)), el('span', 'leaderboard-name', member.name),
      el('span', 'leaderboard-participation', attendanceCount(member.name) + ' raid'), el('span', 'leaderboard-score', member.priority + ' pt'));
    leaderboard.append(row);
  });
}

function renderAttendance(raid) {
  const visible = raid.confirmed || raid.completed;
  attendancePanel.hidden = !visible;
  attendanceList.replaceChildren();
  if (!visible) return;
  complete.hidden = raid.completed;
  attendanceHelp.textContent = raid.completed
    ? 'Presenze registrate. I punti sono già stati aggiornati e non verranno modificati una seconda volta.'
    : 'Spunta chi ha effettivamente partecipato, incluse eventuali sostituzioni. I punti si aggiornano soltanto alla conclusione del raid.';
  const availableSet = availableMemberNames(raid);
  const attendedSet = new Set(raid.attended);
  const ordered = state.members.filter(member => availableSet.has(member.name));
  // Include former guild members in read-only attendance for completed raids.
  if (raid.completed) {
    for (const name of raid.attended) {
      if (!ordered.some(member => member.name === name)) {
        const historical = memberManager.historicalMember(state, raid, name);
        if (historical) ordered.push(historical);
      }
    }
  }
  ordered.sort((a, b) => {
    const aSelected = raid.selected.includes(a.name), bSelected = raid.selected.includes(b.name);
    return Number(bSelected) - Number(aSelected) || engine.ROLES.indexOf(a.role) - engine.ROLES.indexOf(b.role) || a.name.localeCompare(b.name,'it');
  });
  for (const member of ordered) {
    if (raid.completed && !attendedSet.has(member.name)) continue;
    attendanceList.append(checkbox(member.name, attendedSet.has(member.name), raid.completed, checked => {
      if (checked && !raid.attended.includes(member.name)) raid.attended.push(member.name);
      if (!checked) raid.attended = raid.attended.filter(name => name !== member.name);
    }, roleNames[member.role]));
  }
}

function renderHistory() {
  historyList.replaceChildren();
  const entries = Object.entries(state.raids)
    .filter(([, raid]) => raid.proposed || raid.confirmed || raid.completed)
    .sort((a, b) => b[0].localeCompare(a[0]));
  $('#history-total').textContent = String(entries.length);
  $('#history-completed').textContent = String(entries.filter(([, raid]) => raid.completed).length);
  $('#history-confirmed').textContent = String(entries.filter(([, raid]) => raid.confirmed && !raid.completed).length);
  $('#history-drafts').textContent = String(entries.filter(([, raid]) => !raid.confirmed && !raid.completed).length);
  if (entries.length === 0) {
    historyList.append(el('div', 'empty-history', 'Nessun raid registrato. Genera un roster dalla pagina Gestione raid per iniziare lo storico.'));
    return;
  }
  for (const [day, raid] of entries) {
    const article = el('article','history-card');
    const row = el('div', 'history-card-main');
    const info = el('div');
    const title = el('div', 'history-card-title', new Intl.DateTimeFormat('it-IT',{dateStyle:'long'}).format(new Date(day+'T12:00:00')));
    const historyMembers = (raid.selected || []).map(name => memberManager.historicalMember(state, raid, name)).filter(Boolean);
    const counts = engine.countByRole(raid.selected || [], historyMembers, raid.assignedRoles);
    const desc = el('div', 'history-card-desc', `${raid.size} posti · ${counts.TANK} Tank · ${counts.HEALER} Healer · ${counts.DPS} DPS`);
    info.append(title, desc);
    const actions = el('div', 'history-card-actions');
    const badge = el('span','history-badge',raid.completed ? 'Concluso' : raid.confirmed ? 'Confermato' : 'Bozza');
    const button = el('button','btn btn-gold-outline','Apri roster');
    button.type = 'button';
    button.addEventListener('click', () => { date.value = day; setView('raid'); setTab('roster'); });
    actions.append(badge,button);
    row.append(info,actions);
    article.append(row);
    const details = el('details', 'history-details');
    details.append(el('summary', '', 'Mostra partecipanti e presenze'));
    const data = el('div', 'history-details-content');
    const selected = el('div');
    const displaySelected = (raid.selected || []).map(name => {
      const member = memberManager.historicalMember(state, raid, name);
      return member && engine.assignedRole(member, raid) !== member.role
        ? name + ' (Off Spec ' + roleNames[engine.assignedRole(member, raid)] + ')' : name;
    });
    selected.append(el('strong', '', 'Roster selezionato'), el('p','', displaySelected.join(' · ') || 'Nessuno'));
    const attended = el('div');
    attended.append(el('strong', '', 'Presenze effettive'), el('p','',raid.completed ? ((raid.attended || []).join(' · ') || 'Nessuna presenza registrata') : 'Disponibili dopo la conclusione del raid'));
    data.append(selected, attended);
    details.append(data);
    article.append(details);
    historyList.append(article);
  }
}

function renderRaid() {
  if (!date.value) {
    status.textContent = 'Scegli una data per il raid';
    generate.disabled = true;
    confirm.disabled = true;
    return;
  }
  const raid = currentRaid();
  $('#raid-available-metric').textContent = String(raid.available.length);
  $('#raid-selected-metric').textContent = (raid.proposed ? raid.selected.length : 0) + ' / ' + raid.size;
  $('#raid-reserves-metric').textContent = String(Math.max(0, raid.available.length - (raid.proposed ? raid.selected.length : 0)));
  const valid = engine.validComposition(raid);
  const composition = engine.compositionFor(raid);
  size.value = String(raid.size);
  size.disabled = raid.confirmed || raid.completed;
  compositionEditor.hidden = raid.size !== 40;
  for (const role of engine.ROLES) {
    targets[role].value = raid.size === 40 ? (raid.composition?.[role] ?? '') : composition[role];
    targets[role].disabled = raid.confirmed || raid.completed;
  }
  compositionSummary.textContent = valid
    ? `${composition.TANK} Tank · ${composition.HEALER} Healer · ${composition.DPS} DPS`
    : 'Configura i ruoli (totale 40)';
  generate.disabled = raid.confirmed || raid.completed || !valid || raid.available.length === 0;
  confirm.hidden = raid.confirmed || raid.completed;
  confirm.disabled = !raid.proposed || !engine.validRoster(state.members, raid);
  reopen.hidden = !raid.confirmed || raid.completed;
  status.textContent = raid.completed ? 'Raid concluso' : raid.confirmed ? 'Roster confermato' : raid.proposed ? 'Bozza · ' + raid.selected.length + '/' + raid.size : 'Da preparare';
  status.className = 'roster-status ' + (raid.confirmed || raid.completed ? 'status-ok' : raid.proposed ? 'status-warn' : '');
  renderAvailability(raid);
  renderRoleCards(raid, composition, valid);
  renderAttendance(raid);
  renderLeaderboard();
}

memberForm.elements.fixed.disabled = true;
memberForm.elements.role.addEventListener('change', () => {
  memberForm.elements.fixed.disabled = memberForm.elements.role.value === 'DPS';
  if (memberForm.elements.fixed.disabled) memberForm.elements.fixed.checked = false;
  if (memberForm.elements.offSpec.value === memberForm.elements.role.value) memberForm.elements.offSpec.value = '';
});
memberForm.addEventListener('submit', event => {
  event.preventDefault();
  const field = memberForm.elements.character;
  const name = field.value.trim();
  if (!name || state.members.some(member => member.name.toLocaleLowerCase('it') === name.toLocaleLowerCase('it'))) {
    memberError.textContent = name ? 'Questo personaggio è già presente.' : 'Inserisci un nome valido.';
    field.focus();
    return;
  }
  const role = memberForm.elements.role.value;
  const offSpec = memberForm.elements.offSpec.value;
  state.members.push({ name, role, offSpec: offSpec && offSpec !== role ? offSpec : null,
    fixed: role !== 'DPS' && memberForm.elements.fixed.checked, priority: 0 });
  memberError.textContent = '';
  memberForm.reset();
  memberForm.elements.fixed.disabled = true;
  save();
  renderMembers();
  renderRaid();
  field.focus();
});

memberSearch.addEventListener('input', renderMembers);
memberRoleFilter.addEventListener('change', renderMembers);
for (const nav of $$('.nav-item')) nav.addEventListener('click', () => setView(nav.dataset.view));
for (const tab of $$('.tab')) tab.addEventListener('click', () => setTab(tab.dataset.tab));
date.addEventListener('change', () => { renderRaid(); renderHistory(); });
size.addEventListener('change', () => {
  const raid = currentRaid();
  if (raid.confirmed || raid.completed) return;
  raid.size = Number(size.value);
  raid.composition = raid.size === 40 ? { TANK: null, HEALER: null, DPS: null } : null;
  raid.selected = [];
  raid.assignedRoles = {};
  raid.proposed = false;
  save();
  renderRaid();
});
for (const role of engine.ROLES) targets[role].addEventListener('change', () => {
  const raid = currentRaid();
  if (raid.size !== 40 || raid.confirmed || raid.completed) return;
  raid.composition[role] = targets[role].value === '' ? null : Number(targets[role].value);
  raid.selected = [];
  raid.assignedRoles = {};
  raid.proposed = false;
  save();
  renderRaid();
});

generate.addEventListener('click', () => {
  const raid = currentRaid();
  if (!engine.validComposition(raid) || raid.confirmed || raid.completed || !raid.available.length) return;
  const proposal = engine.propose(state.members, raid, state.raids);
  raid.selected = proposal.selected;
  raid.assignedRoles = proposal.assignedRoles;
  raid.proposed = true;
  save();
  setTab('roster');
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
setTab(activeTab);
setView('raid');
