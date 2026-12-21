'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {fetchCalendar,fetchRoster,normalizeRoster,normalizeDetail,eventDate}=require('../src/gow-api.cjs');
const json=data=>({ok:true,status:200,json:async()=>data});
test('GoW: lista ufficiale e dettaglio presenze',async()=>{
  const urls=[];
  const fetcher=async(url,opts)=>{
    urls.push(url);
    assert.equal(opts.headers.Authorization,'Bearer key_for_test_1234');
    if(url.endsWith('/event/list'))return json({success:true,data:[{refId:150,date:'2027-01-04',name:'Raid 20'}]});
    if(url.endsWith('/event/detail/150'))return json({success:true,data:{attendances:[
      {characterName:'Warrior',attendanceType:1},
      {characterName:'Mage',attendanceType:2},
      {characterName:'Paladin',attendanceType:3}
    ]}});
    throw Error('Unexpected '+url);
  };
  const output=await fetchCalendar('key_for_test_1234',{fetcher,today:'2027-01-01',requestIntervalMs:0});
  assert.equal(output.events.length,1);
  assert.deepEqual(output.events[0].invites.map(x=>x.status),[1,2,0]);
  assert.equal(output.events[0].date,'2027-01-04');
  assert.equal(urls.length,2);
});
test('GoW: rigetta risposte ignote senza importare',()=>{
  assert.throws(()=>normalizeDetail({refId:1,date:'2027-01-04'},{data:{someUnexpectedProperty:[]}}),/non riconosciuta/);
});
test('GoW: ignora gli eventi passati e non fa chiamate ai dettagli',async()=>{
  let calls=0;
  const fetcher=async()=>{calls++;return json({success:true,events:[{refId:1,date:'2020-01-01'}]});};
  const result=await fetchCalendar('key_for_test_1234',{fetcher,today:'2027-01-01',requestIntervalMs:0});
  assert.equal(result.events.length,0);assert.equal(calls,1);
});
test('GoW: limiti fino a quattro eventi a richiesta',async()=>{
  let calls=0;
  const fetcher=async(url)=>{
    calls++;
    if(url.endsWith('/event/list'))return json({success:true,events:Array.from({length:10},(_,i)=>({refId:i+1,date:'2027-01-'+String(i+1).padStart(2,'0')}))});
    return json({success:true,attendances:[]});
  };
  const result=await fetchCalendar('key_for_test_1234',{fetcher,today:'2027-01-01',limit:20,requestIntervalMs:0});
  assert.equal(result.events.length,4);assert.equal(calls,5);
});

test('GoW: applica una pausa tra le richieste eventi',async()=>{
  const delays=[];
  const fetcher=async url=>{
    if(url.endsWith('/event/list')) return json({success:true,events:[{refId:1,date:'2027-01-01'},{refId:2,date:'2027-01-02'}]});
    return json({success:true,attendances:[]});
  };
  const out=await fetchCalendar('key_for_test_1234',{
    fetcher,today:'2027-01-01',
    requestIntervalMs:12000,sleep:async delay=>{delays.push(delay);}
  });
  assert.equal(out.events.length,2);
  assert.deepEqual(delays,[12000,12000]);
});
test('GoW: riconosce 429 e Retry-After senza reiterare richieste',async()=>{
  const fetcher=async()=>({ok:false,status:429,headers:{get:()=> '120'}});
  await assert.rejects(
    ()=>fetchCalendar('key_for_test_1234',{fetcher,requestIntervalMs:0}),
    error=>error.code==='GOW_RATE_LIMIT'&&error.retryAfterMs>=120000&&/429/.test(error.message)
  );
});

