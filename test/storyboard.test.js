import assert from 'node:assert/strict';
import { test } from 'node:test';
import { drawDiagram } from '../web/diagram.js';
import { exportedHTML,exportedSVG } from '../web/export.js';
import { createAuthoring } from '../worker/authoring.js';
import { sceneTiming,validateProject } from '../web/project.js';
import { diagramSource,readDiagramFile,writeDiagramSource } from '../web/source.js';
import { itemFrame,scenePresentation,setItemFrame } from '../web/storyboard.js';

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

test('storyboard spotlights the explicit flow and resumes inherited defaults in the next scene',()=>{
  const project = readDiagramFile(JSON.stringify(spec));
  const presentation = scenePresentation(project,sceneTiming(project,'s2').reveal);
  assert.equal(presentation.nodes.get('n-server')[1].emphasis,2);
  assert.equal(presentation.nodes.get('n-db')[1].emphasis,1);
  assert.equal(presentation.edges.get('e1')[1].flow,null);
  assert.equal(presentation.edges.get('e2')[1].flow,.4);
  assert.equal(presentation.edges.get('e3')[1].flow,null);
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
