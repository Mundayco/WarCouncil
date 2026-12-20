'use strict';
// Syntax-checks every JavaScript source file in src/ (no bundler, so this is the build gate).
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const dir = path.join(__dirname, '..', 'src');
const files = fs.readdirSync(dir).filter(name => /\.(c?js)$/.test(name));
for (const name of files) execFileSync(process.execPath, ['--check', path.join(dir, name)], { stdio: 'inherit' });
console.log(`OK: ${files.length} file controllati.`);
