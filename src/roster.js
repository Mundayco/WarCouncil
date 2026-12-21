'use strict';
/* WarCouncil renderer: state, persistence and the three Raid Leader views. */

const engine = window.WarCouncilSelection;
const memberManager = window.WarCouncilMembers;
const RAID_SIZES = [10, 20, 40];
const roleNames = { TANK: 'Tank', HEALER: 'Healer', DPS: 'DPS' };
const fold = name => String(name).toLocaleLowerCase('it');

// ---------- State & persistence ----------

function normalizeMembers(raw) {
  return (Array.isArray(raw) ? raw : []).filter(member => member && String(member.name || '').trim()).map(member => {
    const role = engine.ROLES.includes(member.role) ? member.role : 'DPS';
    const normalized = {
      name: String(member.name).trim(),
      role,
      offSpec: engine.ROLES.includes(member.offSpec) && member.offSpec !== role ? member.offSpec : null,
      fixed: !!member.fixed && role !== 'DPS',
      priority: Number.isInteger(Number(member.priority)) ? Math.max(0, Math.min(999, Number(member.priority))) : 0,
    };
    const aliases = Array.isArray(member.aliases) ? member.aliases.filter(alias => typeof alias === 'string' && alias.trim()).slice(-10) : [];
    if (aliases.length) normalized.aliases = aliases;
    if (member.provisional) normalized.provisional = true;
    const itemLevel = Number(member.itemLevel);
    if (Number.isInteger(itemLevel) && itemLevel > 0 && itemLevel < 1000) normalized.itemLevel = itemLevel;
    if (typeof member.className === 'string' && member.className.trim()) normalized.className = member.className.trim().slice(0, 30);
    if (typeof member.classColor === 'string' && /^#[0-9a-f]{6}$/i.test(member.classColor)) normalized.classColor = member.classColor.toLowerCase();
    return normalized;
  });
}
function normalizeRaids(raw) {
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? JSON.parse(JSON.stringify(raw)) : {};
}

// Supabase is the only archive: the app starts empty and cloud-ui.js loads the data.
const state = { members: [], raids: {} };

// A raid that was only looked at (no availability, no roster, default format) is not data.
function isBlankRaid(raid) {
  return !raid || (!raid.proposed && !raid.confirmed && !raid.completed && !raid.wowCalendar &&
    !(Array.isArray(raid.available) && raid.available.length) && (raid.size === 20 || raid.size === undefined));
}
function persistable() {
  const copy = JSON.parse(JSON.stringify(state));
  for (const [day, raid] of Object.entries(copy.raids)) if (isBlankRaid(raid)) delete copy.raids[day];
  return copy;
}

let saveHandler = null;
let offlineWarned = false;
// origin: 'user' for officer edits, 'auto' for calendar imports (lets cloud sync resolve races).
function save(origin = 'user') {
  if (saveHandler) {
    saveHandler(origin);
    return;
  }
  if (!offlineWarned) {
    offlineWarned = true;
    notify('Non sei connesso a Supabase: le modifiche non vengono salvate. Accedi dalla voce Supabase nella barra laterale.', 'error');
  }
}

// ---------- DOM helpers ----------

const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
function el(tag, className = '', content = null) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content !== null) node.textContent = content;
  return node;
}
// Official Blizzard class colours (RAID_CLASS_COLORS). They always win: GoW sends older
// or custom shades (e.g. a gold Warrior), kept only for classes missing from this table.
const CLASS_COLORS = {
  'warrior': '#c69b6d', 'paladin': '#f48cba', 'hunter': '#aad372', 'rogue': '#fff468', 'priest': '#ffffff',
  'shaman': '#0070dd', 'mage': '#3fc7eb', 'warlock': '#8788ee', 'druid': '#ff7c0a', 'death knight': '#c41e3a',
  'monk': '#00ff98', 'demon hunter': '#a330c9', 'evoker': '#33937f',
};
// Tints a player card with the character's class colour (CSS custom property --class).
function paintClass(node, member) {
  const color = CLASS_COLORS[String(member.className || '').trim().toLowerCase()] || member.classColor;
  if (!color) return node;
  node.classList.add('has-class');
  node.style.setProperty('--class', color);
  return node;
}

function monogram(name) {
  const node = el('span', 'monogram', name.slice(0, 1).toLocaleUpperCase('it'));
  node.setAttribute('aria-hidden', 'true');
  return node;
}

const toastRegion = $('#toast-region');
function notify(message, type = 'success', timeout = type === 'error' ? 9000 : 5000) {
  if (!toastRegion) return;
  const toast = el('div', 'toast ' + type);
  toast.setAttribute('role', type === 'error' ? 'alert' : 'status');
  const close = el('button', '', '×');
  close.type = 'button';
  close.setAttribute('aria-label', 'Chiudi notifica');
  const dismiss = () => { toast.classList.add('leaving'); setTimeout(() => toast.remove(), 200); };
  close.addEventListener('click', dismiss);
  toast.append(el('span', '', message), close);
  toastRegion.append(toast);
  while (toastRegion.children.length > 4) toastRegion.firstElementChild.remove();
  if (timeout) setTimeout(dismiss, timeout);
}
window.WarCouncilUI = { notify };

