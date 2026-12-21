'use strict';
// Guilds of WoW: the official guild API, not the in-game Blizzard calendar.
// Parsing is strict: undocumented response shapes never silently change a roster.

const BASE = 'https://api.guildsofwow.com';
const MAX_EVENTS_PER_SYNC = 4;
const MAX_INVITES = 300;
const MIN_RATE_LIMIT_PAUSE_MS = 90000;
const MAX_RATE_LIMIT_PAUSE_MS = 3600000;

// Normalised RSVP values shared with calendar-import.js.
const STATUS = Object.freeze({ NONE: 0, ATTENDING: 1, TENTATIVE: 2 });

const EVENT_KEYS = ['events', 'eventList', 'upcomingEvents', 'items', 'data', 'result', 'results', 'value'];
const ATTEND_KEYS = ['attendances', 'attendanceList', 'eventAttendances', 'attendees', 'rsvps', 'signups',
  'participants', 'invites', 'data', 'result', 'results', 'value'];

const pad = value => String(value).padStart(2, '0');
function localDate(date = new Date()) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
function localTime(date) {
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
function isCalendarDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + 'T12:00:00Z');
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function arrayFrom(input, keys, depth = 0) {
  if (Array.isArray(input)) return input;
  if (!input || typeof input !== 'object' || depth > 5) return null;
  for (const key of keys) {
    if (!Object.hasOwn(input, key)) continue;
    const found = arrayFrom(input[key], keys, depth + 1);
    if (found) return found;
  }
  return input.event ? arrayFrom(input.event, keys, depth + 1) : null;
}

function unwrap(json, keys, label) {
  if (json?.success === false) throw new Error(json.resultMessage || json.message || `Guilds of WoW: ${label} non disponibile.`);
  const records = arrayFrom(json, keys);
  if (!records) throw new Error(`Struttura API Guilds of WoW non riconosciuta (${label}). Nessun dato modificato.`);
  return records;
}

function eventId(item) {
  const value = item?.refId ?? item?.eventId ?? item?.id ?? item?.refID;
  return value === null || value === undefined ? '' : String(value).trim();
}

// Returns the event start as a LOCAL calendar date and time. Timestamps carrying a
// timezone (e.g. "...T23:30:00Z") are converted, so a late-evening raid in Italy is not
// filed under the previous UTC day.
function eventStart(item) {
  const raw = item?.eventDate ?? item?.startDate ?? item?.startDateTime ?? item?.startsAt ?? item?.startAt ??
    item?.dateTime ?? item?.date ?? item?.start;
  let result = null;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const date = new Date(raw < 1e12 ? raw * 1000 : raw);
    if (!Number.isNaN(date.getTime())) result = { date: localDate(date), time: localTime(date) };
  } else if (typeof raw === 'string') {
    const match = raw.trim().match(/^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?\s*(Z|[+-]\d{2}:?\d{2})?)?/i);
    if (match && isCalendarDate(match[1])) {
      if (match[2] && match[4]) {
        const date = new Date(raw.trim());
        if (!Number.isNaN(date.getTime())) result = { date: localDate(date), time: localTime(date) };
      } else {
        result = { date: match[1], time: match[2] ? `${match[2]}:${match[3]}` : '' };
      }
    }
  }
  if (result && !isCalendarDate(result.date)) return null;
  const explicitTime = item?.startTime ?? item?.time;
  if (result && typeof explicitTime === 'string' && /^\d{1,2}:\d{2}/.test(explicitTime.trim())) {
    result.time = explicitTime.trim().slice(0, 5).padStart(5, '0');
  }
  return result;
}
const eventDate = item => eventStart(item)?.date ?? null;

// WoW character names cannot contain "-": anything after it is the realm.
function characterName(value) {
  if (typeof value !== 'string') return '';
  const name = value.split('-')[0].trim();
  return name.length > 0 && name.length <= 60 ? name : '';
}

function memberName(row) {
  const nested = row?.character ?? row?.char ?? row?.player ?? row?.member ?? row?.user ?? null;
  const candidates = [row?.characterName, row?.name, row?.playerName, row?.displayName, row?.characterFullName,
    typeof nested === 'string' ? nested : null, nested?.characterName, nested?.name, nested?.displayName];
  for (const candidate of candidates) {
    const name = characterName(candidate);
    if (name) return name;
  }
  return '';
}

