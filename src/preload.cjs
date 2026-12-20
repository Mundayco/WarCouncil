'use strict';
const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('warCouncilCalendar',{
 chooseFile:()=>ipcRenderer.invoke('warcouncil:calendar-choose'),
 getLatest:()=>ipcRenderer.invoke('warcouncil:calendar-latest'),
 onUpdate(callback){
  const handler=(_event,data)=>callback(data);
  ipcRenderer.on('warcouncil:calendar-status',handler);
  return ()=>ipcRenderer.removeListener('warcouncil:calendar-status',handler);
 }
});
