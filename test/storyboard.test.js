import assert from 'node:assert/strict';
import { test } from 'node:test';
import { drawDiagram } from '../web/diagram.js';
import { exportedHTML,exportedSVG } from '../web/export.js';
import { createAuthoring } from '../worker/authoring.js';
import { sceneTiming,validateProject } from '../web/project.js';
import { diagramSource,readDiagramFile,writeDiagramSource } from '../web/source.js';
import { applyScene,exchangeCue,itemFrame,scenePresentation,setItemFrame } from '../web/storyboard.js';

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

test('connector activity and component highlights are independent',()=>{
  const project = readDiagramFile(JSON.stringify(spec));
  const presentation = scenePresentation(project,sceneTiming(project,'s2').reveal);
  assert.equal(presentation.nodes.get('n-client')[1].emphasis,2);
  assert.equal(presentation.nodes.get('n-server')[1].emphasis,0);
  assert.equal(presentation.nodes.get('n-db')[1].emphasis,0);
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

test('focus pulses a geometry-derived halo without animating the component outline',()=>{
  const project = readDiagramFile(JSON.stringify({
    title:'Focus shapes',
    nodes:[
      {id:'server',type:'server',frames:[{step:1,highlight:true}]},
      {id:'database',type:'database',frames:[{step:1,highlight:true}]},
    ],
  }));
  const canvas = drawDiagram(project,'s1',{allStages:true});
  assert.match(canvas,/<g class="component-art">/);
  assert.match(canvas,/<feGaussianBlur in="SourceAlpha" stdDeviation="1.25"/);
  assert.match(canvas,/<feComposite in="far-blur" in2="SourceAlpha" operator="out"/);
  assert.match(canvas,/<feMergeNode in="near-halo"\/><feMergeNode in="SourceGraphic"\/>/);
  assert.doesNotMatch(canvas,/feMorphology/);
  const staticSVG = exportedSVG(project,'s1');
  assert.match(staticSVG,/class="node scene-focused"/);
  assert.doesNotMatch(staticSVG,/id="relay-silhouette-pulse"/);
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

test('component states round-trip and connector overrides leave node emphasis untouched',()=>{
  const project = readDiagramFile(JSON.stringify({
    title:'Shared connector controls',
    scenes:['Traffic','Pause request','Pause node'],
    nodes:[
      {id:'client',type:'client',frames:[{step:1,state:'active'},{step:2,state:'active'},{step:3,state:'inactive'}]},
      {id:'api',type:'server',frames:[1,2,3].map(step=>({step,state:'highlighted'}))},
    ],
    edges:[
      {from:'client',to:'api',frames:[{step:2,active:false},{step:3,active:true}]},
      {from:'api',to:'client',kind:'response'},
    ],
  }));
  assert.deepEqual(readDiagramFile(writeDiagramSource(project)),project);
  const presentation = scenePresentation(project,sceneTiming(project,'s1').reveal);
  assert.deepEqual(presentation.nodes.get('n-client').map(frame=>frame.emphasis),[0,0,1]);
  assert.deepEqual(presentation.nodes.get('n-api').map(frame=>frame.emphasis),[2,2,2]);
  assert.deepEqual(presentation.edges.get('e1').map(frame=>frame.flow),[0,null,null]);
  assert.deepEqual(presentation.edges.get('e2').map(frame=>frame.flow),[0,0,null]);
  assert.throws(()=>diagramSource.compile({title:'Bad state',nodes:[{id:'bad',type:'note',frames:[{step:1,state:'unknown'}]}]}),/state/);
});

test('a paired response starts after request arrival and uses the same repeat period',()=>{
  const outbound = exchangeCue(.4,.3,1.25,false).split(',').map(Number);
  const inbound = exchangeCue(.3,.4,1.25,true).split(',').map(Number);
  assert.deepEqual(outbound,[.4,1.25,3.22]);
  assert.deepEqual(inbound,[2.13,1.25,3.22]);
  assert.ok(inbound[0]>outbound[0]+outbound[1]);
  assert.ok(inbound[0]+inbound[1]<outbound[0]+outbound[2]);
  assert.equal(exchangeCue(0,null,1.25,false),'');
});

test('the player starts one packet per direction on the shared exchange clock',()=>{
  const starts = [];
  const makeDirection = (id,start)=> {
    const makeTraffic = () => ({
      dataset:{},classList:{toggle(){}},cloneNode:makeTraffic,replaceWith(next){ traffic=next; },
      querySelectorAll:()=>[0,.6].map((offset,index)=>({
        dataset:{offset},
        querySelectorAll:()=>[{
          localName:'animateMotion',attrs:{},
          setAttribute(name,value){ this.attrs[name]=value; },
          beginElementAt(time){ starts.push({id,index,time,...this.attrs}); },
        }],
      })),
    });
    let traffic = makeTraffic();
    return {
      dataset:{revealStep:'0',flowSteps:'0',exchangeSteps:start+',1,2.42'},
      classList:{toggle(){}},removeAttribute(){},setAttribute(){},
      hasAttribute:attribute=>attribute==='data-flow-steps',
      querySelectorAll:()=>[],querySelector:()=>traffic,
    };
  };
  const edges = [makeDirection('request',0),makeDirection('response',1.18)];
  applyScene({classList:{toggle(){}},querySelectorAll:()=>edges},0);
  assert.deepEqual(starts.map(({id,index,time,dur})=>[id,index,time,dur]),[
    ['request',0,0,'2.42s'],['response',0,1.18,'2.42s'],
  ]);
  assert.ok(starts.every(packet=>packet.keyPoints==='0;1;1'));
});
