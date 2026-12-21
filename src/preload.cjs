'use strict';
const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('warCouncilGoW',{
  configure:apiKey=>ipcRenderer.invoke('warcouncil:gow-configure',apiKey),
  sync:()=>ipcRenderer.invoke('warcouncil:gow-sync'),
  status:()=>ipcRenderer.invoke('warcouncil:gow-status'),
  onUpdate(callback){
    const handler=(_event,data)=>callback(data);
    ipcRenderer.on('warcouncil:gow-update',handler);
    return ()=>ipcRenderer.removeListener('warcouncil:gow-update',handler);
  }
});
contextBridge.exposeInMainWorld('warCouncilSession',{
  load:()=>ipcRenderer.invoke('warcouncil:session-load'),
  save:data=>ipcRenderer.invoke('warcouncil:session-save',data),
  clear:()=>ipcRenderer.invoke('warcouncil:session-clear')
});
