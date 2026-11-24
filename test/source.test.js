import assert from 'node:assert/strict';
import { test } from 'node:test';
import { exportedSVG } from '../web/export.js';
import { AREA_DEFAULTS, exampleProject, validateProject } from '../web/project.js';
import { diagramSource, readDiagramFile, writeDiagramSource } from '../web/source.js';

test('a compact authoring spec omits layout and visual defaults on export',()=>{
  const input = {
    title:'Cache lookup',
    scenes:['Receive request','Check cache'],
    nodes:[{id:'api',type:'server'},{id:'cache',type:'cache',step:2}],
    edges:[{from:'api',to:'cache',label:'Lookup'}],
    areas:[{label:'Backend',members:['api','cache']}],
  };
  const project = readDiagramFile(JSON.stringify(input));
  const file = writeDiagramSource(project);
  assert.deepEqual(JSON.parse(file),{format:'relay/v1',...input});
  assert.deepEqual(readDiagramFile(file),project);
  assert.deepEqual(validateProject(diagramSource.compile(JSON.parse(file))),project);
});

test('editor changes round-trip through the source without altering the rendered scenes',()=>{
  const project = exampleProject();
  const [client,api,store] = project.nodes;
  client.x -= 843;
  client.y += 12;
  client.size = 144;
  client.detail = '';
  api.color = 'pink';
  project.edges[1].route = 'angled';
  project.edges[1].motion = 'off';
  project.edges[1].reveal = 'request';
  project.areas = [
    {...AREA_DEFAULTS,id:'group-app',title:'App tier',members:[client.id,api.id],padding:44,x:335,y:255,reveal:'persist'},
    {...AREA_DEFAULTS,id:'group-label',title:'Future capacity',members:[],color:'mint',x:1470,y:110,width:320,depth:184,reveal:'full'},
  ];
  const file = writeDiagramSource(project);
  const restored = readDiagramFile(file);
  assert.deepEqual(restored.scenes.map(({duration})=>duration),[3,3,4,6]);
  assert.equal(restored.nodes[0].size,144);
  assert.equal(restored.nodes[0].detail,'');
  assert.equal(restored.nodes[2].x,store.x);
  assert.equal(restored.edges[1].reveal,restored.scenes[0].id);
  assert.deepEqual(restored.areas[0].members,restored.nodes.slice(0,2).map(({id})=>id));
  assert.deepEqual(restored.areas[1],{...project.areas[1],id:restored.areas[1].id,reveal:restored.scenes.at(-1).id});
  for (const [index,scene] of project.scenes.entries()) {
    assert.equal(exportedSVG(restored,restored.scenes[index].id),exportedSVG(project,scene.id));
  }
  assert.equal(writeDiagramSource(restored),file);
});

test('legacy snapshots and diagrams with only an area still open',()=>{
  const {areas, ...snapshot} = exampleProject();
  assert.deepEqual(readDiagramFile(JSON.stringify(snapshot)),exampleProject());
  const empty = {...snapshot,scenes:snapshot.scenes.slice(0,1),nodes:[],edges:[],areas:[
    {...AREA_DEFAULTS,id:'region',title:'Reserved',members:[],x:520,y:300,reveal:'request'},
  ]};
  const restored = readDiagramFile(writeDiagramSource(empty));
  assert.equal(restored.nodes.length,0);
  assert.equal(restored.areas[0].title,'Reserved');
  assert.match(writeDiagramSource(restored),/"members": \[\]/);
});

test('source aliases are deterministic, unique, and reusable after import',()=>{
  const project = {...exampleProject(),edges:[],areas:[]};
  project.nodes = project.nodes.slice(0,4).map((node,index)=>({
    ...node,id:['api','n-api','legacy ID with punctuation!',
      'a959d2b0-db7d-4819-a832-bf6813d16082'][index],
  }));
  project.edges.push({ id:'x',from:'api',to:'n-api',title:'',kind:'request',motion:'flow',route:'straight',reveal:'request' });
  const file = writeDiagramSource(project);
  const spec = JSON.parse(file);
  const ids = spec.nodes.map(node=>node.id);
  assert.equal(new Set(ids).size,project.nodes.length);
  assert.notEqual(spec.edges[0].from,spec.edges[0].to);
  assert.equal(writeDiagramSource(readDiagramFile(file)),file);
});

test('invalid source metadata and broken references return useful errors',()=>{
  const input = {title:'Test',nodes:[{id:'db',type:'database'}]};
  const read = value=>readDiagramFile(JSON.stringify(value));
  assert.throws(()=>read({...input,format:'relay/v2'}),/diagram.format.*relay\/v1/);
  assert.throws(()=>read({...input,scenes:['Start','Next'],sceneDurations:[3]}),/one duration per scene/);
  assert.throws(()=>read({...input,nodes:[{id:'db',type:'database',size:600}]}),/nodes\[0\].size/);
  assert.throws(()=>read({...input,areas:[{label:'Data',members:['missing']}]}),/every member must be a component ID/);
});
