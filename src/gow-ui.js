/* Guilds of WoW panel: key setup, sync status and import into the roster archive. */
(function () {
  'use strict';
  const bridge = window.warCouncilGoW;
  const engine = window.WarCouncilCalendarImport;
  const store = window.WarCouncilStore;
  const ui = window.WarCouncilUI;
  const $ = id => document.getElementById(id);
  if (!engine || !store || !$('gow-dialog')) return;

  const dialog = $('gow-dialog');
  $('gow-open').addEventListener('click', () => dialog.showModal());
  $('gow-close').addEventListener('click', () => dialog.close());

  let latest = null;
  let lastSignature = null;
  let latestRoster = null;
  let lastRosterSignature = null;
  let configured = false;
  let updatedAt = null;
  const timeFormat = new Intl.DateTimeFormat('it-IT', { hour: '2-digit', minute: '2-digit' });

  function say(message, hasError = false) {
    $('gow-status').textContent = message;
    $('gow-status').classList.toggle('error', hasError);
  }
  function sidebar(text, mode) {
    $('gow-sidebar-status').textContent = text;
    $('gow-dot').dataset.mode = mode;
  }
  function showUpdated() {
    $('gow-updated').textContent = updatedAt ? 'Ultima lettura: ' + timeFormat.format(new Date(updatedAt)) +
      (latestRoster ? ` · ${latestRoster.members.length} personaggi di livello ${latestRoster.level} su ${latestRoster.total} in gilda` : '') +
      (latest ? ` · ${latest.loadedEvents} di ${latest.availableEvents} eventi futuri letti in questo ciclo` : '') : '';
  }
  const isCloudReady = () => !$('cloud-active').hidden;
  const localToday = () => {
    const now = new Date();
    return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  };

  function importCalendar() {
    if (!latest) return;
    if (!isCloudReady()) {
      say('Eventi GoW pronti: verranno importati appena sei connesso a Supabase.');
      sidebar('In attesa del cloud', 'pending');
      return;
    }
    const signature = JSON.stringify(latest);
    if (signature === lastSignature) return;
    try {
      const merged = engine.mergeCalendar(store.snapshot(), latest, localToday());
      lastSignature = signature;
      const report = merged.report;
      if (report.changed) store.applyCalendarSnapshot(merged.state);
      const parts = [];
      if (report.newRaids) parts.push(report.newRaids + (report.newRaids === 1 ? ' nuovo raid' : ' nuovi raid'));
      if (report.updatedRaids) parts.push(report.updatedRaids + ' aggiornati');
      if (report.newMembers) parts.push(report.newMembers + ' nuovi personaggi (DPS da verificare)');
      if (report.skippedConfirmed) parts.push(report.skippedConfirmed + ' confermati protetti');
      if (report.skippedMultiple) parts.push(report.skippedMultiple + ' eventi nella stessa data ignorati');
      const summary = parts.length ? parts.join(', ') : 'nessuna novità';
      say('Calendario sincronizzato: ' + summary + '.');
      sidebar('Sincronizzato ' + timeFormat.format(new Date()), 'online');
      if (report.changed) ui?.notify('Guilds of WoW: ' + summary + '.', 'info');
    } catch (error) {
      say('Importazione non riuscita: ' + (error.message || 'formato API inatteso.'), true);
      sidebar('Errore importazione', 'error');
    }
  }

  function importRoster() {
    if (!latestRoster || !isCloudReady()) return;
    const signature = JSON.stringify(latestRoster);
    if (signature === lastRosterSignature) return;
    try {
      const merged = engine.mergeRoster(store.snapshot(), latestRoster);
      lastRosterSignature = signature;
      const report = merged.report;
      if (!report.changed) return;
      store.applyCalendarSnapshot(merged.state);
      const parts = [];
      if (report.newMembers) parts.push(report.newMembers + (report.newMembers === 1 ? ' nuovo personaggio' : ' nuovi personaggi'));
      if (report.confirmedMembers) parts.push(report.confirmedMembers + ' «da verificare» aggiornati con il ruolo GoW');
      // Item level changes alone are routine: applied silently.
      if (parts.length) ui?.notify(`Roster GoW (livello ${latestRoster.level}): ${parts.join(', ')}.`, 'info');
    } catch (error) {
      say('Importazione roster non riuscita: ' + (error.message || 'formato API inatteso.'), true);
      sidebar('Errore importazione', 'error');
    }
  }

  function updateStatus(data) {
    if (!data) return;
    configured = !!data.configured;
    if (data.updatedAt) updatedAt = data.updatedAt;
    // The roster goes first, so RSVPs land on characters that already have their GoW role.
    if (data.roster) {
      latestRoster = data.roster;
      importRoster();
    }
    if (data.busy) {
      say('Lettura degli eventi in corso (richieste scaglionate per rispettare i limiti API)…');
      sidebar('Sincronizzazione…', 'busy');
      return;
    }
    if (data.error) {
      const wait = data.retryAfterSeconds > 0 ? ` Riprova tra circa ${data.retryAfterSeconds} secondi.` : '';
      say(data.error + wait, true);
      sidebar(configured ? 'Errore di sincronizzazione' : 'Non collegato', configured ? 'error' : 'off');
      showUpdated();
      return;
    }
    if (data.calendar) {
      latest = data.calendar;
      lastSignature = null;
      showUpdated();
      importCalendar();
      return;
    }
    say(configured ? 'GoW collegato. Avvia la sincronizzazione degli eventi.' : 'Inserisci la chiave API di Guilds of WoW per sincronizzare il calendario.');
    sidebar(configured ? 'Collegato' : 'Non collegato', configured ? 'pending' : 'off');
    showUpdated();
  }

  async function runSync() {
    const data = await bridge.sync();
    if (data.busy) say('Una sincronizzazione è già in corso.');
    else if (data.cooldown) say(`Sincronizzazione limitata per rispettare GoW: riprova tra ${data.retryAfterSeconds || 60} secondi.`);
    else updateStatus(data);
  }

  if (!bridge) {
    say('Integrazione Guilds of WoW non disponibile in questa finestra.', true);
    $('gow-sync').disabled = true;
    $('gow-connect').disabled = true;
    return;
  }

  bridge.onUpdate(updateStatus);
  $('gow-connect').addEventListener('click', async () => {
    try {
      await bridge.configure($('gow-key').value.trim());
      $('gow-key').value = '';
      say('Chiave salvata sul PC. Lettura API in corso…');
      await runSync();
    } catch (error) {
      say(error.message || 'Connessione GoW non riuscita.', true);
    }
  });
  $('gow-sync').addEventListener('click', async () => {
    try { await runSync(); } catch (error) { say(error.message || 'Sincronizzazione GoW non riuscita.', true); }
  });
  window.addEventListener('warcouncil:cloud-ready', () => {
    lastSignature = null;
    lastRosterSignature = null;
    importRoster();
    importCalendar();
  });
  bridge.status().then(updateStatus).catch(error => say(error.message, true));
})();
