'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {safeStorage}=require('electron');
const {fetchCalendar}=require('./gow-api.cjs');
function installGoWBridge({app,ipcMain,getWindow}){
  const configPath=path.join(app.getPath('userData'),'guilds-of-wow.json');
  let key=null,latest=null,error=null,busy=false,lastAttempt=0,offset=0,updatedAt=null;
  try{
    if(safeStorage.isEncryptionAvailable()){
      const stored=JSON.parse(fs.readFileSync(configPath,'utf8'));
      if(stored?.encrypted)key=safeStorage.decryptString(Buffer.from(stored.encrypted,'base64'));
    }
  }catch{ /* First run or unavailable keychain; users can reconfigure. */ }
  const status=()=>({configured:!!key,calendar:latest,error,updatedAt});
  function send(message){
    const window=getWindow();
    if(window&&!window.isDestroyed())window.webContents.send('warcouncil:gow-update',message);
  }
  async function sync(){
    if(!key)throw Error('Collega prima la chiave API di Guilds of WoW.');
    if(busy)return {busy:true,...status()};
    if(Date.now()-lastAttempt<60000)return {cooldown:true,...status()};
    busy=true;lastAttempt=Date.now();
    try{
      const data=await fetchCalendar(key,{offset,today:new Date().toISOString().slice(0,10)});
      offset+=data.loadedEvents;
      latest=data;error=null;updatedAt=new Date().toISOString();
      send(status());return status();
    }catch(e){
      error=e?.message||'Errore Guilds of WoW.';
      send(status());throw Error(error);
    }finally{busy=false;}
  }
  ipcMain.handle('warcouncil:gow-configure',async(_event,apiKey)=>{
    if(typeof apiKey!=='string'||apiKey.trim().length<12||apiKey.length>2048)throw Error('Chiave API non valida.');
    if(!safeStorage.isEncryptionAvailable())throw Error('Protezione credenziali del sistema non disponibile. Impossibile salvare la chiave in sicurezza.');
    key=apiKey.trim();latest=null;error=null;offset=0;lastAttempt=0;
    fs.writeFileSync(configPath,JSON.stringify({encrypted:safeStorage.encryptString(key).toString('base64')}),{mode:0o600});
    send(status());return {configured:true};
  });
  ipcMain.handle('warcouncil:gow-sync',async()=>sync());
  ipcMain.handle('warcouncil:gow-status',async()=>status());
  const timer=setInterval(()=>{if(key)void sync().catch(()=>{});},15*60*1000);
  timer.unref();
  return {attachWindow(window){window.webContents.once('did-finish-load',()=>{if(key)void sync().catch(()=>{});});},close(){clearInterval(timer);}};
}
module.exports={installGoWBridge};
