'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {fetchCalendar,normalizeDetail,eventDate}=require('../src/gow-api.cjs');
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
  const output=await fetchCalendar('key_for_test_1234',{fetcher,today:'2027-01-01'});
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
  const result=await fetchCalendar('key_for_test_1234',{fetcher,today:'2027-01-01'});
  assert.equal(result.events.length,0);assert.equal(calls,1);
});
test('GoW: limiti fino a quattro eventi a richiesta',async()=>{
  let calls=0;
  const fetcher=async(url)=>{
    calls++;
    if(url.endsWith('/event/list'))return json({success:true,events:Array.from({length:10},(_,i)=>({refId:i+1,date:'2027-01-'+String(i+1).padStart(2,'0')}))});
    return json({success:true,attendances:[]});
  };
  const result=await fetchCalendar('key_for_test_1234',{fetcher,today:'2027-01-01',limit:20});
  assert.equal(result.events.length,4);assert.equal(calls,5);
});
