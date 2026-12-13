const test = require('node:test');
const assert = require('node:assert/strict');
const s = require('../src/selection.js');
const { renameMember, removeMember } = require('../src/member-management.js');

const member = (name, role, offSpec = null, priority = 0, fixed = false) => ({ name, role, offSpec, priority, fixed });
const dps = (count, offSpec = null) => Array.from({ length: count }, (_, n) => member('D' + n, 'DPS', n === 0 ? offSpec : null, 2));
const raid = (members, size = 10) => ({ size, available: members.map(m => m.name), selected: [], proposed: false });

test('la Off Spec non viene usata quando i main Tank e Healer sono sufficienti', () => {
  const members = [member('T1','TANK',null,0,true), member('T2','TANK',null,0,true),
    member('H1','HEALER',null,0,true), member('H2','HEALER',null,0,true), ...dps(7,'TANK')];
  const r = raid(members);
  const plan = s.propose(members, r, {});
  assert.equal(plan.selected.length,10);
  assert.equal(plan.assignedRoles.D0,'DPS');
  assert.deepEqual(plan.missing,{TANK:0,HEALER:0,DPS:0});
  r.selected = plan.selected; r.assignedRoles=plan.assignedRoles;
  assert.equal(s.validRoster(members,r),true);
});

test('se manca un Tank il DPS con Off Spec Tank entra come Tank, una sola volta', () => {
  const members = [member('T1','TANK',null,0,true),member('H1','HEALER',null,0,true),
    member('H2','HEALER',null,0,true),...dps(7,'TANK')];
  const r=raid(members);const plan=s.propose(members,r,{});
  assert.equal(plan.assignedRoles.D0,'TANK');
  assert.equal(plan.selected.filter(name => name==='D0').length,1);
  assert.deepEqual(s.countByRole(plan.selected,members,plan.assignedRoles),{TANK:2,HEALER:2,DPS:6});
  r.selected=plan.selected; r.assignedRoles=plan.assignedRoles;
  assert.equal(s.validRoster(members,r),true);
});

test('la Off Spec Healer rimedia alla carenza di Healer', () => {
  const members=[member('T1','TANK'),member('T2','TANK'),member('H1','HEALER'),...dps(7,'HEALER')];
  const result=s.propose(members,raid(members),{});
  assert.equal(result.assignedRoles.D0,'HEALER');
  assert.equal(result.missing.HEALER,0);
});

test('il matching rialloca un Healer con Off Spec Tank quando nessun altro può fare il Tank', () => {
  const members=[member('T1','TANK'),member('H1','HEALER',null,0,true),
    member('H2','HEALER',null,0,true),member('H3','HEALER','TANK',0,false),...dps(6)];
  const result=s.propose(members,raid(members),{});
  assert.equal(result.assignedRoles.H3,'TANK');
  assert.deepEqual(result.missing,{TANK:0,HEALER:0,DPS:0});
});

test('un ruolo assegnato Off Spec diverso da quello registrato non è valido', () => {
  const members=[member('T1','TANK'),member('H1','HEALER'),member('H2','HEALER'),...dps(7)];
  const r=raid(members);r.selected=['T1','H1','H2','D0','D1','D2','D3','D4','D5','D6'];
  r.assignedRoles={ D0:'TANK' };
  assert.equal(s.validRoster(members,r),false);
});

test('la modifica del nome aggiorna dati, assegnazioni, cronologia e punteggio storico', () => {
  const state={ members:[member('Old','DPS','HEALER'),member('Altra','TANK')], raids:{
    a:{available:['Old'],selected:['Old'],attended:['Old'],assignedRoles:{Old:'HEALER'},memberRoles:{Old:'DPS'},scoreChanges:[{name:'Old',before:2,after:1}],completed:true},
    b:{available:['Old','Altra'],selected:['Old'],attended:[],assignedRoles:{Old:'HEALER'},proposed:true},
  }};
  assert.deepEqual(renameMember(state,'Old','New'),{ok:true,name:'New'});
  assert.equal(state.members[0].name,'New');
  assert.equal(state.members[0].offSpec,'HEALER');
  for(const record of Object.values(state.raids)) {
    assert.equal(record.available.includes('Old'),false);
    assert.equal(record.selected.includes('Old'),false);
    assert.equal(record.assignedRoles.New,'HEALER');
  }
  assert.deepEqual(state.raids.a.attended,['New']);
  assert.equal(state.raids.a.scoreChanges[0].name,'New');
  assert.equal(state.raids.a.memberRoles.New,'DPS');
  assert.equal(removeMember(state,'New').ok,true);
  assert.deepEqual(state.raids.a.selected,['New']);
});

test('la modifica del nome blocca duplicati case insensitive e nomi vuoti senza alterare dati', () => {
  const state={members:[member('Old','DPS'),member('Altra','HEALER')],raids:{x:{selected:['Old'],completed:true}}};
  const original=JSON.stringify(state);
  assert.equal(renameMember(state,'Old',' ALTRA ').reason,'duplicate');
  assert.equal(renameMember(state,'Old',' ').reason,'invalid-name');
  assert.equal(JSON.stringify(state),original);
});

test('non si può riutilizzare il nome storico di un personaggio già rimosso', () => {
  const state={members:[member('Old','DPS')], raids:{x:{selected:['ExMembro'], completed:true}}};
  assert.equal(renameMember(state,'Old','ExMembro').reason,'historical-duplicate');
});

test('la pagina Membri espone Main Spec, Off Spec e modifica nome', () => {
  const fs=require('node:fs');
  const html=fs.readFileSync(require('node:path').join(__dirname,'../src/index.html'),'utf8');
  const js=fs.readFileSync(require('node:path').join(__dirname,'../src/roster.js'),'utf8');
  assert.match(html,/id="member-offspec"/);
  assert.match(html,/id="rename-dialog"/);
  assert.match(js,/memberManager\.renameMember\(state, oldName, renameInput\.value\)/);
  assert.match(js,/raid\.assignedRoles = proposal\.assignedRoles/);
});
