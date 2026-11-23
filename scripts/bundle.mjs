import { readFile } from 'node:fs/promises';
import { components, colors, flowColors } from '../web/catalog.js';
import { LIMITS, AREA_DEFAULTS } from '../web/project.js';
import { createAuthoring } from '../worker/authoring.js';

const assets = {
  '/': ['index.html','text/html'],
  '/style.css': ['style.css','text/css'],
  '/app.js': ['app.js','text/javascript'],
  '/inspector.js': ['inspector.js','text/javascript'],
  '/export.js': ['export.js','text/javascript'],
  '/areas.js': ['areas.js','text/javascript'],
  '/catalog.js': ['catalog.js','text/javascript'],
  '/project.js': ['project.js','text/javascript'],
  '/geometry.js': ['geometry.js','text/javascript'],
  '/diagram.js': ['diagram.js','text/javascript'],
  '/relay.svg': ['relay.svg','image/svg+xml'],
  '/favicon.ico': ['relay.svg','image/svg+xml'],
};

async function readAsset([name,mime]) {
  return { type:mime+'; charset=utf-8',body:await readFile(new URL('../web/'+name,import.meta.url),'utf8') };
}

export const catalog = {
  types:Object.fromEntries(Object.entries(components).map(([id,type])=>[id==='computer'?'client':id,{...type,id}])),
  colors:Object.keys(colors),
  signals:Object.keys(flowColors),
  limits:LIMITS,
  areaDefaults:AREA_DEFAULTS,
};

export const authoring = createAuthoring(catalog);

export async function readAssets() {
  return Object.fromEntries(await Promise.all(Object.entries(assets).map(async ([route,asset])=>[route,await readAsset(asset)])));
}