const dateFormat = new Intl.DateTimeFormat('it-IT', { weekday: 'short', day: 'numeric', month: 'short' });
const longDateFormat = new Intl.DateTimeFormat('it-IT', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const asDate = day => new Date(day + 'T12:00:00');
function todayString() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

// ---------- Elements ----------

const memberForm = $('#member-form');
const memberError = $('#member-error');
const memberSearch = $('#member-search');
const memberRoleFilter = $('#member-role-filter');
const membersList = $('#members');
const renameDialog = $('#rename-dialog');
const renameForm = $('#rename-form');
const renameInput = $('#rename-input');
const renameError = $('#rename-error');
const date = $('#date');
const size = $('#size');
const targets = { TANK: $('#target-tank'), HEALER: $('#target-healer'), DPS: $('#target-dps') };
const availability = $('#availability');
const status = $('#status');
const generate = $('#generate');
const confirmButton = $('#confirm');
const reopen = $('#reopen');
const complete = $('#complete');
const attendancePanel = $('#attendance-panel');
const attendanceList = $('#attendance-list');
const leaderboard = $('#leaderboard');
const historyList = $('#history-list');
const validationStatus = $('#validation-status');
const roleContainers = { TANK: $('#roster-tank'), HEALER: $('#roster-healer'), DPS: $('#roster-dps') };

let nameBeingEdited = null;
let activeView = 'raid';
date.value = todayString();

// ---------- Domain helpers ----------

const memberWithName = name => state.members.find(member => member.name === name);
function attendanceCount(name) {
  return Object.values(state.raids).filter(raid => raid.completed && Array.isArray(raid.attended) && raid.attended.includes(name)).length;
}
const shortDateFormat = new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'short' });
// "12 dic" for the last completed raid attended, or "mai" if the character has never raided.
function lastRaidLabel(name) {
  const day = engine.lastRaidDate(state.raids, name);
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? shortDateFormat.format(asDate(day)) : 'mai';
}
function raidStatus(raid) {
  if (raid.completed) return { key: 'completed', label: 'Concluso' };
  if (raid.confirmed) return { key: 'confirmed', label: 'Confermato' };
  if (raid.proposed) return { key: 'draft', label: 'Bozza' };
  return { key: 'new', label: 'Da preparare' };
}
function raidTitle(raid) {
  return raid.wowCalendar?.title || 'Raid ' + raid.size;
}

function currentRaid() {
  if (!state.raids[date.value]) {
    state.raids[date.value] = { size: 20, composition: null, available: [], selected: [], proposed: false, confirmed: false, completed: false, attended: [], assignedRoles: {} };
  }
  const raid = state.raids[date.value];
  if (!RAID_SIZES.includes(raid.size)) raid.size = RAID_SIZES.includes(raid.capacity) ? raid.capacity : 20;
  if (!Array.isArray(raid.available)) raid.available = [];
  if (!Array.isArray(raid.selected)) raid.selected = [];
  if (!Array.isArray(raid.attended)) raid.attended = raid.confirmed ? [...raid.selected] : [];
  if (!raid.assignedRoles || typeof raid.assignedRoles !== 'object') raid.assignedRoles = {};
  if (!raid.composition && raid.size === 40) raid.composition = { TANK: null, HEALER: null, DPS: null };
  return raid;
}
function resetDraft(raid) {
  raid.proposed = false;
  raid.selected = [];
  raid.assignedRoles = {};
}
function invalidateDrafts() {
  for (const raid of Object.values(state.raids)) {
    if (raid.proposed && !raid.confirmed && !raid.completed) resetDraft(raid);
  }
}
// RSVP lookup for the selected raid (Guilds of WoW), matching renamed characters too.
function rsvpLookup(raid) {
  const map = new Map((raid.wowCalendar?.invites || []).map(invite => [fold(invite.name), invite.status]));
  return member => {
    for (const name of [member.name, ...(member.aliases || [])]) if (map.has(fold(name))) return map.get(fold(name));
    return null;
  };
}

// ---------- Views & tabs ----------

const viewDetails = {
  raid: { eyebrow: 'PANNELLO DI COMANDO DEL RAID', title: 'Gestione raid', subtitle: 'Organizza i disponibili, genera il roster e conferma i partecipanti.' },
  members: { eyebrow: 'ANAGRAFICA E PRIORITÀ', title: 'Membri della gilda', subtitle: 'Ruoli, titolari fissi e punti dei tuoi giocatori.' },
  history: { eyebrow: 'REGISTRO DELLE SERATE', title: 'Storico raid', subtitle: 'Consulta i raid passati, le presenze e le rotazioni.' },
};

function setView(view) {
  if (!Object.hasOwn(viewDetails, view)) return;
  activeView = view;
  for (const key of Object.keys(viewDetails)) $('#' + key + '-view').hidden = key !== view;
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
  renderActive();
  window.scrollTo(0, 0);
}

function setTab(tab) {
  for (const button of $$('.tab')) {
    const active = button.dataset.tab === tab;
    button.classList.toggle('active', active);
    button.setAttribute('aria-selected', String(active));
    button.tabIndex = active ? 0 : -1;
  }
  for (const item of ['roster', 'availability']) $('#' + item + '-panel').hidden = item !== tab;
}

