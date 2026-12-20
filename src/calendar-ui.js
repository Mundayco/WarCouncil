(function(){
'use strict';
const bridge=window.warCouncilCalendar,engine=window.WarCouncilCalendarImport,store=window.WarCouncilStore;
const label=document.getElementById('wow-calendar-status'),button=document.getElementById('wow-calendar-choose');
if(!bridge||!engine||!store||!label||!button)return;
let latest=null,lastSignature=null;
function say(message,error){label.textContent=message;label.classList.toggle('error',!!error);}
const cloudReady=()=>!document.getElementById('cloud-active').hidden;
function update(){
 if(!latest)return;
 if(!cloudReady()){say('Calendario rilevato: accedi all’archivio Supabase per sincronizzare.');return;}
 const signature=JSON.stringify(latest);if(lastSignature===signature)return;
 try{
  const time=new Date(),date=new Date(time.getTime()-time.getTimezoneOffset()*60000).toISOString().slice(0,10);
  const merged=engine.mergeCalendar(store.snapshot(),latest,date);
  if(merged.report.changed)store.applyCalendarSnapshot(merged.state);
  lastSignature=signature;
  const r=merged.report;
  say('Calendario letto: '+(r.newRaids+r.updatedRaids)+' raid aggiornati, '+r.newMembers+' membri nuovi, '+r.skippedConfirmed+' raid confermati protetti, '+r.skippedIncomplete+' eventi incompleti, '+r.skippedMultiple+' eventi con data duplicata. Verifica i ruoli dei nuovi membri (DPS provvisorio).');
 }catch(e){say(e.message||'Errore importazione.',true);}
}
bridge.onUpdate(data=>{if(data.error){say(data.error,true);return;}if(data.calendar){latest=data.calendar;lastSignature=null;update();}});
button.addEventListener('click',async()=>{
 try{const result=await bridge.chooseFile();if(!result.canceled&&!latest)say('File collegato. Attendi il prossimo /reload o logout da WoW.');}
 catch(e){say(e.message,true);}
});
window.addEventListener('warcouncil:cloud-ready',()=>{lastSignature=null;update();});
void bridge.getLatest().then(data=>{if(data.calendar){latest=data.calendar;update();}else if(data.error)say(data.error,true);})
.catch(e=>say(e.message,true));
})();