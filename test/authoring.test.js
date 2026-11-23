import assert from 'node:assert/strict';
import { test } from 'node:test';
import { authoring, readAssets } from '../scripts/bundle.mjs';
import { createWorker } from '../worker/index.js';
import { drawDiagram, paletteArt } from '../web/diagram.js';
import { sceneContents, validateProject } from '../web/project.js';

const sample = {
  title: 'Event delivery',
  scenes: ['Accept request','Publish','Consume'],
  nodes: [
    { id:'web',type:'client',label:'Browser' },
    { id:'api',type:'server' },
    { id:'other',type:'server' },
    { id:'queue',type:'queue',step:2 },
    { id:'job',type:'worker',step:3 },
  ],
  edges: [
    {from:'web',to:'api'},
    {from:'web',to:'other'},
    {from:'api',to:'queue',kind:'event'},
    {from:'queue',to:'job',kind:'event',step:1},
    {from:'api',to:'web',kind:'response'},
  ],
};

test('minimal authoring spec produces a valid editor project',()=>{
  const project = authoring.compile({title:'API',nodes:[{id:'api',type:'server'}]});
  assert.equal(project.scenes.length,1);
  assert.equal(project.nodes[0].reveal,project.scenes[0].id);
  assert.equal(project.nodes[0].title,'Server');
  assert.match(drawDiagram(project,project.scenes[0].id),/Server/);
});

test('layout separates siblings and derives reveal steps from both endpoints',()=>{
  const project = authoring.compile(sample);
  assert.deepEqual(project,authoring.compile(sample));
  const [,api,other,queue,job] = project.nodes;
  assert.equal(api.x,other.x);
  assert.notEqual(api.y,other.y);
  assert.ok(job.x>queue.x && queue.x>api.x);
  assert.equal(project.edges[3].reveal,'s3');
  assert.equal(sceneContents(project,'s1').edges.length,3);
  assert.equal(sceneContents(project,'s2').edges.length,4);
  assert.equal(sceneContents(project,'s3').edges.length,5);
  assert.match(drawDiagram(project,'s1',{editor:true,allStages:true}),/data-node="n-job" tabindex="-1"[^>]+data-reveal-step="2"/);
});

test('cyclic layouts terminate and invalid references return actionable errors',()=>{
  const cyclic = {title:'Cycle',nodes:sample.nodes.slice(0,2),edges:[{from:'web',to:'api'},{from:'api',to:'web'}]};
  assert.equal(authoring.compile(cyclic).nodes.length,2);
  assert.throws(()=>authoring.compile({...sample,edges:[{from:'web',to:'missing'}]}),/both endpoints/);
  assert.throws(()=>authoring.compile({...sample,nodes:[sample.nodes[0],sample.nodes[0]]}),/Duplicate component ID/);
  assert.throws(()=>authoring.compile({...sample,nodes:[{ ...sample.nodes[0],step:4 }]}),/exceeds/);
});

test('MCP discovery and creation return a stable link to the saved editor project',async()=>{
  const worker = createWorker(await readAssets(),authoring);
  const objects = new Map();
  const env = {BUCKET:{
    async put(key,value) { objects.set(key,value); },
    async get(key) { return objects.has(key) ? {body:objects.get(key)} : null; },
  }};
  const req = async (method,params) => worker.fetch(new Request('https://relay.example/mcp',{
    method:'POST',body:JSON.stringify({jsonrpc:'2.0',id:1,method,params}),
  }),env).then(response=>response.json());
  assert.ok((await req('server/discover')).result.capabilities.tools);
  assert.equal((await req('tools/list')).result.tools[0].name,'create_diagram');
  const params = {name:'create_diagram',arguments:sample};
  const created = (await req('tools/call',params)).result;
  assert.deepEqual((await req('tools/call',params)).result,created);
  assert.equal(objects.size,1);
  const link = new URL(created.content[0].text.split(': ').at(-1));
  const id = link.searchParams.get('diagram');
  assert.match(id,/^[a-f0-9]{24}$/);
  const asset = await worker.fetch(new Request(link),env);
  assert.match(await asset.text(),/Relay Studio/);
  const saved = await worker.fetch(new Request(link.origin+'/api/diagrams/'+id),env);
  assert.deepEqual(await saved.json(),authoring.compile(sample));
  const error = await req('tools/call',{name:'create_diagram',arguments:{...sample,scenes:[]}});
  assert.equal(error.result.isError,true);
  assert.equal(objects.size,1);
});

test('infrastructure and agent components are advertised and render in authored diagrams',()=>{
  const diagrams = [
    {
      title:'Asset request',
      scenes:['Route request','Check cache','Fetch asset'],
      nodes:[
        {id:'web',type:'client'},
        {id:'gate',type:'api-gateway'},
        {id:'balance',type:'load-balancer'},
        {id:'memory',type:'cache',step:2},
        {id:'blob',type:'object-storage',step:3},
      ],
      edges:[{from:'web',to:'gate'},{from:'gate',to:'balance'},{from:'balance',to:'memory'},{from:'balance',to:'blob'}],
    },
    {
      title:'Agent tool call',
      scenes:['Send task','Call tool','Store result'],
      nodes:[
        {id:'web',type:'client'},
        {id:'lead',type:'agent'},
        {id:'tool',type:'external-service',step:2},
        {id:'blob',type:'object-storage',step:3},
      ],
      edges:[{from:'web',to:'lead'},{from:'lead',to:'tool'},{from:'lead',to:'blob',kind:'event'}],
    },
  ];
  const advertised = authoring.tool.inputSchema.properties.nodes.items.properties.type.enum;
  for (const spec of diagrams) {
    const project = authoring.compile(spec);
    assert.deepEqual(project.nodes.slice(1).map(node=>node.type),spec.nodes.slice(1).map(node=>node.type));
    const svg = drawDiagram(project,'s3');
    assert.equal((svg.match(/class="node"/g) ?? []).length,spec.nodes.length);
    assert.doesNotMatch(svg,/undefined|NaN/);
    for (const node of project.nodes) {
      const palette = paletteArt(node.type);
      assert.ok(advertised.includes(node.type==='computer' ? 'client' : node.type));
      assert.match(palette,/<path /);
      assert.doesNotMatch(palette,/undefined|NaN/);
    }
  }
});


test('MCP area schema compiles known member IDs and defaults to the first member reveal',()=>{
  const input = {
    ...sample,
    areas:[{label:'Background tasks',members:['queue','job','job'],color:'mint'}],
  };
  const rule = authoring.tool.inputSchema.properties.areas;
  assert.deepEqual(rule.items.required,['label','members']);
  const [area] = validateProject(authoring.compile(input)).areas;
  assert.equal(area.reveal,'s2');
  assert.equal(area.color,'mint');
  assert.deepEqual(area.members,['n-queue','n-job']);
  assert.throws(()=>authoring.compile({...input,areas:[{label:'Bad',members:['missing']}]}),/every member must be a component ID/);
});
