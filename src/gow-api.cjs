'use strict';
// Guilds of WoW: the official guild API, not the in-game Blizzard calendar.
// Parsing is strict: undocumented response shapes never silently change a roster.
const BASE='https://api.guildsofwow.com';
const EVENT_KEYS=['events','eventList','upcomingEvents','items','data','result','results','value'];
const ATTEND_KEYS=['attendances','attendanceList','eventAttendances','attendees','rsvps','signups','participants','invites','data','result','results','value'];
function arrayFrom(input, keys, depth=0) {
  if(Array.isArray(input))return input;
  if(!input||typeof input!=='object'||depth>5)return null;
  for(const key of keys){
    if(Object.hasOwn(input,key)){
      const answer=arrayFrom(input[key],keys,depth+1);
      if(answer)return answer;
    }
  }
  if(input.event) return arrayFrom(input.event,keys,depth+1);
  return null;
}
function unwrap(json,keys,label){
  if(json?.success===false)throw Error(json.resultMessage||json.message||('Guilds of WoW: '+label+' non disponibile.'));
  const records=arrayFrom(json,keys);
  if(!records)throw Error('Struttura API Guilds of WoW non riconosciuta ('+label+'). Nessun dato modificato.');
  return records;
}
function eventId(item){
  const v=item?.refId??item?.eventId??item?.id??item?.refID;
  return v===null||v===undefined?'':String(v).trim();
}
function eventDate(item){
  const value=item?.eventDate??item?.startDate??item?.startDateTime??item?.startsAt??item?.startAt??item?.dateTime??item?.date??item?.start;
  if(typeof value==='string'){
    const found=value.match(/^([0-9]{4}-[0-9]{2}-[0-9]{2})/);
    if(found&&!Number.isNaN(Date.parse(found[1]+'T12:00:00Z')))return found[1];
  }
  return null;
}
function memberName(row){
  const data=row?.character??row?.char??row?.player??row?.member??row?.user??null;
  const name=row?.characterName??row?.characterFullName??row?.name??row?.playerName??row?.displayName??(typeof data==='string'?data:null)??data?.characterName??data?.name??data?.displayName;
  return typeof name==='string'&&name.trim().length<=60?name.trim():'';
}
function attendanceStatus(row){
  const raw=row?.attendanceType??row?.attendanceStatus??row?.status??row?.rsvpStatus??row?.type??row?.response;
  if(raw&&typeof raw==='object')return attendanceStatus(raw);
  if(typeof raw==='string'&&/^[123]$/.test(raw))return Number(raw);
  if(typeof raw==='string'){
    const normalized=raw.toLowerCase().replace(/[-_ ]/g,'');
    if(['attending','accepted','yes','confirmed'].includes(normalized))return 1;
    if(['tentative','maybe','uncertain'].includes(normalized))return 2;
    if(['declined','notattending','no','rejected'].includes(normalized))return 3;
  }
  return [1,2,3].includes(raw)?raw:0;
}
function normalizeDetail(event, detail){
  const list=unwrap(detail,ATTEND_KEYS,'presenze evento '+eventId(event));
  if(list.length>300)throw Error('Troppe iscrizioni nell’evento '+eventId(event)+'.');
  let valid=0;
  const invites=list.map(row=>{
    const name=memberName(row),status=attendanceStatus(row);
    if(!name||!status)return null;
    valid++;
    // Only 1 = attending is available. Tentative and declined remain non-available.
    return {name,status:status===1?1:status===2?2:0};
  }).filter(Boolean);
  if(list.length&&valid===0)throw Error('Presenze GoW non riconosciute: nessun roster è stato aggiornato.');
  return {
    id:eventId(event),title:String(event.title??event.name??event.eventName??'Raid GoW').slice(0,120),
    date:eventDate(event),time:String(event.startTime??event.time??event.startDateTime??'').slice(0,50),
    complete:true,invites
  };
}
// 429 is an upstream rate limit, not a bad token or a Supabase error.
function retryAfterMilliseconds(response) {
  const value = response.headers?.get?.('retry-after');
  if (value) {
    const seconds = Number(value);
    if (Number.isFinite(seconds) && seconds >= 0) return Math.max(90000, Math.min(3600000, Math.ceil(seconds * 1000)));
    const date = Date.parse(value);
    if (!Number.isNaN(date)) return Math.max(90000, Math.min(3600000, date - Date.now()));
  }
  // Conservative default when Guilds of WoW does not include Retry-After.
  return 90000;
}
async function request(path,key,fetcher){
  if(typeof key!=='string'||key.trim().length<12)throw Error('Inserisci la chiave API di Guilds of WoW.');
  const result=await fetcher(BASE+path,{method:'GET',headers:{Authorization:'Bearer '+key,Accept:'application/json'},signal:AbortSignal.timeout(20000)});
  if(!result.ok){
    if(result.status===429) {
      const error=new Error('Guilds of WoW ha raggiunto il limite delle richieste API (429). La sincronizzazione è sospesa temporaneamente; nessuna modifica è stata inviata a GoW.');
      error.code='GOW_RATE_LIMIT';
      error.retryAfterMs=retryAfterMilliseconds(result);
      throw error;
    }
    const error=new Error('Guilds of WoW HTTP '+result.status+'.');
    error.status=result.status;
    throw error;
  }
  const json=await result.json();
  if(json?.success===false)throw Error(json.resultMessage||json.message||'La API GoW ha rifiutato la richiesta.');
  return json;
}
async function fetchCalendar(apiKey,{fetcher=fetch,today=new Date().toISOString().slice(0,10),offset=0,limit=4,
  requestIntervalMs=12000,sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))}={}){
  const list=unwrap(await request('/event/list',apiKey,fetcher),EVENT_KEYS,'lista eventi');
  const events=list.filter(x=>eventId(x)&&eventDate(x)&&eventDate(x)>=today)
                   .sort((a,b)=>eventDate(a).localeCompare(eventDate(b))||eventId(a).localeCompare(eventId(b)));
  if(!events.length)return {version:1,events:[],availableEvents:0,loadedEvents:0};
  const max=Math.min(4,Math.max(1,limit));
  const start=offset%events.length;
  const selected=Array.from({length:Math.min(max,events.length)},(_,i)=>events[(start+i)%events.length]);
  const normalized=[];
  for(const item of selected){
    // Spread event details out; even the lowest GoW tier allows only 6 requests/minute.
    if(requestIntervalMs>0)await sleep(requestIntervalMs);
    const detail=await request('/event/detail/'+encodeURIComponent(eventId(item)),apiKey,fetcher);
    normalized.push(normalizeDetail(item,detail));
  }
  return {version:1,events:normalized,availableEvents:events.length,loadedEvents:normalized.length};
}
module.exports={fetchCalendar,normalizeDetail,eventDate,eventId,unwrap};
