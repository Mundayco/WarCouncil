const storageKey = 'warcouncil-rosters-v1';
const state = JSON.parse(localStorage.getItem(storageKey) || '{"members":[],"raids":{}}');

const memberForm = document.querySelector('#member-form');
const memberError = document.querySelector('#member-error');
const members = document.querySelector('#members');
const date = document.querySelector('#date');
const capacity = document.querySelector('#capacity');
const availability = document.querySelector('#availability');
const roster = document.querySelector('#roster');
const status = document.querySelector('#status');
const generate = document.querySelector('#generate');
const confirm = document.querySelector('#confirm');
const reopen = document.querySelector('#reopen');

const now = new Date();
const localNow = new Date(now.getTime() - now.getTimezoneOffset() * 60_000);
date.value = localNow.toISOString().slice(0, 10);

function currentRaid() {
  return state.raids[date.value] ??= { capacity: 25, available: [], selected: [], proposed: false, confirmed: false };
}

function save() {
  localStorage.setItem(storageKey, JSON.stringify(state));
}

function memberCheckbox(member, checked, disabled, onChange) {
  const label = document.createElement('label');
  label.className = 'choice';
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.checked = checked;
  input.disabled = disabled;
  input.addEventListener('change', () => {
    onChange(input.checked);
    save();
    renderRaid();
  });
  label.append(input, document.createTextNode(member.name));
  return label;
}

function renderMembers() {
  members.replaceChildren();
  for (const member of state.members) {
    const row = document.createElement('div');
    row.className = 'member';
    const name = document.createElement('span');
    name.textContent = member.name;
    const label = document.createElement('label');
    label.textContent = 'Priorità ';
    const priority = document.createElement('input');
    priority.type = 'number';
    priority.min = '0';
    priority.max = '999';
    priority.required = true;
    priority.value = member.priority;
    priority.setAttribute('aria-label', 'Priorità di ' + member.name);
    priority.addEventListener('change', () => {
      if (priority.checkValidity()) {
        member.priority = priority.valueAsNumber;
        save();
      } else {
        priority.reportValidity();
        priority.value = member.priority;
      }
    });
    label.append(priority);
    row.append(name, label);
    members.append(row);
  }
}

function renderRaid() {
  availability.replaceChildren();
  roster.replaceChildren();
  const hasDate = date.value !== '';
  capacity.disabled = !hasDate;
  generate.disabled = true;
  confirm.disabled = true;
  confirm.hidden = false;
  reopen.hidden = true;
  if (!hasDate) {
    status.textContent = 'Scegli la data del raid.';
    return;
  }

  const raid = currentRaid();
  capacity.value = raid.capacity;
  capacity.disabled = raid.confirmed;
  generate.disabled = raid.confirmed || raid.available.length === 0;
  confirm.hidden = raid.confirmed;
  confirm.disabled = !raid.proposed || raid.selected.length === 0;
  reopen.hidden = !raid.confirmed;

  const available = new Set(raid.available);
  const selected = new Set(raid.selected);
  if (state.members.length === 0) availability.textContent = 'Aggiungi un membro per registrare la sua disponibilità.';

  for (const member of state.members) {
    availability.append(memberCheckbox(member, available.has(member.name), raid.confirmed, (checked) => {
      if (checked) {
        raid.available.push(member.name);
      } else {
        raid.available = raid.available.filter(name => name !== member.name);
        raid.selected = raid.selected.filter(name => name !== member.name);
      }
    }));
  }

  if (!raid.proposed) {
    status.textContent = 'Segna i presenti e genera una proposta.';
    return;
  }

  const count = raid.selected.length + ' / ' + raid.capacity + ' posti';
  status.textContent = raid.confirmed ? 'Roster confermato · ' + count : 'Bozza · ' + count;
  for (const member of state.members.filter(member => available.has(member.name))) {
    const included = selected.has(member.name);
    if (raid.confirmed && !included) continue;
    roster.append(memberCheckbox(member, included, raid.confirmed || (!included && selected.size >= raid.capacity), (checked) => {
      raid.selected = checked
        ? [...raid.selected, member.name]
        : raid.selected.filter(name => name !== member.name);
    }));
  }
}

memberForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const field = memberForm.elements.character;
  const name = field.value.trim();
  if (!name || state.members.some(member => member.name.toLocaleLowerCase('it') === name.toLocaleLowerCase('it'))) {
    memberError.textContent = name ? 'Questo membro è già presente.' : 'Inserisci il nome del personaggio.';
    field.focus();
    return;
  }
  memberError.textContent = '';
  state.members.push({ name, priority: 0 });
  save();
  memberForm.reset();
  renderMembers();
  renderRaid();
  field.focus();
});

date.addEventListener('change', renderRaid);
capacity.addEventListener('change', () => {
  const raid = currentRaid();
  if (!capacity.checkValidity() || capacity.valueAsNumber < raid.selected.length) {
    status.textContent = 'Inserisci da 1 a 100 posti e rimuovi prima eventuali partecipanti in eccesso.';
    capacity.value = raid.capacity;
    return;
  }
  raid.capacity = capacity.valueAsNumber;
  save();
  renderRaid();
});

generate.addEventListener('click', () => {
  const raid = currentRaid();
  raid.selected = state.members
    .filter(member => raid.available.includes(member.name))
    .sort((first, second) => second.priority - first.priority || first.name.localeCompare(second.name, 'it'))
    .slice(0, raid.capacity)
    .map(member => member.name);
  raid.proposed = true;
  save();
  renderRaid();
});

confirm.addEventListener('click', () => {
  currentRaid().confirmed = true;
  save();
  renderRaid();
});

reopen.addEventListener('click', () => {
  currentRaid().confirmed = false;
  save();
  renderRaid();
});

renderMembers();
renderRaid();