function attendanceStatus(row) {
  const raw = row?.attendanceType ?? row?.attendanceStatus ?? row?.status ?? row?.rsvpStatus ?? row?.type ?? row?.response;
  if (raw && typeof raw === 'object') return attendanceStatus(raw);
  if (typeof raw === 'string' && /^[123]$/.test(raw.trim())) return Number(raw);
  if (typeof raw === 'string') {
    const normalized = raw.toLowerCase().replace(/[-_ ]/g, '');
    if (['attending', 'accepted', 'yes', 'confirmed', 'signedup'].includes(normalized)) return 1;
    if (['tentative', 'maybe', 'uncertain'].includes(normalized)) return 2;
    if (['declined', 'notattending', 'no', 'rejected', 'absent'].includes(normalized)) return 3;
  }
  return [1, 2, 3].includes(raw) ? raw : 0;
}

function normalizeDetail(event, detail) {
  const id = eventId(event);
  const list = unwrap(detail, ATTEND_KEYS, 'presenze evento ' + id);
  if (list.length > MAX_INVITES) throw new Error(`Troppe iscrizioni nell’evento ${id} (massimo ${MAX_INVITES}).`);
  const invites = [];
  for (const row of list) {
    const name = memberName(row);
    const status = attendanceStatus(row);
    if (!name || !status) continue;
    // Only "Attending" makes a character available. Tentative is kept for display.
    invites.push({ name, status: status === 1 ? STATUS.ATTENDING : status === 2 ? STATUS.TENTATIVE : STATUS.NONE });
  }
  if (list.length && invites.length === 0) throw new Error('Presenze GoW non riconosciute: nessun roster è stato aggiornato.');
  const start = eventStart(event);
  return {
    id,
    title: String(event.title ?? event.name ?? event.eventName ?? 'Raid GoW').slice(0, 120),
    date: start?.date ?? null,
    time: String(start?.time ?? '').slice(0, 50),
    complete: true,
    invites,
  };
}

// 429 is an upstream rate limit, not a bad token or a Supabase error.
function retryAfterMilliseconds(response) {
  const value = response.headers?.get?.('retry-after');
  const clamp = ms => Math.max(MIN_RATE_LIMIT_PAUSE_MS, Math.min(MAX_RATE_LIMIT_PAUSE_MS, ms));
  if (value) {
    const seconds = Number(value);
    if (Number.isFinite(seconds) && seconds >= 0) return clamp(Math.ceil(seconds * 1000));
    const date = Date.parse(value);
    if (!Number.isNaN(date)) return clamp(date - Date.now());
  }
  return MIN_RATE_LIMIT_PAUSE_MS;
}

async function request(path, key, fetcher) {
  if (typeof key !== 'string' || key.trim().length < 12) throw new Error('Inserisci la chiave API di Guilds of WoW.');
  let response;
  try {
    response = await fetcher(BASE + path, {
      method: 'GET',
      headers: { Authorization: 'Bearer ' + key, Accept: 'application/json' },
      signal: AbortSignal.timeout(20000),
    });
  } catch (error) {
    throw new Error(error?.name === 'TimeoutError' ? 'Guilds of WoW non risponde (timeout).' : 'Impossibile raggiungere Guilds of WoW. Verifica la connessione.');
  }
  if (!response.ok) {
    if (response.status === 429) {
      const error = new Error('Guilds of WoW ha raggiunto il limite delle richieste API (429). La sincronizzazione è sospesa temporaneamente.');
      error.code = 'GOW_RATE_LIMIT';
      error.retryAfterMs = retryAfterMilliseconds(response);
      throw error;
    }
    const error = new Error(response.status === 401 || response.status === 403
      ? 'Chiave API Guilds of WoW non valida o senza permessi (HTTP ' + response.status + ').'
      : 'Guilds of WoW HTTP ' + response.status + '.');
    error.status = response.status;
    throw error;
  }
  const json = await response.json();
  if (json?.success === false) throw new Error(json.resultMessage || json.message || 'La API GoW ha rifiutato la richiesta.');
  return json;
}

