'use strict';
/* Only decodes a bounded base64 JSON value. Never executes WoW Lua. */
const fs=require('node:fs');const path=require('node:path');
function parseCalendarSavedVariables(text){
 if(typeof text!=='string'||text.length>4000000)throw Error('File calendario non valido o troppo grande.');
 if(!/^\s*WarCouncilCalendarExport\s*=\s*\{/m.test(text))throw Error('Questo non è un export WarCouncilCalendar.');
 const found=text.match(/(?:\[\s*"payload"\s*\]|\bpayload)\s*=\s*"([A-Za-z0-9+/=]+)"/);
 if(!found)throw Error('Nessuna esportazione disponibile. Entra in WoW, poi fai /reload o esci dal gioco.');
 const data=JSON.parse(Buffer.from(found[1],'base64').toString('utf8'));
 if(!data||data.version!==1||!Array.isArray(data.events)||data.events.length>200)throw Error('Formato esportazione non supportato.');
 return data;
}
function installCalendarBridge({app,ipcMain,dialog,getWindow}){
 const config=path.join(app.getPath('userData'),'wow-calendar-source.json');
 let source=null,stamp=null,lastData=null,lastError=null,busy=false;
 try{const saved=JSON.parse(fs.readFileSync(config,'utf8'));if(typeof saved?.file==='string'&&path.basename(saved.file).toLowerCase()==='warcouncilcalendar.lua')source=saved.file;}catch{}
 function send(data){const win=getWindow();if(win&&!win.isDestroyed())win.webContents.send('warcouncil:calendar-status',data);}
 async function check(){
  if(!source||busy)return;busy=true;
  try{
   const info=await fs.promises.stat(source);if(info.size>4000000)throw Error('Il file calendario supera 4 MB.');
   const next=info.mtimeMs+':'+info.size;if(next===stamp&&lastData)return;
   const data=parseCalendarSavedVariables(await fs.promises.readFile(source,'utf8'));
   stamp=next;lastData=data;lastError=null;send({connected:true,calendar:data});
  }catch(e){const msg=e.message||'Errore lettura calendario WoW.';if(msg!==lastError)send({connected:false,error:msg});lastError=msg;}finally{busy=false;}
 }
 ipcMain.handle('warcouncil:calendar-choose',async()=>{
  const opts={title:'Seleziona WarCouncilCalendar.lua da WTF / SavedVariables',properties:['openFile'],filters:[{name:'WoW SavedVariables',extensions:['lua']}]};
  const win=getWindow();const out=win?await dialog.showOpenDialog(win,opts):await dialog.showOpenDialog(opts);
  if(out.canceled||!out.filePaths[0])return {canceled:true};
  const chosen=out.filePaths[0];
  if(path.basename(chosen).toLowerCase()!=='warcouncilcalendar.lua')throw Error('Scegli il file WarCouncilCalendar.lua creato dall’addon.');
  source=chosen;stamp=null;lastData=null;
  fs.writeFileSync(config,JSON.stringify({file:source}),{mode:0o600});
  await check();return {canceled:false};
 });
 ipcMain.handle('warcouncil:calendar-latest',async()=>{if(source&&!lastData)await check();return {configured:!!source,calendar:lastData,error:lastError};});
 const timer=setInterval(()=>{void check();},12000);timer.unref();
 return {attachWindow(win){win.webContents.once('did-finish-load',()=>{void check();});},close(){clearInterval(timer);}};
}
module.exports={parseCalendarSavedVariables,installCalendarBridge};