// Render only what is visible; hidden views are refreshed when opened.
function renderActive() {
  if (activeView === 'raid') renderRaid();
  if (activeView === 'members') { renderMembers(); renderLeaderboard(); }
  if (activeView === 'history') renderHistory();
}

// ---------- Members ----------

function selectInput(items, selected, onChange, ariaLabel) {
  const select = el('select');
  select.setAttribute('aria-label', ariaLabel);
  for (const [value, text] of items) {
    const option = el('option', '', text);
    option.value = value;
    option.selected = selected === value;
    select.append(option);
  }
  select.addEventListener('change', () => { onChange(select.value); save(); renderMembers(); renderLeaderboard(); });
  return select;
}

function renderMemberStats() {
  $('#member-count').textContent = String(state.members.length);
  $('#members-total').textContent = String(state.members.length);
  for (const role of engine.ROLES) {
    $('#members-' + role.toLowerCase()).textContent = String(state.members.filter(member => member.role === role).length);
  }
  $('#members-fixed').textContent = String(state.members.filter(member => member.fixed && member.role !== 'DPS').length);
}

function memberRow(member) {
  const row = paintClass(el('div', 'member-row'), member);
  const identity = el('div', 'member-identity');
  const name = el('span', 'member-name', member.name);
  name.title = member.aliases?.length ? member.name + ' (in precedenza: ' + member.aliases.join(', ') + ')' : member.name;
  const nameBlock = el('div', 'member-name-block');
  nameBlock.append(name);
  if (member.className || member.itemLevel) {
    const meta = el('span', 'member-meta');
    if (member.className) meta.append(el('span', 'member-class', member.className));
    if (member.itemLevel) meta.append(itemLevelBadge(member));
    nameBlock.append(meta);
  }
  identity.append(monogram(member.name), nameBlock);
  if (member.provisional) {
    const badge = el('button', 'provisional-badge', 'DA VERIFICARE');
    badge.type = 'button';
    badge.title = 'Importato da Guilds of WoW come DPS provvisorio. Clicca per confermare il ruolo attuale.';
    badge.addEventListener('click', () => { delete member.provisional; save(); renderMembers(); });
    identity.append(badge);
  }
  const role = selectInput(engine.ROLES.map(value => [value, roleNames[value]]), member.role, value => {
    member.role = value;
    delete member.provisional;
    if (member.offSpec === value) member.offSpec = null;
    if (value === 'DPS') member.fixed = false;
    invalidateDrafts();
  }, 'Main spec di ' + member.name);
  const offSpec = selectInput([['', '—'], ...engine.ROLES.filter(value => value !== member.role).map(value => [value, roleNames[value]])],
    member.offSpec || '', value => {
      member.offSpec = value || null;
      delete member.provisional;
      invalidateDrafts();
    }, 'Off Spec di ' + member.name);
  offSpec.classList.add('offspec-select');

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
    renderMembers();
  });
  fixedWrap.append(fixed);

  const priority = el('input');
  priority.type = 'number';
  priority.min = '0';
  priority.max = '999';
  priority.step = '1';
  priority.required = true;
  priority.value = String(member.priority);
  priority.title = member.role === 'DPS' ? 'Punti DPS' : 'Precedenza tra i titolari';
  priority.setAttribute('aria-label', 'Punti o precedenza di ' + member.name);
  priority.addEventListener('change', () => {
    if (priority.checkValidity() && Number.isInteger(priority.valueAsNumber)) {
      member.priority = priority.valueAsNumber;
      save();
      renderLeaderboard();
    } else {
      priority.reportValidity();
      priority.value = String(member.priority);
    }
  });

  const actions = el('div', 'member-actions');
  const editButton = el('button', 'member-edit', 'Modifica');
  editButton.type = 'button';
  editButton.setAttribute('aria-label', 'Modifica il nome di ' + member.name);
  editButton.addEventListener('click', () => openRenameDialog(member.name));
  const removeButton = el('button', 'member-remove', 'Rimuovi');
  removeButton.type = 'button';
  removeButton.setAttribute('aria-label', 'Rimuovi ' + member.name + ' dalla gilda');
  removeButton.addEventListener('click', () => removeGuildMember(member.name));
  actions.append(editButton, removeButton);

  row.append(identity, role, offSpec, fixedWrap, priority, actions);
  return row;
}

function renderMembers() {
  renderMemberStats();
  const query = fold(memberSearch.value.trim());
  const roleFilter = memberRoleFilter.value;
  const shown = state.members
    .filter(member => (roleFilter === 'ALL' || (roleFilter === 'PROVISIONAL' ? member.provisional : member.role === roleFilter)) &&
      fold(member.name).includes(query))
    .sort((a, b) => engine.ROLES.indexOf(a.role) - engine.ROLES.indexOf(b.role) || a.name.localeCompare(b.name, 'it'));
  $('#member-empty').hidden = shown.length > 0;
  $('#member-empty').textContent = state.members.length ? 'Nessun membro corrisponde alla ricerca.' : 'Nessun membro registrato: aggiungi il primo personaggio o sincronizza Guilds of WoW.';
  membersList.replaceChildren(...shown.map(memberRow));
}