async function fetchCalendar(apiKey, {
  fetcher = fetch, today = localDate(), offset = 0, limit = MAX_EVENTS_PER_SYNC,
  requestIntervalMs = 12000, sleep = ms => new Promise(resolve => setTimeout(resolve, ms)),
} = {}) {
  const list = unwrap(await request('/event/list', apiKey, fetcher), EVENT_KEYS, 'lista eventi');
  const events = list
    .filter(item => eventId(item) && eventDate(item) && eventDate(item) >= today)
    .sort((a, b) => eventDate(a).localeCompare(eventDate(b)) || eventId(a).localeCompare(eventId(b)));
  if (!events.length) return { version: 1, events: [], availableEvents: 0, loadedEvents: 0 };
  // Rotate through the upcoming events: the lowest GoW tier allows only 6 requests/minute.
  const count = Math.min(Math.min(MAX_EVENTS_PER_SYNC, Math.max(1, limit)), events.length);
  const start = offset % events.length;
  const normalized = [];
  for (let index = 0; index < count; index++) {
    const item = events[(start + index) % events.length];
    if (requestIntervalMs > 0) await sleep(requestIntervalMs);
    const detail = await request('/event/detail/' + encodeURIComponent(eventId(item)), apiKey, fetcher);
    normalized.push(normalizeDetail(item, detail));
  }
  return { version: 1, events: normalized, availableEvents: events.length, loadedEvents: normalized.length };
}

// The guild roster: one request returns every character GoW knows for the guild.
const MAX_LEVEL = 60;
const MAX_ROSTER = 1000;
const ROSTER_KEYS = ['roster', 'characters', 'members', 'items', 'data', 'result', 'results', 'value'];
const ROLE_BY_ID = { 1: 'TANK', 2: 'HEALER', 3: 'DPS' };
const ROLE_BY_NAME = { tank: 'TANK', healer: 'HEALER', damage: 'DPS', dps: 'DPS' };

function rosterRole(row) {
  return ROLE_BY_NAME[String(row?.specRoleName ?? '').trim().toLowerCase()] ?? ROLE_BY_ID[row?.specRoleId] ?? null;
}

// Average item level of the equipped gear, as GoW last read it from the armory.
function itemLevel(row) {
  const value = Math.round(Number(row?.averageItemLevelEquipped ?? row?.averageItemLevel));
  return Number.isInteger(value) && value > 0 && value < 1000 ? value : null;
}

function normalizeRoster(json) {
  const list = unwrap(json, ROSTER_KEYS, 'roster gilda');
  if (list.length > MAX_ROSTER) throw new Error(`Roster GoW troppo grande (massimo ${MAX_ROSTER} personaggi).`);
  const members = [];
  const seen = new Set();
  for (const row of list) {
    const name = memberName(row);
    const level = Number(row?.level);
    if (!name || level !== MAX_LEVEL) continue;
    const key = name.toLocaleLowerCase('it');
    if (seen.has(key)) continue;
    seen.add(key);
    members.push({
      name,
      role: rosterRole(row),
      itemLevel: itemLevel(row),
      className: String(row?.className ?? '').trim().slice(0, 30),
      classColor: /^#[0-9a-f]{6}$/i.test(String(row?.classColor ?? '')) ? String(row.classColor).toLowerCase() : null,
      rank: String(row?.guildRankText ?? '').slice(0, 40),
    });
  }
  if (list.length && !members.length && list.every(row => !memberName(row))) {
    throw new Error('Roster GoW non riconosciuto: nessun membro è stato aggiornato.');
  }
  members.sort((a, b) => a.name.localeCompare(b.name, 'it'));
  return { version: 1, level: MAX_LEVEL, total: list.length, members };
}

async function fetchRoster(apiKey, { fetcher = fetch } = {}) {
  return normalizeRoster(await request('/roster/list', apiKey, fetcher));
}

module.exports = { fetchCalendar, fetchRoster, normalizeRoster, normalizeDetail, eventDate, eventStart, eventId, unwrap, memberName, localDate, STATUS, MAX_INVITES };
