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
test('l’account vede l’archivio unico e l’importazione resta esplicita',()=>{
  assert.match(ui,/guilds\.length !== 1/);
  assert.match(ui,/await loadGuildPreview\(\)/);
  assert.match(html,/id="cloud-import"/);
  assert.match(html,/id="cloud-use"/);
  assert.match(html,/id="cloud-officer-add"/);
});
