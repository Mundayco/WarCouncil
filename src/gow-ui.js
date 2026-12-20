(function(){
'use strict';
const bridge=window.warCouncilGoW,engine=window.WarCouncilCalendarImport,store=window.WarCouncilStore;
const $=id=>document.getElementById(id);
if(!bridge||!engine||!store||!$('gow-status'))return;
let latest=null,lastSignature=null;
function say(message,hasError=false){$('gow-status').textContent=message;$('gow-status').classList.toggle('error',hasError);}
function isCloudReady(){return !$('cloud-active').hidden;}
function importCalendar(){
  if(!latest)return;
  if(!isCloudReady()){say('Dati GoW disponibili. Accedi a Supabase e seleziona «Usa dati cloud» per importare.');return;}
  const signature=JSON.stringify(latest);
  if(signature===lastSignature)return;
  try{
    const now=new Date(),date=new Date(now.getTime()-now.getTimezoneOffset()*60000).toISOString().slice(0,10);
    const merged=engine.mergeCalendar(store.snapshot(),latest,date);
    if(merged.report.changed)store.applyCalendarSnapshot(merged.state);
    lastSignature=signature;
    const r=merged.report;
    say('Guilds of WoW: '+(r.newRaids+r.updatedRaids)+' raid aggiornati, '+r.newMembers+' personaggi aggiunti, '+r.skippedConfirmed+' raid confermati protetti, '+r.skippedMultiple+' date con eventi multipli. I nuovi personaggi sono DPS provvisori; solo gli RSVP «Attending» risultano disponibili.');
  }catch(e){say('Importazione non riuscita: '+(e.message||'formato API inatteso.'),true);}
}
bridge.onUpdate(data=>{
  if(data.error){say(data.error,true);return;}
  if(data.calendar){latest=data.calendar;lastSignature=null;importCalendar();}
});
$('gow-connect').addEventListener('click',async()=>{
  try{
    const key=$('gow-key').value.trim();
    await bridge.configure(key);
    $('gow-key').value='';
    say('Chiave GoW salvata in modo protetto sul PC. Lettura eventi in corso.');
    const data=await bridge.sync();
    if(data.calendar){latest=data.calendar;lastSignature=null;importCalendar();}
  }catch(e){say(e.message||'Connessione GoW non riuscita.',true);}
});
$('gow-sync').addEventListener('click',async()=>{
  try{
    say('Sincronizzazione Guilds of WoW in corso...');
    const data=await bridge.sync();
    if(data.calendar){latest=data.calendar;lastSignature=null;importCalendar();}
    else if(data.cooldown)say('La richiesta precedente è recente. Riprova tra un minuto (limite API).');
  }catch(e){say(e.message||'Sincronizzazione GoW non riuscita.',true);}
});
window.addEventListener('warcouncil:cloud-ready',()=>{lastSignature=null;importCalendar();});
void bridge.status().then(data=>{
  if(data.calendar){latest=data.calendar;importCalendar();}
  else say(data.configured?'GoW collegato. Attendi il caricamento degli eventi.':'Inserisci la chiave API di Guilds of WoW per sincronizzare il calendario, senza addon.');
}).catch(e=>say(e.message,true));
})();
