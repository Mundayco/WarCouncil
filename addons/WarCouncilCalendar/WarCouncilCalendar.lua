-- WarCouncil Calendar Bridge for WoW Forever, read-only.
-- SavedVariables are written by WoW on /reload, logout or exit.
WarCouncilCalendarExport = WarCouncilCalendarExport or {}
local cal=C_Calendar
local frame=CreateFrame("Frame")
local queue,current,running={},nil,false
local scanIndex,serial,lastScan=0,0,0
local queued=false
local dateNow=C_DateAndTime and C_DateAndTime.GetCurrentCalendarTime
local function stamp(t)
 if not t or not t.year or not t.month or not t.monthDay then return nil end
 return string.format("%04d-%02d-%02d",t.year,t.month,t.monthDay)
end
local function message(text)
 if DEFAULT_CHAT_FRAME then DEFAULT_CHAT_FRAME:AddMessage("|cfff0bf74[WarCouncil]|r "..text) end
end
local function finish()
 running=false;current=nil
 if cal.IsEventOpen and cal.IsEventOpen() then cal.CloseEvent() end
 if not C_EncodingUtil or not C_EncodingUtil.SerializeJSON or not C_EncodingUtil.EncodeBase64 then
  message("API esportazione non disponibile.");return
 end
 local events={}
 for _,e in ipairs(queue) do
  table.insert(events,{id=e.id,title=e.title,date=e.date,time=e.time,complete=e.complete==true,invites=e.invites or {}})
 end
 local obj={version=1,character=UnitName("player") or "",created=time(),events=events}
 local success,result=pcall(function()return C_EncodingUtil.EncodeBase64(C_EncodingUtil.SerializeJSON(obj))end)
 if success and type(result)=="string" and #result>0 then
  WarCouncilCalendarExport.payload=result
  WarCouncilCalendarExport.updated=time()
 else message("Impossibile esportare il calendario.") end
end
local nextEvent
nextEvent=function()
 scanIndex=scanIndex+1;current=queue[scanIndex]
 if not current then finish();return end
 serial=serial+1;local token=serial
 local ok=cal.OpenEvent(current.offset,current.day,current.index)
 if ok==false then current.complete=false;C_Timer.After(0.5,nextEvent);return end
 C_Timer.After(1.7,function()
  if not running or current~=queue[scanIndex] or serial~=token then return end
  local info=cal.GetEventInfo()
  if info and info.title==current.title and info.time and stamp(info.time)==current.date and cal.GetNumInvites()>0 then
   local invites={}
   for n=1,math.min(cal.GetNumInvites(),150) do
    local entry=cal.EventGetInvite(n)
    if entry and type(entry.name)=="string" and entry.name~="" then
     table.insert(invites,{name=entry.name,status=entry.inviteStatus})
    end
   end
   current.invites=invites;current.complete=(#invites>0)
  end
  if cal.IsEventOpen and cal.IsEventOpen() then cal.CloseEvent() end
  C_Timer.After(0.3,nextEvent)
 end)
end
local function collect()
 queued=false
 if running or not cal or not cal.GetMonthInfo or not dateNow then return end
 local today=dateNow();if not today then return end
 if cal.IsEventOpen and cal.IsEventOpen() then return end
 running=true;scanIndex=0;queue={};lastScan=time()
 if cal.SetAbsMonth then cal.SetAbsMonth(today.month,today.year) end
 for offset=0,2 do
  local month=cal.GetMonthInfo(offset)
  if month and month.numDays then
   for day=1,month.numDays do
    local count=math.min(cal.GetNumDayEvents(offset,day) or 0,40)
    for index=1,count do
     local ev=cal.GetDayEvent(offset,day,index)
     if ev and ev.eventType==0 and (ev.calendarType=="GUILD_EVENT" or ev.calendarType=="PLAYER") and ev.startTime then
      local date=stamp(ev.startTime)
      if date and date>=stamp(today) then
       table.insert(queue,{id=tostring(ev.eventID or date..":"..index),title=tostring(ev.title or "Raid"),date=date,
        time=string.format("%02d:%02d",ev.startTime.hour or 0,ev.startTime.minute or 0),
        offset=offset,day=day,index=index,invites={},complete=false})
      end
     end
    end
   end
  end
 end
 if #queue==0 then finish() else nextEvent() end
end
local function schedule(delay)
 if queued then return end
 queued=true;C_Timer.After(delay or 3,collect)
end
frame:RegisterEvent("PLAYER_LOGIN")
frame:RegisterEvent("CALENDAR_UPDATE_EVENT_LIST")
frame:RegisterEvent("CALENDAR_UPDATE_GUILD_EVENTS")
frame:SetScript("OnEvent",function(_,event)
 if event=="PLAYER_LOGIN" then
  C_Timer.After(8,function()if cal and cal.OpenCalendar then cal.OpenCalendar() end;schedule(3) end)
 elseif not running and time()-lastScan>30 then schedule(4) end
end)
if C_Timer.NewTicker then C_Timer.NewTicker(180,function()if not running then schedule(2) end end) end
SLASH_WARCOUNCILCAL1="/wccal"
SlashCmdList.WARCOUNCILCAL=function()schedule(1);message("Lettura avviata. Per scrivere il file su disco usa /reload o esci.")end
