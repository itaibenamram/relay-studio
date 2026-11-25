import assert from 'node:assert/strict';
import { test } from 'node:test';
import { routeConnections } from '../web/connections.js';
import { drawDiagram, nodeBox } from '../web/diagram.js';
import { exportedSVG } from '../web/export.js';
import { readDiagramFile } from '../web/source.js';

function inventoryProject() {
  return readDiagramFile(JSON.stringify({
    title:'Inventory lookup',
    scenes:['Discover tools','Call tool','Return stock'],
    nodes:[
      {id:'client',type:'api-gateway',label:'MCP client',x:320,y:350},
      {id:'server',type:'server',label:'MCP server',x:660,y:230},
      {id:'stock',type:'worker',label:'get_stock',x:910,y:325},
    ],
    edges:[
      {from:'client',to:'server',label:'tools/list'},
      {from:'client',to:'server',label:'tools/call',route:'angled',step:2},
      {from:'server',to:'stock',label:'Get stock',step:2},
      {from:'stock',to:'server',label:'Stock count',kind:'response',step:3},
    ],
  }));
}

function layout(project) {
  return routeConnections(project.edges,new Map(project.nodes.map(node=>[node.id,node])),nodeBox);
}

function midpoint(path) {
  const [first,second] = Array.from(path.matchAll(/Q[-.\d]+ [-.\d]+ ([-.\d]+) ([-.\d]+)/g),match=>match.slice(1).map(Number));
  return first.map((value,i)=>(value+second[i])/2);
}

test('parallel calls keep their lanes and a request and response share one directional route',()=>{
  const project = inventoryProject();
  const routes = layout(project);
  const [list,call,request,response] = project.edges.map(edge=>routes.get(edge.id));
  const [ax,ay] = midpoint(list.path);
  const [bx,by] = midpoint(call.path);
  assert.ok(Math.hypot(ax-bx,ay-by)>25);
  assert.notEqual(list.label.center,call.label.center);
  assert.equal(request.peer.id,project.edges[3].id);
  assert.equal(response.peer.id,project.edges[2].id);
  assert.equal(request.path,'M'+response.end+'L'+request.end);
  assert.equal(response.path,'M'+request.end+'L'+response.end);
  assert.ok(Math.cos(request.angle*Math.PI/180)>0);
  assert.ok(Math.cos(response.angle*Math.PI/180)<0);
  assert.notEqual(request.label.center,response.label.center);
  const last = project.scenes.at(-1).id;
  const canvas = drawDiagram(project,last,{allStages:true});
  assert.equal((canvas.match(/class="shared-track/g) || []).length,1);
  assert.ok(canvas.includes('path="'+request.path+'"'));
  assert.ok(canvas.includes('path="'+response.path+'"'));
  assert.match(canvas,/class="edge-arrow"[^>]*fill="#6e53a9"/);
  assert.match(canvas,/class="edge-arrow"[^>]*fill="#307664"/);
  const early = exportedSVG(project,project.scenes[1].id);
  assert.equal((early.match(/class="shared-track/g) || []).length,1);
  assert.doesNotMatch(early,/Stock count/);
});

test('an existing lane and its label keep their position when later links are revealed or exported',()=>{
  const project = inventoryProject();
  const [first,last] = [project.scenes[0].id,project.scenes.at(-1).id];
  const route = layout(project).get(project.edges[0].id);
  for (const markup of [drawDiagram(project,first,{allStages:true}),exportedSVG(project,first),exportedSVG(project,last)]) {
    assert.ok(markup.includes('d="'+route.path+'"'));
    assert.ok(markup.includes('translate('+route.label.center+')'));
  }
  assert.ok(!exportedSVG(project,first).includes('tools/call'));
  assert.ok(exportedSVG(project,last).includes('tools/call'));
});

test('a lone straight edge stays straight and a single angled edge curves',()=>{
  const project = inventoryProject();
  const [edge] = project.edges;
  project.edges = [edge];
  assert.match(layout(project).get(edge.id).path,/^M[^LQ]+L[^LQ]+$/);
  edge.route = 'angled';
  assert.match(layout(project).get(edge.id).path,/^M[^L]+L[^Q]+Q/);
});

test('a direct link detours around another component when there is room',()=>{
  const project = inventoryProject();
  const [client,server,stock] = project.nodes;
  Object.assign(client,{x:100,y:350});
  Object.assign(server,{x:800,y:350});
  Object.assign(stock,{x:450,y:350});
  project.edges = [project.edges[0]];
  const {path} = layout(project).get(project.edges[0].id);
  assert.match(path,/Q/);
  const [,y] = midpoint(path);
  const {top,bottom} = nodeBox(stock);
  assert.ok(y<top-5 || y>bottom+5);
});
