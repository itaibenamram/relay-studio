import assert from 'node:assert/strict';
import { test } from 'node:test';
import { projectIso, roundedTile } from '../web/geometry.js';
import { nodeBox, resizeComponent } from '../web/diagram.js';
import { MIN_SCALE, MAX_SCALE, exampleProject } from '../web/project.js';

test('isometric faces share the extrusion and rounded rim',()=>{
  const [x,y]=projectIso(20,20,15);
  assert.equal(x,0);
  assert.ok(Math.abs(y-1.2)<1e-8);
  const geometry=roundedTile({halfU:42,halfV:42,radius:11,topZ:15,depth:16});
  assert.match(geometry.top,/^M.*C.*Z$/);
  assert.match(geometry.outline,/^M.*C.*Z$/);
  assert.ok(geometry.top.startsWith(geometry.frontRim));
  assert.ok(!Object.values(geometry).some(path=>path.includes('NaN')));
});

test('resizing preserves the opposite corner for all four handles',()=>{
  const node=exampleProject().nodes[0];
  const initial=nodeBox(node);
  for (const corner of ['nw','ne','sw','se']) {
    const east=corner.endsWith('e');
    const south=corner.startsWith('s');
    const next=resizeComponent(node,corner,east ? 40 : -40,south ? 32 : -32);
    const enlarged=nodeBox({...node,...next});
    assert.ok(next.size>100);
    const fixed=[east ? 'left' : 'right',south ? 'top' : 'bottom'];
    assert.ok(fixed.every(key=>Math.abs(enlarged[key]-initial[key])<=.5));
  }
  assert.equal(resizeComponent(node,'se',-900,-900).size,MIN_SCALE);
  assert.equal(resizeComponent(node,'se',900,900).size,MAX_SCALE);
});