function openRenameDialog(name) {
  nameBeingEdited = name;
  renameInput.value = name;
  renameError.textContent = '';
  renameDialog.showModal();
  renameInput.select();
}

const renameErrors = {
  'invalid-name': 'Inserisci un nome da 1 a 60 caratteri.',
  duplicate: 'Esiste già un personaggio con questo nome.',
  'historical-duplicate': 'Questo nome è già utilizzato nello storico di un altro personaggio.',
  'not-found': 'Il personaggio non è più presente.',
};
renameForm.addEventListener('submit', event => {
  event.preventDefault();
  if (!nameBeingEdited) return;
  const oldName = nameBeingEdited;
  const result = memberManager.renameMember(state, oldName, renameInput.value);
  if (!result.ok) {
    renameError.textContent = renameErrors[result.reason] || 'Impossibile modificare il nome.';
    return;
  }
  renameDialog.close();
  if (result.unchanged) return;
  memberSearch.value = '';
  save();
  renderActive();
  notify(`Personaggio rinominato da “${oldName}” a “${result.name}”.`);
});
$('#rename-cancel').addEventListener('click', () => renameDialog.close());
renameDialog.addEventListener('close', () => { nameBeingEdited = null; });

function removeGuildMember(name) {
  const pending = Object.entries(state.raids)
    .filter(([, raid]) => raid.confirmed && !raid.completed &&
      ['available', 'selected', 'attended'].some(key => Array.isArray(raid[key]) && raid[key].includes(name)))
    .map(([day]) => day);
  if (pending.length) {
    notify(`${name} è presente in un raid confermato (${pending.join(', ')}). Riapri prima il roster per rimuoverlo.`, 'error');
    return;
  }
  if (!window.confirm(`Rimuovere “${name}” dai membri della gilda?\n\nSarà eliminato dalle disponibilità e dalle bozze dei raid. Lo storico dei raid conclusi resterà invariato.`)) return;
  const result = memberManager.removeMember(state, name);
  if (!result.ok) {
    notify('Impossibile rimuovere ' + name + '. Aggiorna la schermata e riprova.', 'error');
    return;
  }
  save();
  renderActive();
  notify(`Personaggio “${name}” rimosso dalla gilda.`);
}

function renderLeaderboard() {
  const dps = state.members.filter(member => member.role === 'DPS')
    .sort((a, b) => engine.compareDps(a, b, state.raids))
    .map(member => ({ member, raids: attendanceCount(member.name) }));
  if (dps.length === 0) {
    leaderboard.replaceChildren(el('div', 'empty-history', 'Non ci sono ancora DPS registrati.'));
    return;
  }
  leaderboard.replaceChildren(...dps.map(({ member, raids }, index) => {
    const row = el('div', 'leaderboard-row');
    const who = el('div', 'leaderboard-who');
    who.append(el('span', 'leaderboard-name', member.name),
      el('span', 'leaderboard-participation', raids + ' raid · ultimo: ' + lastRaidLabel(member.name)));
    row.append(el('span', 'leaderboard-position', '#' + (index + 1)), who, el('span', 'leaderboard-score', member.priority + ' pt'));
    return row;
  }));
}

// ---------- Raid ----------

function checkbox(name, checked, disabled, onChange, note = '', extra = null) {
  const label = el('label', 'choice');
  const input = el('input');
  input.type = 'checkbox';
  input.checked = checked;
  input.disabled = disabled;
  input.setAttribute('aria-label', name + (note ? ' - ' + note : ''));
  input.addEventListener('change', () => { onChange(input.checked); save(); renderRaid(); });
  label.append(input, el('span', 'choice-name', name));
  if (extra) label.append(extra);
  if (note) label.append(el('small', '', note));
  return label;
}

