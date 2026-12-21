/* WarCouncil guild cloud sync. Supabase is the only archive: there is no local mode.
   The login survives restarts through an encrypted refresh token (session-store.cjs). */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const api = new window.WarCouncilCloudApi.CloudApi();
  const store = window.WarCouncilStore;
  const sessionStore = window.warCouncilSession;
  const configKey = 'warcouncil-cloud-config-v1';
  // Unsent edits survive a crash or a lost connection until the next login.
  const pendingKey = id => 'warcouncil-cloud-pending-' + id;
  const EMPTY = () => ({ members: [], raids: {} });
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
  // True while every unsent change came from an automatic calendar import.
  let autoOnly = false;
  const notify = (text, type) => window.WarCouncilUI?.notify(text, type);

  const hasData = data => !!data && ((Array.isArray(data.members) && data.members.length > 0) ||
    (data.raids && Object.keys(data.raids).length > 0));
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
  function pendingSource(id) {
    try { return JSON.parse(localStorage.getItem(pendingKey(id)) || 'null'); } catch { return null; }
  }
  function backup(id, data) {
    const key = 'warcouncil-backup-' + id + '-' + Date.now();
    localStorage.setItem(key, JSON.stringify(data));
    return key;
  }

  // The rotated refresh token follows every login, refresh and logout.
  api.onSession = data => {
    if (!sessionStore) return;
    (data ? sessionStore.save(data) : sessionStore.clear()).catch(() => {});
  };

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
  function connected() { setStatus(conflict ? 'Conflitto: rileggi il cloud' : dirty ? 'Da sincronizzare…' : 'Sincronizzato', conflict ? 'error' : dirty ? 'pending' : 'online'); }
  function enableCloud(id, rev, data) {
    resetSync();
    guildId = id;
    revision = rev;
    active = true;
    store.replace(data);
    store.setSaveHandler(changed);
    localStorage.removeItem(pendingKey(id));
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
        message('Un altro Officer ha modificato il roster. Le tue modifiche sono conservate su questo PC: scegli «Rileggi cloud» per ripartire dalla versione aggiornata.', true);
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
        store.replace(remote.state);
        message('Roster aggiornato da un altro Officer.');
        notify('Roster aggiornato da un altro Officer.', 'info');
        connected();
      }
    } catch (error) { setStatus('Connessione da verificare', 'pending'); }
  }

  function showAuthed(email) {
    $('cloud-authenticated').hidden = false;
    $('cloud-login').hidden = true;
    $('cloud-user').textContent = email || 'Officer autenticato';
  }
  function showLoggedOut() {
    $('cloud-authenticated').hidden = true;
    $('cloud-login').hidden = false;
    $('cloud-password').value = '';
    $('cloud-active').hidden = true;
    setStatus('Non connesso', 'error');
  }

  // After login or a resumed session: open the single archive straight away.
  async function connect(email) {
    setStatus('Connessione…', 'busy');
    guilds = await api.listGuilds();
    if (guilds.length !== 1) throw new Error('L’account non è autorizzato all’archivio WarCouncil. Contatta il responsabile.');
    showAuthed(email);
    const id = guilds[0].id;
    const remote = await api.snapshot(id);
    const remoteRevision = Number(remote.revision);
    const pending = pendingSource(id);
    if (pending && pending.state && hasData(pending.state)) {
      if (Number(pending.revision) === remoteRevision) {
        // Nobody saved in the meantime: resend the edits that never reached the server.
        enableCloud(id, remoteRevision, pending.state);
        changed('user');
        notify('Recuperate le modifiche non ancora inviate: sincronizzazione in corso.', 'info');
        return;
      }
      backup(id, pending.state);
      notify('Avevi modifiche non inviate, ma il roster cloud è cambiato nel frattempo: sono in un backup locale e viene usata la versione cloud.', 'error');
    }
    enableCloud(id, remoteRevision, remote.state);
    message('Archivio raid collegato. Le modifiche si salvano automaticamente.');
  }
  async function signOut() {
    if (saving) throw new Error('Attendi il completamento del salvataggio.');
    if (active && (dirty || conflict) && !window.confirm('Hai modifiche non sincronizzate. Restano su questo PC e verranno inviate al prossimo accesso, se nessuno modifica il roster nel frattempo. Uscire?')) return false;
    const pending = active && (dirty || conflict) ? { id: guildId, data: { revision, state: store.snapshot() } } : null;
    api.logout();
    resetSync();
    if (pending) localStorage.setItem(pendingKey(pending.id), JSON.stringify(pending.data));
    guilds = [];
    store.replace(EMPTY());
    showLoggedOut();
    return true;
  }

  $('cloud-open').addEventListener('click', () => $('cloud-dialog').showModal());
  $('cloud-close').addEventListener('click', () => $('cloud-dialog').close());
  $('cloud-config').addEventListener('submit', event => { event.preventDefault(); void guarded(async () => {
    if (active && (dirty || saving)) throw new Error('Sincronizza le modifiche prima di modificare la connessione.');
    if (!await signOut()) return;
    const config = api.configure($('cloud-url').value, $('cloud-key').value);
    localStorage.setItem(configKey, JSON.stringify(config));
    message('Configurazione salvata. Ora accedi con l’account Officer.');
  }); });
  $('cloud-login').addEventListener('submit', event => { event.preventDefault(); void guarded(async () => {
    try {
      const email = await api.login($('cloud-email').value, $('cloud-password').value);
      $('cloud-password').value = '';
      await connect(email);
    } catch (error) {
      setStatus('Non connesso', 'error');
      throw error;
    }
  }); });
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
  $('cloud-logout').addEventListener('click', () => void guarded(async () => {
    if (await signOut()) message('Disconnesso. Accedi di nuovo per lavorare sul roster.');
  }));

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

  // Startup: resume the saved login; ask for credentials only if there is none or it expired.
  async function start() {
    showLoggedOut();
    const saved = sessionStore ? await sessionStore.load().catch(() => null) : null;
    if (saved && saved.url === api.url) {
      try {
        setStatus('Connessione…', 'busy');
        await connect(await api.resume(saved.refresh));
        return;
      } catch (error) {
        // 400/401: token revoked or expired. Anything else (offline) keeps the saved login.
        if (error.status === 400 || error.status === 401) {
          api.logout();
          message('Sessione scaduta: accedi di nuovo.', true);
        } else {
          message('Impossibile collegarsi a Supabase: ' + errorText(error) + ' Accedi di nuovo quando la connessione torna disponibile.', true);
        }
        resetSync();
        showLoggedOut();
      }
    }
    $('cloud-dialog').showModal();
  }
  void start();
})();
