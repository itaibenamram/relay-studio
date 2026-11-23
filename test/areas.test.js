import assert from 'node:assert/strict';
import { test } from 'node:test';
import { projectIso, unprojectIso } from '../web/geometry.js';
import { areaGeometry, drawnArea, areaMembersInBox } from '../web/areas.js';
import { diagramBox, drawDiagram, nodeBox } from '../web/diagram.js';
import { AREA_DEFAULTS, exampleProject, sceneContents, validateProject } from '../web/project.js';
import { exportedHTML, exportedSVG } from '../web/export.js';
import { inspectorMarkup } from '../web/inspector.js';

const outline = {
  ...AREA_DEFAULTS,x:140,y:270,id:'group-demo',title:'Work & <Review>',
  color:'mint',members:['gateway','queue'],reveal:'persist',
};
const example = () => ({ ...exampleProject(),areas:[{...outline}] });

test('legacy version 1 diagrams load with an empty area list',()=>{
  const { areas, ...legacy } = exampleProject();
  assert.deepEqual(validateProject(legacy).areas,[]);
  assert.deepEqual(validateProject(example()).areas,[outline]);
});

test('area membership validation preserves unique existing members',()=>{
  const makeProject = members=>({...exampleProject(),areas:[{...outline,members}]});
  assert.deepEqual(validateProject(makeProject(['queue','queue'])).areas[0].members,['queue']);
  assert.throws(()=>validateProject(makeProject(['missing'])),/invalid area member/);
});

test('a reverse drag selects the same visible members and produces an empty footprint',()=>{
  const points = [{ x:500,y:400 },{ x:100,y:120 }];
  const nodes = sceneContents(example(),'request').nodes;
  assert.deepEqual(areaMembersInBox(nodes,...points),['client','gateway']);
  assert.deepEqual(areaMembersInBox(nodes,...points.reverse()),['client','gateway']);
  const shape = drawnArea(...points);
  assert.equal(shape.x,300);
  assert.equal(shape.y,260);
  assert.ok(shape.width>100 && shape.depth>100);
  const [u,v] = unprojectIso(40,120);
  const [x,y] = projectIso(u,v);
  assert.ok(Math.abs(x-40)<1e-9 && Math.abs(y-120)<1e-9);
});

test('group footprint moves with all members and expands with padding',()=>{
  const project = example();
  const byId = new Map(project.nodes.map(node=>[node.id,{...node}]));
  const before = areaGeometry(outline,byId,nodeBox);
  for (const id of outline.members) {
    const member = byId.get(id);
    member.x += 47;
    member.y -= 18;
  }
  const after = areaGeometry(outline,byId,nodeBox);
  assert.ok(Math.abs(after.x-before.x-47)<1e-8);
  assert.ok(Math.abs(after.y-before.y+18)<1e-8);
  assert.ok(Math.abs(after.width-before.width)<1e-8);
  const expanded = areaGeometry({...outline,padding:outline.padding+10},byId,nodeBox);
  assert.equal(expanded.width,after.width+20);
});

test('areas reveal over time, render behind objects, and survive both vector and animated export',()=>{
  const project = example();
  assert.equal(sceneContents(project,'request').areas.length,0);
  assert.equal(sceneContents(project,'persist').areas.length,1);
  const canvas = drawDiagram(project,'request',{editor:true,allStages:true});
  assert.match(canvas,/class="diagram-area scene-hidden"[^>]*data-reveal-step="1"[^>]*tabindex="-1"/);
  assert.ok(canvas.indexOf('<g class="diagram-area')<canvas.indexOf('<g class="edge"'));
  assert.doesNotMatch(exportedSVG(project,'request'),/Work &amp; &lt;Review&gt;/);
  assert.match(exportedSVG(project,'persist'),/Work &amp; &lt;Review&gt;/);
  assert.match(exportedHTML(project),/Work &amp; &lt;Review&gt;/);
  assert.doesNotMatch(exportedSVG(project,'persist'),/data-area="/);
  const distant = {...exampleProject(),nodes:[],edges:[],areas:[{...outline,x:1500,members:[]}]};
  const box = diagramBox(distant,'full');
  assert.ok(box.x+box.width>1500);
});

test('area inspector exposes membership, appearance, and size controls',()=>{
  const project = example();
  const group = inspectorMarkup(project,'area',outline);
  assert.match(group,/data-area-member="queue" checked/);
  assert.match(group,/data-area-member="client">/);
  assert.match(group,/data-field="padding"/);
  const standalone = inspectorMarkup(project,'area',{...outline,members:[]});
  assert.match(standalone,/data-field="width"/);
  assert.match(standalone,/data-field="depth"/);
});