test('GoW: gli orari con fuso vengono convertiti nella data locale', () => {
  const { eventStart } = require('../src/gow-api.cjs');
  const previous = process.env.TZ;
  process.env.TZ = 'Europe/Rome';
  try {
    assert.deepEqual(eventStart({ startDate: '2027-01-04T23:30:00Z' }), { date: '2027-01-05', time: '00:30' });
    assert.deepEqual(eventStart({ startDate: '2027-01-04T21:00:00' }), { date: '2027-01-04', time: '21:00' });
    assert.deepEqual(eventStart({ date: '2027-01-04', startTime: '20:45' }), { date: '2027-01-04', time: '20:45' });
    assert.equal(eventStart({ date: '2027-02-30' }), null);
  } finally {
    if (previous === undefined) delete process.env.TZ; else process.env.TZ = previous;
  }
});

test('GoW: il realm viene rimosso dal nome del personaggio', () => {
  const { memberName } = require('../src/gow-api.cjs');
  assert.equal(memberName({ characterFullName: 'Thrall-Firemaw' }), 'Thrall');
  assert.equal(memberName({ character: { name: 'Jaina' } }), 'Jaina');
  assert.equal(memberName({}), '');
});

test('GoW: chiave rifiutata (401) restituisce un messaggio chiaro', async () => {
  const fetcher = async () => ({ ok: false, status: 401, headers: { get: () => null } });
  await assert.rejects(() => fetchCalendar('key_for_test_1234', { fetcher, requestIntervalMs: 0 }), /non valida/);
});
test('GoW roster: solo livello 60, ruolo dalla spec, una sola richiesta',async()=>{
  const urls=[];
  const fetcher=async url=>{urls.push(url);return json({success:true,data:{roster:[
    {name:'Moirainê Sedai',level:60,specRoleId:2,specRoleName:'Healer',className:'Druid',guildRankText:'Guild Master',averageItemLevel:58,averageItemLevelEquipped:60.6},
    {name:'Grosso',level:60,specRoleId:1,specRoleName:'Tank',className:'Warrior'},
    {name:'Lama',level:60,specRoleId:3,specRoleName:'Damage',className:'Rogue'},
    {name:'Senzanome',level:60,specRoleId:1},
    {name:'Alt-Realm',level:60,specRoleId:3},
    {name:'Piccolo',level:42,specRoleId:1,specRoleName:'Tank'}
  ]}})};
  const out=await fetchRoster('key_for_test_1234',{fetcher});
  assert.deepEqual(urls,['https://api.guildsofwow.com/roster/list']);
  assert.equal(out.total,6);
  assert.deepEqual(out.members.map(m=>[m.name,m.role]),[['Alt','DPS'],['Grosso','TANK'],['Lama','DPS'],['Moirainê Sedai','HEALER'],['Senzanome','TANK']]);
});
test('GoW roster: struttura ignota non importa nulla',()=>{
  assert.throws(()=>normalizeRoster({success:true,data:{unexpected:1}}),/non riconosciuta/);
  assert.throws(()=>normalizeRoster({success:true,data:{roster:[{foo:1}]}}),/non riconosciuto/);
});
test('GoW roster: item level equipaggiato arrotondato, assente se non valido',()=>{
  const out=normalizeRoster({success:true,data:{roster:[
    {name:'A',level:60,specRoleId:3,averageItemLevelEquipped:60.6,averageItemLevel:58},
    {name:'B',level:60,specRoleId:3,averageItemLevel:55},
    {name:'C',level:60,specRoleId:3},
    {name:'D',level:60,specRoleId:3,averageItemLevelEquipped:'x'}
  ]}});
  assert.deepEqual(out.members.map(m=>m.itemLevel),[61,55,null,null]);
});
test('GoW roster: classe e colore di classe validati',()=>{
  const out=normalizeRoster({success:true,data:{roster:[
    {name:'A',level:60,specRoleId:3,className:'Druid',classColor:'#FF7C0A'},
    {name:'B',level:60,specRoleId:3,className:'Mage',classColor:'red;background:url(x)'}
  ]}});
  assert.deepEqual(out.members.map(m=>[m.className,m.classColor]),[['Druid','#ff7c0a'],['Mage',null]]);
});
