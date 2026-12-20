const test=require('node:test');
const assert=require('node:assert/strict');
const {mergeCalendar}=require('../src/calendar-import.js');
const {parseCalendarSavedVariables}=require('../src/calendar-bridge.cjs');
const state=()=>({members:[{name:'Tank',role:'TANK',offSpec:'DPS',fixed:true,priority:0}],raids:{}});
const event=(date,id,invites)=>({date,id,title:'MC',time:'21:30',complete:true,invites});
const data=events=>({version:1,events});
test('calendar signups preserve roles and do not duplicate on repeated scans',()=>{
 const source=data([event('2026-12-21','101',[{name:'Tank',status:1},{name:'Healer',status:3},{name:'Maybe',status:8},{name:'Declined',status:2}])]);
 const first=mergeCalendar(state(),source,'2026-12-20');
 assert.deepEqual(first.state.raids['2026-12-21'].available,['Healer','Tank']);
 assert.equal(first.state.members.find(x=>x.name==='Tank').role,'TANK');
 assert.equal(first.report.newMembers,3);
 assert.equal(mergeCalendar(first.state,source,'2026-12-20').report.changed,false);
});
test('confirmed raids protected, duplicate dates skipped',()=>{
 const s=state();s.raids['2026-12-21']={confirmed:true,selected:['Tank'],available:['Tank']};
 assert.deepEqual(mergeCalendar(s,data([event('2026-12-21','x',[])]),'2026-12-20').state,s);
 const d=mergeCalendar(state(),data([event('2026-12-21','x',[]),event('2026-12-21','y',[])]),'2026-12-20');
 assert.equal(d.report.skippedMultiple,2);
});
test('saved variables parse only our base64 export without running Lua',()=>{
 const src=data([event('2026-12-21','z',[])]),base=Buffer.from(JSON.stringify(src)).toString('base64');
 assert.deepEqual(parseCalendarSavedVariables('WarCouncilCalendarExport = { ["payload"] = "'+base+'" }'),src);
 assert.throws(()=>parseCalendarSavedVariables('os.execute("calc")'),/export/);
});