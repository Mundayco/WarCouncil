const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../src/index.html'),'utf8');
const ui=fs.readFileSync(path.join(__dirname,'../src/cloud-ui.js'),'utf8');
const { CloudApi } = require('../src/cloud-api.js');
test('unico archivio: nessuna creazione gilda nel client',()=>{
  for(const id of ['cloud-create','cloud-new-guild','cloud-guilds','cloud-select']){
    assert.doesNotMatch(html,new RegExp('id="'+id+'"'));
    assert.doesNotMatch(ui,new RegExp(id));
  }
  assert.equal(typeof new CloudApi().createGuild,'undefined');
});
test('solo Supabase: nessuna modalità locale né importazione di dati locali',()=>{
  assert.match(ui,/guilds\.length !== 1/);
  for(const id of ['cloud-import','cloud-use','cloud-restore','cloud-preview','local-reset']){
    assert.doesNotMatch(html,new RegExp('id="'+id+'"'));
  }
  assert.doesNotMatch(html,/local-reset\.js/);
  assert.match(html,/id="cloud-officer-add"/);
  const roster=fs.readFileSync(path.join(__dirname,'../src/roster.js'),'utf8');
  assert.doesNotMatch(roster,/warcouncil-rosters-v1/);
  assert.doesNotMatch(roster,/localStorage/);
});
test('l’accesso viene ripreso all’avvio dal token salvato',()=>{
  assert.match(ui,/sessionStore\.load\(\)/);
  assert.match(ui,/api\.resume\(/);
  assert.match(ui,/api\.onSession\s*=/);
});
