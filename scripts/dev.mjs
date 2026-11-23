import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { parseArgs } from 'node:util';
import { authoring, readAssets } from './bundle.mjs';
import { createWorker } from '../worker/index.js';

const { values } = parseArgs({ options:{
  host:{type:'string'}, port:{type:'string'}, strictPort:{type:'boolean'},
} });
const host = values.host ?? '0.0.0.0';
const port = Number(values.port ?? process.env.PORT ?? 4173);
const objects = new Map();
const env = { BUCKET:{
  async put(key,value) { objects.set(key,value); },
  async get(key) { return objects.has(key) ? {body:objects.get(key)} : null; },
} };

createServer(async (req,res)=>{
  try {
    const origin = 'http://'+req.headers.host;
    const body = ['GET','HEAD'].includes(req.method) ? undefined : Readable.toWeb(req);
    const request = new Request(new URL(req.url,origin),{method:req.method,headers:req.headers,body,duplex:'half'});
    const worker = createWorker(await readAssets(),authoring);
    const response = await worker.fetch(request,env);
    res.writeHead(response.status,Object.fromEntries(response.headers));
    if (response.body) Readable.fromWeb(response.body).pipe(res);
    else res.end();
  } catch (error) {
    console.error(error);
    res.writeHead(500).end('Internal error');
  }
}).listen(port,host,()=>console.log('Relay Studio listening on port '+port));