function renderUpcoming() {
  const list = $('#upcoming-list');
  const today = todayString();
  const entries = Object.entries(state.raids)
    .filter(([day, raid]) => !isBlankRaid(raid) && (day >= today || (raid.confirmed && !raid.completed)))
    .sort((a, b) => a[0].localeCompare(b[0]))
    .slice(0, 14);
  if (!entries.length) {
    list.replaceChildren(el('div', 'upcoming-empty', 'Nessun raid in programma. Scegli una data qui sotto oppure sincronizza Guilds of WoW.'));
    return;
  }
  list.replaceChildren(...entries.map(([day, raid]) => {
    const chip = el('button', 'raid-chip' + (day === date.value ? ' active' : '') + (day < today ? ' raid-chip-past' : ''));
    chip.type = 'button';
    chip.setAttribute('role', 'listitem');
    const info = raidStatus(raid);
    const head = el('span', 'raid-chip-date');
    head.append(el('span', '', dateFormat.format(asDate(day)) + (raid.wowCalendar?.time ? ' · ' + raid.wowCalendar.time : '')));
    const tag = el('span', 'status-tag', day < today && info.key === 'confirmed' ? 'Da concludere' : info.label);
    tag.dataset.status = info.key;
    head.append(tag);
    const meta = el('span', 'raid-chip-meta', (raid.available?.length || 0) + ' disponibili · ' + raid.size + ' posti');
    chip.append(head, el('span', 'raid-chip-title', raidTitle(raid)), meta);
    chip.title = longDateFormat.format(asDate(day)) + ' — ' + raidTitle(raid);
    chip.addEventListener('click', () => { date.value = day; renderRaid(); });
    return chip;
  }));
  list.querySelector('.raid-chip.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function renderAvailability(raid) {
  const available = new Set(raid.available);
  const locked = raid.confirmed || raid.completed;
  const rsvp = rsvpLookup(raid);
  $('#availability-count').textContent = String(raid.available.length);
  $('#available-total').textContent = raid.available.length + ' disponibili';
  $('#availability-all').disabled = locked || state.members.length === 0;
  $('#availability-none').disabled = locked || raid.available.length === 0;
  $('#availability-help').textContent = raid.wowCalendar
    ? 'Compilata da Guilds of WoW: solo gli RSVP «Attending» sono disponibili. Puoi correggerla a mano finché il roster non è confermato.'
    : 'Spunta chi ha confermato la presenza. Gli eventi Guilds of WoW compilano questa lista in automatico.';
  const blocks = engine.ROLES.map(role => {
    const block = el('section', 'availability-role');
    const roleMembers = state.members.filter(member => member.role === role).sort((a, b) => a.name.localeCompare(b.name, 'it'));
    const heading = el('h4', '', roleNames[role]);
    heading.append(el('span', '', roleMembers.filter(member => available.has(member.name)).length + ' / ' + roleMembers.length));
    block.append(heading);
    if (roleMembers.length === 0) block.append(el('p', 'availability-empty', 'Nessun membro per questo ruolo.'));
    for (const member of roleMembers) {
      const answer = rsvp(member);
      const badge = answer === 2 ? el('span', 'rsvp', 'FORSE') : null;
      const note = [member.fixed ? 'Titolare' : '', member.offSpec ? 'Off ' + roleNames[member.offSpec] : ''].filter(Boolean).join(' · ');
      block.append(paintClass(checkbox(member.name, available.has(member.name), locked, checked => {
        if (checked && !raid.available.includes(member.name)) raid.available.push(member.name);
        if (!checked) raid.available = raid.available.filter(name => name !== member.name);
        resetDraft(raid);
      }, note, badge), member));
    }
    return block;
  });
  availability.replaceChildren(...blocks);
}

function itemLevelBadge(member) {
  const badge = el('span', 'ilvl-badge', 'ilvl ' + member.itemLevel);
  badge.title = 'Item level medio equipaggiato (da Guilds of WoW)';
  return badge;
}

function roleEntry(member, { reserve, raid, role, full }) {
  const attended = raid.completed && raid.attended.includes(member.name);
  const row = paintClass(el('div', 'role-entry' + (reserve ? ' reserve' : '') + (attended ? ' is-attended' : '')), member);
  const name = el('span', 'role-entry-name', member.name);
  name.title = member.className ? member.name + ' · ' + member.className : member.name;
  row.append(monogram(member.name), name);
  if (member.itemLevel) row.append(itemLevelBadge(member));
  if (role !== member.role) row.append(el('span', 'offspec-badge', 'OFF SPEC'));
  if (member.fixed && role !== 'DPS' && role === member.role) {
    const star = el('span', 'entry-meta entry-star', '★');
    star.title = 'Titolare fisso';
    row.append(star);
  } else if (role === 'DPS') {
    const points = el('span', 'entry-meta', member.priority + ' pt');
    points.title = 'Punteggio di priorità · ultimo raid: ' + lastRaidLabel(member.name);
    row.append(points);
  }
  if (!raid.confirmed && !raid.completed && raid.proposed) {
    const button = el('button', 'role-entry-action' + (reserve ? ' add' : ''), reserve ? '+ Aggiungi' : '− Rimuovi');
    button.type = 'button';
    button.disabled = reserve && full;
    button.title = reserve ? (full ? 'Rimuovi prima un giocatore dello stesso ruolo' : 'Inserisci nel roster come ' + roleNames[role]) : 'Sposta fra le riserve';
    button.setAttribute('aria-label', (reserve ? 'Aggiungi ' : 'Rimuovi ') + member.name);
    button.addEventListener('click', () => {
      if (reserve) {
        const composition = engine.compositionFor(raid);
        // Count with assigned roles: an Off Spec Tank occupies a Tank slot, not a DPS one.
        const counts = engine.countByRole(raid.selected, state.members, raid.assignedRoles);
        if (raid.selected.includes(member.name) || counts[role] >= composition[role]) return;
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
  const selectedNames = raid.proposed ? raid.selected : [];
  const counts = engine.countByRole(selectedNames, state.members, raid.assignedRoles);
  const available = new Set(raid.available);
  const selectedSet = new Set(selectedNames);
  for (const role of engine.ROLES) {
    const cap = valid ? composition[role] : 0;
    const selected = selectedNames.map(name => memberManager.historicalMember(state, raid, name))
      .filter(member => member && engine.assignedRole(member, raid) === role);
    const reserves = state.members.filter(member => available.has(member.name) && !selectedSet.has(member.name) &&
      (member.role === role || (role !== 'DPS' && member.offSpec === role)))
      .sort((a, b) => role === 'DPS' ? engine.compareDps(a, b, state.raids)
        : (a.role === role ? 0 : 1) - (b.role === role ? 0 : 1) || b.priority - a.priority || a.name.localeCompare(b.name, 'it'));
    const counter = $('#count-' + role.toLowerCase());
    counter.textContent = counts[role] + ' / ' + (cap || '—');
    counter.classList.toggle('full', !!cap && counts[role] >= cap);

    const nodes = [];
    if (raid.proposed) {
      const heading = el('div', 'role-list-label');
      heading.append(el('span', '', 'Selezionati'), el('span', '', selected.length + ' / ' + (cap || '—')));
      nodes.push(heading);
      if (selected.length === 0) nodes.push(el('div', 'empty-slot', 'Nessun giocatore selezionato'));
      for (const member of selected) nodes.push(roleEntry(member, { reserve: false, raid, role, full: false }));
    }
    const reserveSection = el('div', raid.proposed ? 'role-spacer' : 'role-spacer role-spacer-first');
    const reserveHeading = el('div', 'role-list-label');
    reserveHeading.append(el('span', '', raid.proposed ? 'Riserve' : 'Disponibili'), el('span', '', String(reserves.length)));
    reserveSection.append(reserveHeading);
    if (reserves.length === 0) reserveSection.append(el('div', 'empty-slot', raid.proposed ? 'Nessuna riserva' : 'Nessun disponibile per questo ruolo'));
    for (const member of reserves) reserveSection.append(roleEntry(member, { reserve: true, raid, role, full: counts[role] >= cap }));
    nodes.push(reserveSection);
    roleContainers[role].replaceChildren(...nodes);
  }
  const rosterValid = raid.proposed && engine.validRoster(state.members, raid);
  validationStatus.className = 'summary-validation' + (rosterValid || raid.confirmed || raid.completed ? ' valid' : raid.proposed ? ' invalid' : '');
  let missingText = '';
  if (raid.proposed && !rosterValid && valid) {
    const missing = engine.ROLES.filter(role => counts[role] < composition[role]).map(role => (composition[role] - counts[role]) + ' ' + roleNames[role]);
    missingText = missing.length ? '⚠ Mancano ' + missing.join(', ') : '⚠ Composizione non valida';
  }
  validationStatus.textContent = raid.completed ? '✓ Raid concluso'
    : raid.confirmed ? '✓ Roster confermato'
      : rosterValid ? '✓ Composizione valida'
        : raid.proposed ? missingText || '⚠ Composizione incompleta' : 'In attesa del roster';
  $('#roster-tip').textContent = raid.completed ? 'Raid concluso: punti aggiornati, consulta lo storico.'
    : raid.confirmed ? 'Roster bloccato. Registra le presenze effettive e concludi il raid.'
      : raid.proposed ? 'Sostituisci i giocatori con + e −, rispettando i posti di ogni ruolo.'
        : raid.available.length ? 'Pronto: genera una proposta di roster.' : 'Segna i disponibili nella scheda “Disponibilità”.';
}

function renderAttendance(raid) {
  const visible = raid.confirmed || raid.completed;
  attendancePanel.hidden = !visible;
  if (!visible) { attendanceList.replaceChildren(); return; }
  complete.hidden = raid.completed;
  $('#attendance-help').textContent = raid.completed
    ? 'Presenze registrate. I punti sono già stati aggiornati e non verranno modificati una seconda volta.'
    : 'Spunta chi ha effettivamente partecipato, incluse eventuali sostituzioni. I punti si aggiornano soltanto alla conclusione del raid.';
  const available = new Set(raid.available);
  const attended = new Set(raid.attended);
  const ordered = state.members.filter(member => available.has(member.name));
  // Former guild members stay visible (read-only) in completed raids.
  if (raid.completed) {
    for (const name of raid.attended) {
      if (!ordered.some(member => member.name === name)) {
        const historical = memberManager.historicalMember(state, raid, name);
        if (historical) ordered.push(historical);
      }
    }
  }
  const selected = new Set(raid.selected);
  ordered.sort((a, b) => Number(selected.has(b.name)) - Number(selected.has(a.name)) ||
    engine.ROLES.indexOf(engine.assignedRole(a, raid)) - engine.ROLES.indexOf(engine.assignedRole(b, raid)) || a.name.localeCompare(b.name, 'it'));
  attendanceList.replaceChildren(...ordered.filter(member => !raid.completed || attended.has(member.name)).map(member => {
    const role = selected.has(member.name) ? engine.assignedRole(member, raid) : member.role;
    return paintClass(checkbox(member.name, attended.has(member.name), raid.completed, checked => {
      if (checked && !raid.attended.includes(member.name)) raid.attended.push(member.name);
      if (!checked) raid.attended = raid.attended.filter(name => name !== member.name);
    }, roleNames[role] + (selected.has(member.name) ? '' : ' · riserva')), member);
  }));
}

function renderRaid() {
  renderUpcoming();
  if (!date.value) {
    status.textContent = 'Scegli una data';
    generate.disabled = true;
    confirmButton.disabled = true;
    return;
  }
  const raid = currentRaid();
  const valid = engine.validComposition(raid);
  const composition = engine.compositionFor(raid);
  const locked = raid.confirmed || raid.completed;
  const selectedCount = raid.proposed ? raid.selected.length : 0;

  $('#raid-available-metric').textContent = String(raid.available.length);
  $('#raid-selected-metric').textContent = selectedCount + ' / ' + raid.size;
  $('#raid-reserves-metric').textContent = String(Math.max(0, raid.available.length - selectedCount));
  $('#raid-event').textContent = raidTitle(raid) + (raid.wowCalendar?.time ? ' · ' + raid.wowCalendar.time : '');
  $('#raid-event').title = raid.wowCalendar ? 'Evento Guilds of WoW #' + raid.wowCalendar.id : 'Raid creato manualmente';

  size.value = String(raid.size);
  size.disabled = locked;
  $('#composition-editor').hidden = raid.size !== 40;
  for (const role of engine.ROLES) {
    targets[role].value = raid.size === 40 ? (raid.composition?.[role] ?? '') : composition[role];
    targets[role].disabled = locked;
  }
  $('#composition-summary').textContent = valid
    ? `${composition.TANK} Tank · ${composition.HEALER} Healer · ${composition.DPS} DPS`
    : 'Configura i ruoli (totale 40)';

  generate.hidden = locked;
  generate.disabled = locked || !valid || raid.available.length === 0;
  generate.lastChild.textContent = raid.proposed ? ' Rigenera roster' : ' Genera roster';
  confirmButton.hidden = locked;
  confirmButton.disabled = !raid.proposed || !engine.validRoster(state.members, raid);
  reopen.hidden = !raid.confirmed || raid.completed;
  const info = raidStatus(raid);
  status.textContent = info.key === 'draft' ? 'Bozza · ' + raid.selected.length + '/' + raid.size : info.label;
  status.className = 'roster-status ' + (locked ? 'status-ok' : raid.proposed ? 'status-warn' : '');

  renderAvailability(raid);
  renderRoleCards(raid, composition, valid);
  renderAttendance(raid);
}

// ---------- History ----------

function renderHistory() {
  const entries = Object.entries(state.raids)
    .filter(([, raid]) => raid.proposed || raid.confirmed || raid.completed)
    .sort((a, b) => b[0].localeCompare(a[0]));
  $('#history-total').textContent = String(entries.length);
  $('#history-completed').textContent = String(entries.filter(([, raid]) => raid.completed).length);
  $('#history-confirmed').textContent = String(entries.filter(([, raid]) => raid.confirmed && !raid.completed).length);
  $('#history-drafts').textContent = String(entries.filter(([, raid]) => !raid.confirmed && !raid.completed).length);
  if (entries.length === 0) {
    historyList.replaceChildren(el('div', 'empty-history', 'Nessun raid registrato. Genera un roster dalla pagina Gestione raid per iniziare lo storico.'));
    return;
  }
  historyList.replaceChildren(...entries.map(([day, raid]) => {
    const article = el('article', 'history-card');
    const main = el('div', 'history-card-main');
    const info = el('div');
    const title = el('div', 'history-card-title', longDateFormat.format(asDate(day)));
    title.append(el('small', '', raidTitle(raid) + (raid.wowCalendar?.time ? ' · ' + raid.wowCalendar.time : '')));
    const members = (raid.selected || []).map(name => memberManager.historicalMember(state, raid, name)).filter(Boolean);
    const counts = engine.countByRole(raid.selected || [], members, raid.assignedRoles);
    const attendedCount = (raid.attended || []).length;
    info.append(title, el('div', 'history-card-desc', `${raid.size} posti · ${counts.TANK} Tank · ${counts.HEALER} Healer · ${counts.DPS} DPS` +
      (raid.completed ? ` · ${attendedCount} presenti` : '')));
    const actions = el('div', 'history-card-actions');
    const statusInfo = raidStatus(raid);
    const tag = el('span', 'status-tag', statusInfo.label);
    tag.dataset.status = statusInfo.key;
    const open = el('button', 'btn btn-gold-outline btn-small', 'Apri roster');
    open.type = 'button';
    open.addEventListener('click', () => { date.value = day; setView('raid'); setTab('roster'); });
    actions.append(tag, open);
    main.append(info, actions);

    const details = el('details', 'history-details');
    details.append(el('summary', '', 'Partecipanti, presenze e punti'));
    const content = el('div', 'history-details-content');
    const selectedText = (raid.selected || []).map(name => {
      const member = memberManager.historicalMember(state, raid, name);
      return member && engine.assignedRole(member, raid) !== member.role ? `${name} (Off Spec ${roleNames[engine.assignedRole(member, raid)]})` : name;
    }).join(' · ');
    const block = (heading, text) => { const box = el('div'); box.append(el('strong', '', heading), el('p', '', text)); return box; };
    const changes = Array.isArray(raid.scoreChanges) ? raid.scoreChanges : [];
    content.append(
      block('Roster selezionato', selectedText || 'Nessuno'),
      block('Presenze effettive', raid.completed ? ((raid.attended || []).join(' · ') || 'Nessuna presenza registrata') : 'Disponibili dopo la conclusione del raid'),
      block('Variazioni punti DPS', raid.completed ? (changes.map(change => `${change.name} ${change.before}→${change.after}`).join(' · ') || 'Nessuna variazione') : '—'),
    );
    details.append(content);
    article.append(main, details);
    return article;
  }));
}

// ---------- Store API (used by cloud-ui.js and gow-ui.js) ----------

function validSnapshot(next) {
  return !!next && Array.isArray(next.members) && !!next.raids && typeof next.raids === 'object' && !Array.isArray(next.raids);
}
window.WarCouncilStore = {
  snapshot: () => persistable(),
  setSaveHandler: handler => { saveHandler = handler; },
  applyCalendarSnapshot(next) {
    if (!validSnapshot(next)) throw new Error('Dati calendario non validi.');
    state.members = normalizeMembers(next.members);
    state.raids = normalizeRaids(next.raids);
    save('auto');
    renderActive();
  },
  replace(next) {
    if (!validSnapshot(next)) throw new Error('Dati di gilda non validi.');
    state.members = normalizeMembers(next.members);
    state.raids = normalizeRaids(next.raids);
    offlineWarned = false;
    renderActive();
  },
  selectDate(day) {
    if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return;
    date.value = day;
    setView('raid');
  },
};

// ---------- Event wiring ----------

memberForm.elements.fixed.disabled = true;
memberForm.elements.role.addEventListener('change', () => {
  const role = memberForm.elements.role.value;
  memberForm.elements.fixed.disabled = role === 'DPS';
  if (role === 'DPS') memberForm.elements.fixed.checked = false;
  if (memberForm.elements.offSpec.value === role) memberForm.elements.offSpec.value = '';
});
memberForm.addEventListener('submit', event => {
  event.preventDefault();
  const field = memberForm.elements.character;
  const name = field.value.trim();
  const role = memberForm.elements.role.value;
  const offSpec = memberForm.elements.offSpec.value;
  if (!name) memberError.textContent = 'Inserisci un nome valido.';
  else if (state.members.some(member => fold(member.name) === fold(name))) memberError.textContent = 'Questo personaggio è già presente.';
  else if (offSpec && offSpec === role) memberError.textContent = 'La Off Spec deve essere diversa dalla Main Spec.';
  else {
    state.members.push({ name, role, offSpec: offSpec || null, fixed: role !== 'DPS' && memberForm.elements.fixed.checked, priority: 0 });
    memberError.textContent = '';
    memberForm.reset();
    memberForm.elements.fixed.disabled = true;
    save();
    renderMembers();
    renderLeaderboard();
    notify(`“${name}” aggiunto come ${roleNames[role]}.`);
  }
  field.focus();
});
memberSearch.addEventListener('input', renderMembers);
memberRoleFilter.addEventListener('change', renderMembers);

for (const nav of $$('.nav-item')) nav.addEventListener('click', () => setView(nav.dataset.view));
for (const tab of $$('.tab')) {
  tab.addEventListener('click', () => setTab(tab.dataset.tab));
  tab.addEventListener('keydown', event => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    const tabs = $$('.tab');
    const next = tabs[(tabs.indexOf(tab) + (event.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
    setTab(next.dataset.tab);
    next.focus();
  });
}

date.addEventListener('change', renderRaid);
size.addEventListener('change', () => {
  const raid = currentRaid();
  if (raid.confirmed || raid.completed) return;
  raid.size = Number(size.value);
  raid.composition = raid.size === 40 ? { TANK: null, HEALER: null, DPS: null } : null;
  resetDraft(raid);
  save();
  renderRaid();
});
for (const role of engine.ROLES) targets[role].addEventListener('change', () => {
  const raid = currentRaid();
  if (raid.size !== 40 || raid.confirmed || raid.completed) return;
  raid.composition[role] = targets[role].value === '' ? null : Number(targets[role].value);
  resetDraft(raid);
  save();
  renderRaid();
});
$('#availability-all').addEventListener('click', () => {
  const raid = currentRaid();
  if (raid.confirmed || raid.completed) return;
  raid.available = state.members.map(member => member.name);
  resetDraft(raid);
  save();
  renderRaid();
});
$('#availability-none').addEventListener('click', () => {
  const raid = currentRaid();
  if (raid.confirmed || raid.completed || !raid.available.length) return;
  if (!window.confirm('Togliere tutti i giocatori dai disponibili di questo raid?')) return;
  raid.available = [];
  resetDraft(raid);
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
  const missing = proposal.missing ? engine.ROLES.filter(role => proposal.missing[role] > 0).map(role => proposal.missing[role] + ' ' + roleNames[role]) : [];
  if (missing.length) notify('Roster generato, ma mancano ' + missing.join(', ') + ' disponibili.', 'info');
});
confirmButton.addEventListener('click', () => {
  const raid = currentRaid();
  if (!raid.proposed || !engine.validRoster(state.members, raid) || raid.completed) return;
  raid.confirmed = true;
  raid.attended = [...raid.selected];
  save();
  renderRaid();
  notify('Roster confermato. Dopo il raid registra le presenze effettive.');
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
  if (!window.confirm('Concludere il raid? I punti DPS verranno aggiornati una sola volta e le presenze non saranno più modificabili.')) return;
  raid.scoreChanges = engine.scoreCompletedRaid(state.members, raid);
  raid.completed = true;
  save();
  renderRaid();
  notify('Raid concluso: ' + raid.scoreChanges.length + ' punteggi DPS aggiornati.');
});

setTab('roster');
setView('raid');
