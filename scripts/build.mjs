import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import { authoring, readAssets } from './bundle.mjs';
import { createWorker } from '../worker/index.js';
import { createDiagramSource, sourceCatalog } from '../web/source.js';

const bundle = new URL('../dist/',import.meta.url);
await Promise.all(['server/','.openai/'].map(path=>mkdir(new URL(path,bundle),{recursive:true})));
const assets = await readAssets();
const entry = createDiagramSource.toString()+'\n'+createWorker.toString()+
  '\nconst source = createDiagramSource('+JSON.stringify(sourceCatalog)+');'+
  '\nexport default createWorker('+JSON.stringify(assets)+',{tool:'+JSON.stringify(authoring.tool)+',compile:source.compile});\n';
await Promise.all([
  writeFile(new URL('server/index.js',bundle),entry),
  copyFile(new URL('../.openai/hosting.json',import.meta.url),new URL('.openai/hosting.json',bundle)),
]);
