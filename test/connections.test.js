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
  const [a,b,c,d] = path.slice(1).split(/[CL ]/).map(Number).reduce((pairs,value,i)=>{
    if (i%2) pairs.at(-1).push(value);
    else pairs.push([value]);
    return pairs;
  },[]);
  return a.map((value,i)=>(value+3*b[i]+3*c[i]+d[i])/8);
}

test('parallel MCP calls and opposing signals have distinct paths and correctly directed arrows',()=>{
  const project = inventoryProject();
  const routes = layout(project);
  const [list,call,request,response] = project.edges.map(edge=>routes.get(edge.id));
  for (const [a,b] of [[list,call],[request,response]]) {
    const [ax,ay] = midpoint(a.path);
    const [bx,by] = midpoint(b.path);
    assert.ok(Math.hypot(ax-bx,ay-by)>25);
    assert.notEqual(a.label.center,b.label.center);
  }
  assert.ok(Math.cos(request.angle*Math.PI/180)>0);
  assert.ok(Math.cos(response.angle*Math.PI/180)<0);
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
  assert.match(layout(project).get(edge.id).path,/^M[^C]+L/);
  edge.route = 'angled';
  assert.match(layout(project).get(edge.id).path,/^M[^L]+C/);
});
