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
function updateStatus(data){
  if(data?.error){
    const waiting=data.retryAfterSeconds>0?' Riprova tra circa '+data.retryAfterSeconds+' secondi.':'';
    say(data.error+waiting,true);
    return;
  }
  if(data?.calendar){latest=data.calendar;lastSignature=null;importCalendar();}
}
bridge.onUpdate(updateStatus);
$('gow-connect').addEventListener('click',async()=>{
  try{
    const key=$('gow-key').value.trim();
    await bridge.configure(key);
    $('gow-key').value='';
    say('Chiave GoW salvata sul PC. Lettura API in corso, con richieste scaglionate.');
    const data=await bridge.sync();
    if(data.busy)say('La lettura API è già in corso.');
    else if(data.cooldown)say('Sincronizzazione limitata per rispettare GoW. Riprova tra '+data.retryAfterSeconds+' secondi.');
    else updateStatus(data);
  }catch(e){say(e.message||'Connessione GoW non riuscita.',true);}
});
$('gow-sync').addEventListener('click',async()=>{
  try{
    say('Sincronizzazione Guilds of WoW in corso (richieste scaglionate)...');
    const data=await bridge.sync();
    if(data.busy)say('Una sincronizzazione è già in corso.');
    else if(data.cooldown)say('Limite temporaneo GoW: nessuna nuova richiesta inviata. Riprova tra '+(data.retryAfterSeconds||60)+' secondi.');
    else updateStatus(data);
  }catch(e){say(e.message||'Sincronizzazione GoW non riuscita.',true);}
});
window.addEventListener('warcouncil:cloud-ready',()=>{lastSignature=null;importCalendar();});
void bridge.status().then(data=>{
  if(data.error){updateStatus(data);return;}
  if(data.calendar){latest=data.calendar;importCalendar();}
  else say(data.configured?'GoW collegato. Avvia la sincronizzazione degli eventi.':'Inserisci la chiave API di Guilds of WoW per sincronizzare il calendario, senza addon.');
}).catch(e=>say(e.message,true));
})();
