import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import { catalog, readAssets } from './bundle.mjs';
import { createWorker } from '../worker/index.js';
import { createAuthoring } from '../worker/authoring.js';

const bundle = new URL('../dist/',import.meta.url);
await Promise.all(['server/','.openai/'].map(path=>mkdir(new URL(path,bundle),{recursive:true})));
const assets = await readAssets();
const entry = createAuthoring.toString()+'\n'+createWorker.toString()+
  '\nexport default createWorker('+JSON.stringify(assets)+',createAuthoring('+JSON.stringify(catalog)+'));\n';
await Promise.all([
  writeFile(new URL('server/index.js',bundle),entry),
  copyFile(new URL('../.openai/hosting.json',import.meta.url),new URL('.openai/hosting.json',bundle)),
]);
