/* Browser-side Supabase REST client for WarCouncil. Never stores the password: the
   caller persists only the refresh token, reported through onSession. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.WarCouncilCloudApi = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  function validateConfig(url, publishableKey) {
    let target;
    try { target = new URL(String(url || '').trim()); } catch { throw new Error('URL Supabase non valida.'); }
    if (target.protocol !== 'https:' || !/^[a-z0-9-]+\.supabase\.co$/.test(target.hostname) ||
      target.pathname !== '/' || target.search || target.hash || target.username || target.password) {
      throw new Error('Inserisci l’URL HTTPS del progetto Supabase (es. https://abc.supabase.co).');
    }
    const key = String(publishableKey || '').trim();
    if (key.length < 20 || key.startsWith('sb_secret_') || key.includes('service_role')) {
      throw new Error('Usa solo la publishable key o la vecchia anon key, mai la service_role/secret key.');
    }
    // Legacy JWT keys contain their role in the payload: reject service_role JWTs too.
    if (key.split('.').length === 3) {
      try {
        const payload = JSON.parse(atob(key.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
        if (payload.role !== 'anon') throw new Error('Non utilizzare chiavi JWT amministrative.');
      } catch (error) {
        throw new Error('La vecchia API key JWT non è valida: ' + error.message);
      }
    }
    return { url: target.origin, key };
  }
  function validGuild(id) { return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id); }
  class CloudApi {
    constructor(fetchImpl = (...args) => fetch(...args)) {
      this.fetchImpl = fetchImpl;
      this.url = null;
      this.key = null;
      this.session = null;
      this.refreshing = null;
      // Called with the new session (or null on logout). Supabase rotates refresh
      // tokens on every refresh, so the stored one must follow each change.
      this.onSession = null;
    }
    configure(url, key) {
      const config = validateConfig(url, key);
      this.url = config.url;
      this.key = config.key;
      this.session = null;
      return config;
    }
    async fetchJson(path, { method = 'GET', body, token = null } = {}) {
      if (!this.url || !this.key) throw new Error('Configura prima Supabase.');
      const headers = { apikey: this.key, Accept: 'application/json' };
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      if (token) headers.Authorization = 'Bearer ' + token;
      let res;
      try {
        res = await this.fetchImpl(this.url + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
      } catch {
        throw new Error('Impossibile raggiungere Supabase. Verifica la connessione.');
      }
      let data;
      const raw = await res.text();
      try { data = raw ? JSON.parse(raw) : null; } catch { data = raw; }
      if (!res.ok) {
        const reason = typeof data === 'object' && data !== null ? (data.message || data.error_description || data.error) : '';
        const error = new Error(reason || 'Errore Supabase (' + res.status + ')');
        error.status = res.status;
        error.code = data && data.code;
        throw error;
      }
      return data;
    }
    setSession(data) {
      if (!data || !data.access_token || !data.refresh_token) throw new Error('Risposta di autenticazione non valida.');
      this.session = { access: data.access_token, refresh: data.refresh_token,
        expires: Date.now() + (Number(data.expires_in) || 3600) * 1000 };
      this.onSession?.({ url: this.url, refresh: this.session.refresh });
    }
    async login(email, password) {
      const data = await this.fetchJson('/auth/v1/token?grant_type=password', {
        method: 'POST', body: { email: String(email || '').trim(), password: String(password || '') }
      });
      this.setSession(data);
      return data.user && data.user.email;
    }
    // Restores a login from a stored refresh token; returns the account email.
    async resume(refreshToken) {
      if (typeof refreshToken !== 'string' || !refreshToken) throw new Error('Sessione salvata non valida.');
      const data = await this.fetchJson('/auth/v1/token?grant_type=refresh_token', {
        method: 'POST', body: { refresh_token: refreshToken }
      });
      this.setSession(data);
      return data.user && data.user.email;
    }
    logout() {
      this.session = null;
      this.onSession?.(null);
    }
    async accessToken() {
      if (!this.session) throw new Error('Effettua l’accesso prima di continuare.');
      if (this.session.expires - Date.now() > 90000) return this.session.access;
      if (!this.refreshing) {
        this.refreshing = this.fetchJson('/auth/v1/token?grant_type=refresh_token', {
          method: 'POST', body: { refresh_token: this.session.refresh }
        }).then(data => this.setSession(data)).finally(() => { this.refreshing = null; });
      }
      await this.refreshing;
      return this.session.access;
    }
    async api(path, options = {}) { return this.fetchJson(path, { ...options, token: await this.accessToken() }); }
    async listGuilds() {
      return this.api('/rest/v1/warcouncil_guilds?select=id,name,owner_id&order=created_at.asc');
    }
    async addOfficer(guildId, email) {
      if (!validGuild(guildId)) throw new Error('Identificativo gilda non valido.');
      return this.api('/rest/v1/rpc/warcouncil_add_officer', {
        method: 'POST', body: { p_guild_id: guildId, p_email: email }
      });
    }
    async snapshot(guildId) {
      if (!validGuild(guildId)) throw new Error('Identificativo gilda non valido.');
      const rows = await this.api('/rest/v1/warcouncil_snapshots?guild_id=eq.' + guildId + '&select=state,revision,updated_at');
      if (!Array.isArray(rows) || rows.length !== 1) throw new Error('Archivio gilda non trovato o accesso negato.');
      return rows[0];
    }
    async save(guildId, revision, state) {
      if (!validGuild(guildId) || !Number.isSafeInteger(revision) || revision < 0) throw new Error('Versione cloud non valida.');
      return this.api('/rest/v1/rpc/warcouncil_save_snapshot', {
        method: 'POST', body: { p_guild_id: guildId, p_expected_revision: revision, p_state: state }
      });
    }
  }
  return { CloudApi, validateConfig, validGuild };
});
