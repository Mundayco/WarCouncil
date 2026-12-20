/* WarCouncil guild cloud sync. Local data stays untouched until explicit import. */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const api = new window.WarCouncilCloudApi.CloudApi();
  const store = window.WarCouncilStore;
  const oldLocalKey = 'warcouncil-rosters-v1';
  const configKey = 'warcouncil-cloud-config-v1';
  const guildCacheKey = id => 'warcouncil-cloud-cache-' + id;
  const pendingKey = id => 'warcouncil-cloud-pending-' + id;
  let guilds = [];
  let guildId = null;
  let revision = null;
  let active = false;
  let dirty = false;
  let conflict = false;
  let saving = false;
  let changeId = 0;
  let saveTimer = null;
  let pollTimer = null;
  let requested = null;
  let preview = null;
  // True while every unsent change came from an automatic calendar import.
  let autoOnly = false;
  const notify = (text, type) => window.WarCouncilUI?.notify(text, type);

  const hasData = data => !!data && ((Array.isArray(data.members) && data.members.length > 0) ||
    (data.raids && Object.values(data.raids).some(raid => raid && (raid.proposed || raid.confirmed || raid.completed))));
  const clone = data => JSON.parse(JSON.stringify(data));
  function errorText(error) { return String(error && error.message || error || 'Errore sconosciuto.'); }
  function message(text, isError = false) {
    $('cloud-message').textContent = text;
    $('cloud-message').classList.toggle('error', isError);
  }
  function setStatus(text, mode) {
    $('cloud-status').textContent = text;
    $('cloud-status').dataset.mode = mode;
    $('cloud-dot').dataset.mode = mode;
  }
  async function guarded(fn) {
    try { message(''); await fn(); }
    catch (error) { message(errorText(error), true); }
  }
  function localSource() {
    try { return JSON.parse(localStorage.getItem(oldLocalKey) || '{}'); } catch { return {}; }
  }
  function pendingSource(id) {
    try { return JSON.parse(localStorage.getItem(pendingKey(id)) || 'null'); } catch { return null; }
  }
  function backup(id, data) {
    const key = 'warcouncil-backup-' + id + '-' + Date.now();
    localStorage.setItem(key, JSON.stringify(data));
    return key;
  }
  function resetSync() {
    clearInterval(pollTimer);
    clearTimeout(saveTimer);
    pollTimer = null;
    saveTimer = null;
    store.setSaveHandler(null);
    active = false;
    guildId = null;
    revision = null;
    dirty = false;
    conflict = false;
    saving = false;
    autoOnly = false;
  }
  function reloadLocal() {
    resetSync();
    store.replace(localSource(), oldLocalKey);
    setStatus('Salvataggio locale', 'local');
  }
  function connected() { setStatus(conflict ? 'Conflitto: rileggi il cloud' : dirty ? 'Da sincronizzare…' : 'Sincronizzato', conflict ? 'error' : dirty ? 'pending' : 'online'); }
  function enableCloud(id, rev, data) {
    resetSync();
    guildId = id;
    revision = rev;
    active = true;
    store.replace(data, guildCacheKey(id));
    store.setSaveHandler(changed);
    localStorage.removeItem(pendingKey(id));
    $('cloud-preview').hidden = true;
    $('cloud-active').hidden = false;
    window.dispatchEvent(new Event('warcouncil:cloud-ready'));
    connected();
    pollTimer = setInterval(() => { if (!active) return; if (dirty) void flush(); else void poll(); }, 12000);
  }
  function changed(origin) {
    if (!active) return;
    changeId++;
    autoOnly = dirty ? autoOnly && origin === 'auto' : origin === 'auto';
    dirty = true;
    localStorage.setItem(pendingKey(guildId), JSON.stringify({ revision, state: store.snapshot() }));
    connected();
    clearTimeout(saveTimer);
    if (!conflict) saveTimer = setTimeout(() => { void flush(); }, 650);
  }
  async function flush() {
    if (!active || saving || !dirty || conflict) return;
    saving = true;
    const at = changeId;
    const snapshot = store.snapshot();
    try {
      const next = await api.save(guildId, revision, snapshot);
      if (!Number.isSafeInteger(Number(next))) throw new Error('Versione restituita non valida.');
      revision = Number(next);
      if (at === changeId) {
        dirty = false;
        localStorage.removeItem(pendingKey(guildId));
      } else {
        localStorage.setItem(pendingKey(guildId), JSON.stringify({ revision, state: store.snapshot() }));
      }
      connected();
    } catch (error) {
      if (errorText(error).includes('REVISION_CONFLICT') && autoOnly) {
        // Another Officer saved first while we only had an automatic GoW import pending:
        // nothing manual is lost, so reload the cloud copy and let the import run again on it.
        saving = false;
        try {
          const remote = await api.snapshot(guildId);
          enableCloud(guildId, Number(remote.revision), remote.state);
        } catch (reloadError) {
          message('Sincronizzazione in sospeso: ' + errorText(reloadError), true);
        }
        return;
      } else if (errorText(error).includes('REVISION_CONFLICT')) {
        conflict = true;
        message('Un altro Officer ha modificato il roster. La tua copia è salvata localmente: scegli «Rileggi cloud» per ripartire dalla versione aggiornata.', true);
        notify('Conflitto di sincronizzazione: un altro Officer ha salvato prima di te. Apri Supabase e scegli «Rileggi cloud».', 'error');
      } else message('Sincronizzazione in sospeso: ' + errorText(error), true);
      connected();
    } finally {
      saving = false;
      if (dirty && !conflict && at !== changeId) saveTimer = setTimeout(() => { void flush(); }, 200);
    }
  }
  async function poll() {
    if (!active || saving || dirty || conflict) return;
    try {
      const checkedGuild = guildId;
      const remote = await api.snapshot(checkedGuild);
      // An Officer may edit while the HTTP request is running: never replace unsent work.
      if (!active || guildId !== checkedGuild || dirty || saving || conflict) return;
      if (Number(remote.revision) !== revision) {
        revision = Number(remote.revision);
        store.replace(remote.state, guildCacheKey(guildId));
        message('Roster aggiornato da un altro Officer.');
        notify('Roster aggiornato da un altro Officer.', 'info');
        connected();
      }
    } catch (error) { setStatus('Connessione da verificare', 'pending'); }
  }
  async function loadGuildPreview() {
    const id = guilds[0]?.id;
    if (!id) throw new Error('Questo account non ha accesso all’archivio roster.');
    if (saving) throw new Error('Attendi il completamento del salvataggio prima di cambiare gilda.');
    if (dirty && !window.confirm('Hai modifiche locali non sincronizzate. Cambiare gilda non le invierà al cloud. Continuare?')) return;
    preview = await api.snapshot(id);
    requested = id;
    const local = localSource();
    const pending = pendingSource(id);
    $('cloud-preview').hidden = false;
    $('cloud-use').disabled = false;
    $('cloud-import').disabled = !hasData(local);
    $('cloud-restore').hidden = !pending || !pending.state;
    $('cloud-summary').textContent = 'Cloud: ' + (preview.state?.members?.length || 0) + ' membri, revisione ' + preview.revision + '. ' +
      (hasData(local) ? 'La tua vecchia copia locale rimane separata e può essere importata.' : 'Nessun roster locale da importare.');
    message('Scegli quale copia usare. Non viene importato nulla automaticamente.');
  }
  async function useCloud() {
    if (!preview || !requested) throw new Error('Archivio raid non disponibile.');
    if (saving) throw new Error('Attendi il completamento del salvataggio.');
    if (active && (dirty || conflict)) {
      if (!window.confirm('La copia corrente contiene modifiche non sincronizzate. Salvo un backup e carico il cloud?')) return;
      backup(guildId, store.snapshot());
    }
    enableCloud(requested, Number(preview.revision), preview.state);
    message('Dati cloud caricati e sincronizzazione attiva.');
  }
  async function upload(stateToSend, confirmOverwrite) {
    if (!preview || !requested) throw new Error('Archivio raid non disponibile.');
    if (saving) throw new Error('Attendi il completamento del salvataggio.');
    if (!hasData(stateToSend)) throw new Error('Nessun dato locale da importare.');
    if (hasData(preview.state) && !window.confirm(confirmOverwrite)) return;
    backup(requested, preview.state);
    const next = await api.save(requested, Number(preview.revision), clone(stateToSend));
    enableCloud(requested, Number(next), stateToSend);
    message('Dati importati nel cloud. La copia locale originale è rimasta invariata.');
  }
  function showAuthed(email) {
    $('cloud-authenticated').hidden = false;
    $('cloud-login').hidden = true;
    $('cloud-user').textContent = email || 'Officer autenticato';
  }
  async function signOut() {
    if (saving) throw new Error('Attendi il completamento del salvataggio.');
    if (active && (dirty || conflict) && !window.confirm('Hai modifiche non sincronizzate. Saranno conservate nella cache locale, ma non sul server. Uscire?')) return;
    api.logout();
    $('cloud-authenticated').hidden = true;
    $('cloud-login').hidden = false;
    $('cloud-password').value = '';
    $('cloud-preview').hidden = true;
    $('cloud-active').hidden = true;
    guilds = [];
    preview = null;
    requested = null;
    reloadLocal();
    message('Disconnesso. I dati precedenti sono disponibili in modalità locale.');
  }

  $('local-reset').addEventListener('click', () => {
    if (active) {
      notify('Stai utilizzando il cloud. Per cancellare solo i dati di questo PC esci prima da Supabase, poi riprova. L’archivio cloud non verrà modificato.', 'error');
      return;
    }
    if (!window.confirm('ELIMINARE TUTTI I DATI LOCALI di WarCouncil su questo PC? Verranno cancellati membri, raid, punti, copie cache, bozze e backup locali. Supabase e la chiave Guilds of WoW resteranno invariati. Questa operazione non si può annullare.')) return;
    try {
      const removed = window.WarCouncilLocalReset.purge(localStorage);
      store.replace({ members: [], raids: {} }, oldLocalKey);
      $('cloud-import').disabled = true;
      $('cloud-restore').hidden = true;
      setStatus('Archivio locale azzerato', 'local');
      notify('Dati locali eliminati (' + removed.length + ' archivi). Accedi a Supabase e scegli «Usa dati cloud» senza importare i dati locali.');
    } catch (error) {
      notify('Impossibile azzerare i dati locali: ' + errorText(error), 'error');
    }
  });
  $('cloud-open').addEventListener('click', () => $('cloud-dialog').showModal());
  $('cloud-close').addEventListener('click', () => $('cloud-dialog').close());
  $('cloud-config').addEventListener('submit', event => { event.preventDefault(); void guarded(async () => {
    if (active && (dirty || saving)) throw new Error('Sincronizza le modifiche prima di modificare la connessione.');
    const config = api.configure($('cloud-url').value, $('cloud-key').value);
    localStorage.setItem(configKey, JSON.stringify(config));
    await signOut();
    message('Configurazione salvata. Ora accedi con l’account Officer.');
  }); });
  $('cloud-login').addEventListener('submit', event => { event.preventDefault(); void guarded(async () => {
    const email = await api.login($('cloud-email').value, $('cloud-password').value);
    $('cloud-password').value = '';
    guilds = await api.listGuilds();
    if (guilds.length !== 1) throw new Error('L’account non è autorizzato all’archivio WarCouncil. Contatta il responsabile.');
    showAuthed(email);
    await loadGuildPreview();
    message('Archivio raid pronto. Scegli se utilizzare i dati cloud o importare quelli locali.');
  }); });
  $('cloud-use').addEventListener('click', () => void guarded(useCloud));
  $('cloud-import').addEventListener('click', () => void guarded(() => upload(localSource(),
    'L’archivio cloud contiene già dati. Importare questa copia locale sovrascriverà il roster cloud di tutti gli Officer. Continuare?')));
  $('cloud-restore').addEventListener('click', () => void guarded(async () => {
    const data = pendingSource(requested);
    if (!data || !data.state) throw new Error('Nessuna bozza trovata.');
    await upload(data.state, 'La bozza locale sovrascriverà il roster cloud. Continuare?');
  }));
  $('cloud-refresh').addEventListener('click', () => void guarded(async () => {
    if (!active) throw new Error('Nessun archivio raid collegato.');
    if (dirty || conflict) {
      if (!window.confirm('Le tue modifiche saranno conservate in un backup locale, poi verrà caricata la versione cloud. Continuare?')) return;
      backup(guildId, store.snapshot());
      const id = guildId;
      const remote = await api.snapshot(id);
      enableCloud(id, Number(remote.revision), remote.state);
    } else await poll();
    message('Versione cloud aggiornata.');
  }));
  $('cloud-officer-add').addEventListener('click', () => void guarded(async () => {
    const id = guilds[0]?.id;
    if (!id) throw new Error('Archivio raid non autorizzato.');
    await api.addOfficer(id, $('cloud-officer-email').value.trim());
    message('Officer aggiunto. Deve accedere usando il proprio account Supabase Auth.');
    $('cloud-officer-email').value = '';
  }));
  $('cloud-logout').addEventListener('click', () => void guarded(signOut));

  // This is a publishable client key, not an administrative secret. RLS protects guild data.
  const defaultProject = { url: 'https://dqdiswzstbfjvsfbqqrg.supabase.co', key: 'sb_publishable_7YP7fJM9DFvajXu9ON9Ucg_h7213nio' };
  try {
    const saved = JSON.parse(localStorage.getItem(configKey) || 'null');
    const conf = api.configure(saved?.url || defaultProject.url, saved?.key || defaultProject.key);
    $('cloud-url').value = conf.url;
    $('cloud-key').value = conf.key;
    if (!saved) localStorage.setItem(configKey, JSON.stringify(conf));
  } catch {
    // Recover from a broken configuration while keeping the form editable.
    const conf = api.configure(defaultProject.url, defaultProject.key);
    $('cloud-url').value = conf.url;
    $('cloud-key').value = conf.key;
    localStorage.setItem(configKey, JSON.stringify(conf));
  }
  setStatus('Salvataggio locale', 'local');
})();
