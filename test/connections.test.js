import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeTwoWay,pairResponses,routeConnections } from '../web/connections.js';
import { applyScene, componentAttachment, drawDiagram, nodeBox } from '../web/diagram.js';
import { sceneTiming } from '../web/project.js';
import { scenePresentation } from '../web/storyboard.js';
import { exportedSVG } from '../web/export.js';
import { readDiagramFile,writeDiagramSource } from '../web/source.js';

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
  return routeConnections(project.edges,new Map(project.nodes.map(node=>[node.id,node])),nodeBox,componentAttachment);
}

function midpoint(path) {
  const points = path.slice(1).split(/[LC ]/).map(Number);
  if (points.length===4) return [(points[0]+points[2])/2,(points[1]+points[3])/2];
  return [0,1].map(i=>(points[i]+3*points[i+2]+3*points[i+4]+points[i+6])/8);
}

test('parallel calls keep their lanes and a request and response share one directional route',()=>{
  const project = inventoryProject();
  const routes = layout(project);
  const [list,call,request,response] = project.edges.map(edge=>routes.get(edge.id));
  const [ax,ay] = midpoint(list.path);
  const [bx,by] = midpoint(call.path);
  assert.ok(Math.hypot(ax-bx,ay-by)>12);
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
  assert.match(layout(project).get(edge.id).path,/^M[^LC]+L[^LC]+$/);
  edge.route = 'angled';
  assert.match(layout(project).get(edge.id).path,/^M[^LC]+C/);
});

test('a direct link detours around another component when there is room',()=>{
  const project = inventoryProject();
  const [client,server,stock] = project.nodes;
  Object.assign(client,{x:100,y:350});
  Object.assign(server,{x:800,y:350});
  Object.assign(stock,{x:450,y:350});
  project.edges = [project.edges[0]];
  const {path} = layout(project).get(project.edges[0].id);
  assert.match(path,/C/);
  const [,y] = midpoint(path);
  const {top,bottom} = nodeBox(stock);
  assert.ok(y<top-5 || y>bottom+5);
});

test('links, shared tracks and components cannot be dimmed before their reveal',()=>{
  const project = inventoryProject();
  project.nodes[2].reveal = 's2';
  project.nodes[2].frames = {s1:{state:'inactive'}};
  project.edges[2].reveal = 's1';
  const markup = drawDiagram(project,'s1',{allStages:true,editor:true,selection:{id:project.edges[2].id}});
  assert.match(markup,/class="shared-track scene-hidden"\s+data-reveal-step="1"/);
  assert.match(markup,/class="edge scene-hidden is-selected"/);
  assert.match(markup,/class="node scene-hidden" data-node="n-stock"/);
  assert.doesNotMatch(markup,/class="[^"]*scene-hidden[^"]*scene-muted/);

  const classes = new Set();
  const track = {
    dataset:{revealStep:'1',emphasis:'112'},
    classList:{toggle(name,on){ if (on) classes.add(name); else classes.delete(name); }},
    hasAttribute:()=>false,
    setAttribute(){},
    removeAttribute(){},
    querySelectorAll:()=>[],
  };
  const svg = {classList:{toggle(){}},querySelectorAll:()=>[track]};
  applyScene(svg,0);
  assert.deepEqual([...classes],['scene-hidden']);
  applyScene(svg,1);
  assert.deepEqual([...classes],['scene-muted']);
  applyScene(svg,2);
  assert.deepEqual([...classes],['scene-focused']);
  applyScene(svg,0);
  assert.deepEqual([...classes],['scene-hidden']);
});

test('a direct route touches the projected laptop base at a diagonal and honors component scale',()=>{
  const project = readDiagramFile(JSON.stringify({
    title:'Port placement',
    nodes:[{id:'web',type:'client',x:140,y:380,size:140},{id:'api',type:'server',x:405,y:220}],
    edges:[{from:'web',to:'api'}],
  }));
  const [edge] = project.edges;
  const {path} = layout(project).get(edge.id);
  const coordinates = path.slice(1).split(/[L ]/).map(Number);
  const start = coordinates.slice(0,2);
  const {perimeter} = componentAttachment(project.nodes[0]);
  const distance = Math.min(...perimeter.map(([x,y],index)=>{
    const [u,v] = perimeter[(index+1)%perimeter.length];
    const dx = u-x, dy = v-y;
    const fraction = Math.max(0,Math.min(1,((start[0]-x)*dx+(start[1]-y)*dy)/(dx*dx+dy*dy || 1)));
    return Math.hypot(start[0]-x-fraction*dx,start[1]-y-fraction*dy);
  }));
  assert.ok(distance<1);
  assert.ok(start[0]>project.nodes[0].x);
});

test('two-way creation adds both directions in one scene and starts the exchange even with other components focused',()=>{
  const project = inventoryProject();
  project.nodes[2].frames = {s1:{state:'highlighted'}};
  const [client,server] = project.nodes;
  let counter = 0;
  const options = {from:client.id,to:server.id,sceneId:'s1',createId:()=>String(++counter)};
  const result = makeTwoWay([],options);
  const [request,response] = result.edges;
  assert.deepEqual([request.kind,request.from,request.to],['request',client.id,server.id]);
  assert.deepEqual([response.kind,response.from,response.to],['response',server.id,client.id]);
  assert.equal(pairResponses(result.edges).get(request.id),response);
  assert.equal(makeTwoWay(result.edges,options).edges,result.edges);
  const presentation = scenePresentation({...project,edges:result.edges},sceneTiming(project,'s1').reveal);
  assert.deepEqual(result.edges.map(edge=>presentation.edges.get(edge.id)[0].flow),[0,0]);
});

test('converting a selected parallel request keeps the response on that request through source export',()=>{
  const project = inventoryProject();
  const [first,second] = project.edges;
  let counter = 0;
  const {edges,id} = makeTwoWay(project.edges,{
    from:second.from,to:second.to,selected:second,sceneId:'s2',createId:()=>`new-${++counter}`,
  });
  assert.equal(id,second.id);
  assert.equal(edges.length,project.edges.length+1);
  assert.equal(pairResponses(edges).has(first.id),false);
  assert.equal(pairResponses(edges).get(second.id).kind,'response');
  assert.equal(edges[1].title,second.title);
  const imported = readDiagramFile(writeDiagramSource({...project,edges}));
  assert.equal(pairResponses(imported.edges).has(imported.edges[0].id),false);
  assert.equal(pairResponses(imported.edges).get(imported.edges[1].id).kind,'response');
});
