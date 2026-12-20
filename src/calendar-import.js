(function(root,factory){const v=factory();if(typeof module==='object'&&module.exports)module.exports=v;else root.WarCouncilCalendarImport=v;})(typeof window!=='undefined'?window:globalThis,function(){
'use strict';
const accepted=new Set([1,3,6]),validStatuses=new Set([0,1,2,3,4,5,6,7,8]);
const isDate=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&!Number.isNaN(Date.parse(x+'T12:00:00Z'))&&new Date(x+'T12:00:00Z').toISOString().slice(0,10)===x;
function mergeCalendar(original,exportData,today){
 if(!original||!Array.isArray(original.members)||!original.raids||typeof original.raids!=='object'||Array.isArray(original.raids))throw Error('Archivio roster non valido.');
 if(!exportData||exportData.version!==1||!Array.isArray(exportData.events)||exportData.events.length>200)throw Error('Formato calendario WoW non valido.');
 const state=JSON.parse(JSON.stringify(original));
 const report={changed:false,newMembers:0,newRaids:0,updatedRaids:0,unchanged:0,skippedConfirmed:0,skippedIncomplete:0,skippedMultiple:0,skippedInvalid:0};
 const groups=new Map();
 for(const ev of exportData.events){
  if(!ev||!isDate(ev.date)||ev.date<today||typeof ev.title!=='string'||typeof ev.id!=='string'||!Array.isArray(ev.invites)||ev.invites.length>150){report.skippedInvalid++;continue;}
  if(!ev.complete){report.skippedIncomplete++;continue;}
  if(!groups.has(ev.date))groups.set(ev.date,[]);
  groups.get(ev.date).push(ev);
 }
 const members=new Set(state.members.map(m=>m.name.toLocaleLowerCase('it')));
 for(const [date,events] of groups){
  if(events.length!==1){report.skippedMultiple+=events.length;continue;}
  const ev=events[0],existing=state.raids[date];
  if(existing&&(existing.confirmed||existing.completed)){report.skippedConfirmed++;continue;}
  const seen=new Set(),invites=[];
  for(const inv of ev.invites){
   if(!inv||typeof inv.name!=='string'||!inv.name.trim()||inv.name.trim().length>60||!validStatuses.has(Number(inv.status)))continue;
   const name=inv.name.trim(),key=name.toLocaleLowerCase('it');if(seen.has(key))continue;seen.add(key);invites.push({name,status:Number(inv.status)});
  }
  invites.sort((a,b)=>a.name.localeCompare(b.name,'it'));
  const fingerprint=JSON.stringify({id:ev.id,date,title:ev.title,time:ev.time,invites});
  if(existing&&existing.wowCalendar?.fingerprint===fingerprint){report.unchanged++;continue;}
  const raid=existing||{size:20,composition:null,available:[],selected:[],proposed:false,confirmed:false,completed:false,attended:[],assignedRoles:{}};
  raid.available=invites.filter(i=>accepted.has(i.status)).map(i=>i.name);
  raid.selected=[];raid.assignedRoles={};raid.proposed=false;
  raid.wowCalendar={id:ev.id,title:ev.title,time:String(ev.time||''),fingerprint,invites};
  state.raids[date]=raid;
  if(existing)report.updatedRaids++;else report.newRaids++;
  report.changed=true;
  for(const {name} of invites){
   const key=name.toLocaleLowerCase('it');
   if(!members.has(key)){state.members.push({name,role:'DPS',offSpec:null,fixed:false,priority:0});members.add(key);report.newMembers++;}
  }
 }
 return {state,report};
}
return {mergeCalendar};
});