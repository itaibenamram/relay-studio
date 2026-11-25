import assert from 'node:assert/strict';
import { test } from 'node:test';
import { drawDiagram } from '../web/diagram.js';
import { exportedHTML,exportedSVG } from '../web/export.js';
import { createAuthoring } from '../worker/authoring.js';
import { sceneTiming,validateProject } from '../web/project.js';
import { diagramSource,readDiagramFile,writeDiagramSource } from '../web/source.js';
import { applyScene,itemFrame,scenePresentation,setItemFrame } from '../web/storyboard.js';

const spec = {
  format:'relay/v1',title:'Tool lookup',
  scenes:['Discover','Invoke','Review'],
  sceneNotes:[{step:2,text:'Invoke tool, then read inventory.'}],
  nodes:[
    {id:'client',type:'agent',label:'MCP client',subtitle:'Idle',frames:[{step:2,label:'Tool caller',subtitle:'',highlight:true}]},
    {id:'server',type:'server',label:'MCP server'},
    {id:'db',type:'database',label:'Inventory',step:2},
  ],
  edges:[
    {from:'client',to:'server',label:'tools/list',frames:[{step:2,active:false}]},
    {from:'client',to:'server',label:'tools/call',step:2,frames:[{step:2,label:'get_stock',active:true,delay:.4}]},
    {from:'server',to:'db',label:'Read rows',step:2},
  ],
};

test('MCP frames and scene notes round-trip through editable Relay source',()=>{
  const authoring = createAuthoring(diagramSource);
  assert.ok(authoring.tool.inputSchema.properties.nodes.items.properties.frames);
  const project = validateProject(authoring.compile(spec));
  const specText = writeDiagramSource(project);
  assert.deepEqual(readDiagramFile(specText),project);
  assert.equal(project.scenes[1].note,spec.sceneNotes[0].text);
  assert.deepEqual(itemFrame(project.nodes[0],'s2'),{title:'Tool caller',detail:'',highlight:true});
  assert.equal(itemFrame(project.edges[1],'s2').delay,.4);
  assert.deepEqual(itemFrame(project.nodes[0],'s3'),{});
});

test('active links add focus without suppressing other relevant traffic',()=>{
  const project = readDiagramFile(JSON.stringify(spec));
  const presentation = scenePresentation(project,sceneTiming(project,'s2').reveal);
  assert.equal(presentation.nodes.get('n-server')[1].emphasis,2);
  assert.equal(presentation.nodes.get('n-db')[1].emphasis,1);
  assert.equal(presentation.edges.get('e1')[1].flow,null);
  assert.equal(presentation.edges.get('e2')[1].flow,.4);
  assert.equal(presentation.edges.get('e3')[1].flow,0);
  assert.equal(presentation.edges.get('e1')[2].flow,0);
  assert.equal(presentation.nodes.get('n-server')[2].emphasis,0);
  const canvas = drawDiagram(project,'s2',{editor:true,allStages:true});
  assert.match(canvas,/data-flow-steps=",0.4,0"/);
  assert.match(exportedSVG(project,'s2'),/Tool caller/);
  assert.doesNotMatch(exportedSVG(project,'s3'),/Tool caller/);
  assert.match(exportedHTML(project),/Invoke tool, then read inventory\./);
});

test('scene frames validate steps and can be reset without touching other scenes',()=>{
  const project = readDiagramFile(JSON.stringify(spec));
  setItemFrame(project.nodes[0],'s1',{title:'Ready'});
  setItemFrame(project.nodes[0],'s2',{});
  assert.equal(itemFrame(project.nodes[0],'s1').title,'Ready');
  assert.deepEqual(itemFrame(project.nodes[0],'s2'),{});
  assert.throws(()=>diagramSource.compile({...spec,sceneNotes:[{step:4,text:'Missing scene'}]}),/exceeds/);
  assert.throws(()=>diagramSource.compile({...spec,sceneNotes:[...spec.sceneNotes,...spec.sceneNotes]}),/duplicate step 2/);
});

test('visible links flow together until focus or a quiet override makes them idle',()=>{
  const project = readDiagramFile(JSON.stringify({
    title:'Parallel traffic',
    scenes:['Start','Fan out','Focus'],
    nodes:[
      {id:'source',type:'client',frames:[{step:3,highlight:true}]},
      {id:'api',type:'server'},
      {id:'storage',type:'database'},
      {id:'worker',type:'worker',step:2},
    ],
    edges:[
      {from:'source',to:'api'},
      {from:'source',to:'worker',step:2},
      {from:'api',to:'storage'},
      {from:'source',to:'storage',frames:[{step:3,active:false}]},
    ],
  }));
  const presentation = scenePresentation(project,sceneTiming(project,'s1').reveal);
  const flows = step => [...presentation.edges.values()].map(frames=>frames[step].flow);
  assert.deepEqual(flows(0),[0,null,0,0]);
  assert.deepEqual(flows(1),[0,0,0,0]);
  assert.deepEqual(flows(2),[0,0,null,null]);
});

test('focused component art renders an animated base outline and exports a static outline',()=>{
  const project = readDiagramFile(JSON.stringify({
    title:'Focus shapes',
    nodes:[
      {id:'server',type:'server',frames:[{step:1,highlight:true}]},
      {id:'database',type:'database',frames:[{step:1,highlight:true}]},
    ],
  }));
  const canvas = drawDiagram(project,'s1',{allStages:true});
  assert.match(canvas,/class="node-focus-wave"[^>]*>\s*<path d="M/);
  assert.match(canvas,/class="node-focus-wave"[^>]*>\s*<ellipse cy="21"/);
  const staticSVG = exportedSVG(project,'s1');
  assert.match(staticSVG,/class="node-focus"/);
  assert.doesNotMatch(staticSVG,/class="node-focus-wave"/);
  assert.match(exportedHTML(project),/setPlaybackMotion\(svg,motion\)/);
});

test('packets keep their phase across scenes and cancel delays when a link goes quiet',()=>{
  const starts = [];
  const makeTraffic = () => ({
    dataset:{},classList:{toggle(){}},
    cloneNode:makeTraffic,
    replaceWith(next){ traffic = next; },
    querySelectorAll:()=>[0,.6].map(offset=>({
      dataset:{offset},
      querySelectorAll:()=>[{beginElementAt:time=>starts.push(time)}],
    })),
  });
  let traffic = makeTraffic();
  let now = 0;
  const edge = {
    dataset:{revealStep:'0',flowSteps:'0,0,,2,0'},
    classList:{toggle(){}},removeAttribute(){},setAttribute(){},
    hasAttribute:attribute=>attribute==='data-flow-steps',
    querySelectorAll:()=>[],querySelector:()=>traffic,
  };
  const svg = {getCurrentTime:()=>now,classList:{toggle(){}},querySelectorAll:()=>[edge]};
  applyScene(svg,0);
  const running = traffic;
  now = 1;
  applyScene(svg,1);
  assert.equal(traffic,running);
  assert.deepEqual(starts,[0,.6]);
  applyScene(svg,2);
  assert.notEqual(traffic,running);
  assert.equal(traffic.dataset.delay,'');
  applyScene(svg,3);
  assert.deepEqual(starts,[0,.6,2,2.6]);
  now = 2;
  applyScene(svg,4);
  assert.deepEqual(starts,[0,.6,2,2.6,0,.6]);
});
