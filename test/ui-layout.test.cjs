const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '../src/index.html'), 'utf8');
const javascript = fs.readFileSync(path.join(__dirname, '../src/roster.js'), 'utf8');

function sectionBefore(from, to) {
  const start = html.indexOf(`id="${from}"`);
  const end = html.indexOf(`id="${to}"`, start);
  assert.ok(start >= 0 && end > start, `${from} deve precedere ${to}`);
  return html.slice(start, end);
}

test('la sidebar offre tre schermate distinte', () => {
  for (const [view, title] of [['raid', 'Gestione raid'], ['members', 'Membri gilda'], ['history', 'Storico']]) {
    assert.match(html, new RegExp(`data-view="${view}"`));
    assert.match(html, new RegExp(`id="${view}-view"`));
    assert.match(html, new RegExp(`>${title}<`));
  }
  assert.equal((html.match(/class="view"/g) || []).length, 3);
});

test('le funzioni di gestione membri appartengono solo alla schermata Membri', () => {
  const raid = sectionBefore('raid-view','members-view');
  const members = sectionBefore('members-view','history-view');
  assert.doesNotMatch(raid, /id="member-form"|id="members-panel"|id="leaderboard"/);
  assert.match(members, /id="member-form"/);
  assert.match(members, /id="members-panel"/);
  assert.match(members, /id="leaderboard"/);
});

test('il raid mantiene la gestione dei roster e lo storico resta indipendente', () => {
  const raid = sectionBefore('raid-view','members-view');
  const history = html.slice(html.indexOf('id="history-view"'));
  for (const element of ['date', 'size', 'generate', 'confirm', 'roster-tank','roster-healer','roster-dps','availability','attendance-list']) {
    assert.match(raid, new RegExp(`id="${element}"`));
  }
  assert.match(history, /id="history-list"/);
  assert.match(history, /id="history-completed"/);
  assert.match(javascript, /function setView\(view\)/);
});

test('la pagina Membri offre rimozione esplicita e gestione conservativa dello storico', () => {
  const membersPage = sectionBefore('members-view','history-view');
  assert.match(membersPage, /AZIONI/);
  assert.match(javascript, /class|removeGuildMember\(member\.name\)/);
  assert.match(javascript, /window\.confirm/);
  assert.match(javascript, /memberManager\.removeMember\(state, name\)/);
});

test('il roster rende evidenti i pulsanti di rimozione e reinserimento', () => {
  assert.match(javascript, /reserve \? '\+ Aggiungi' : '− Rimuovi'/);
});

test('ogni ID usato dagli script esiste nella pagina', () => {
  const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map(match => match[1]));
  for (const file of ['roster.js', 'cloud-ui.js', 'gow-ui.js']) {
    const source = fs.readFileSync(path.join(__dirname, '../src', file), 'utf8');
    const used = [
      ...[...source.matchAll(/\$\('#([\w-]+)'\)/g)].map(match => match[1]),
      ...[...source.matchAll(/\$\('([\w-]+)'\)/g)].map(match => match[1]),
      ...[...source.matchAll(/getElementById\('([\w-]+)'\)/g)].map(match => match[1]),
    ];
    for (const id of used) assert.ok(ids.has(id), `${file} usa #${id}, assente in index.html`);
  }
});

test('la pagina carica solo script esistenti e la versione è coerente', () => {
  const pkg = require('../package.json');
  for (const [, src] of html.matchAll(/<script src="([^"]+)"/g)) {
    assert.ok(fs.existsSync(path.join(__dirname, '../src', src)), `script mancante: ${src}`);
  }
  assert.match(html, new RegExp(`v${pkg.version.replace(/\./g, '\\.')}<`));
});
test('i colori di classe ufficiali Blizzard hanno la precedenza su quelli di GoW', () => {
  const source = require('node:fs').readFileSync(require('node:path').join(__dirname, '../src/roster.js'), 'utf8');
  assert.match(source, /CLASS_COLORS\[String\(member\.className[^\]]*\] \|\| member\.classColor/);
  for (const [cls, hex] of [['warrior', '#c69b6d'], ['shaman', '#0070dd'], ['mage', '#3fc7eb'], ['warlock', '#8788ee'], ['priest', '#ffffff']]) {
    assert.match(source, new RegExp("'" + cls + "': '" + hex + "'"));
  }
});
