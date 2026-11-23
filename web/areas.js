import { colors, esc } from './catalog.js';
import { projectIso, unprojectIso, roundedTile } from './geometry.js';
import { AREA_DEFAULTS, AREA_MIN_SIZE, AREA_MAX_SIZE } from './project.js';

export function areaMembersInBox(nodes,first,last) {
  const left = Math.min(first.x,last.x);
  const right = Math.max(first.x,last.x);
  const top = Math.min(first.y,last.y);
  const bottom = Math.max(first.y,last.y);
  return nodes.filter(node=>node.x>=left && node.x<=right && node.y>=top && node.y<=bottom).map(node=>node.id);
}

export function drawnArea(first,last) {
  const span = Math.max(Math.abs(last.x-first.x)/1.8,Math.abs(last.y-first.y)/.81);
  const size = Math.min(AREA_MAX_SIZE,Math.max(AREA_MIN_SIZE,Math.round(span)));
  return {
    x:Math.round((first.x+last.x)/2), y:Math.round((first.y+last.y)/2),
    width:size, depth:size,
  };
}

export function areaGeometry(area,byId,componentBox) {
  const members = area.members.map(id=>byId.get(id)).filter(Boolean);
  let [u,v] = unprojectIso(area.x,area.y);
  let { width,depth } = area;
  if (members.length) {
    const uMin = [], uMax = [], vMin = [], vMax = [];
    for (const node of members) {
      const scale = node.size/100;
      const radius = (node.type==='database' ? 31 : 42)*scale;
      const [floorU,floorV] = unprojectIso(node.x,node.y+12*scale);
      const [labelU,labelV] = unprojectIso(node.x,componentBox(node,true).bottom-6*scale);
      uMin.push(floorU-radius);
      vMin.push(floorV-radius);
      uMax.push(Math.max(floorU+radius,labelU));
      vMax.push(Math.max(floorV+radius,labelV));
    }
    const left = Math.min(...uMin)-area.padding;
    const right = Math.max(...uMax)+area.padding;
    const top = Math.min(...vMin)-area.padding;
    const bottom = Math.max(...vMax)+area.padding;
    u = (left+right)/2;
    v = (top+bottom)/2;
    width = right-left;
    depth = bottom-top;
  }
  const halfU = width/2;
  const halfV = depth/2;
  const footprint = roundedTile({
    centerU:u,centerV:v,halfU,halfV,radius:13,topZ:0,depth:0,
  });
  const [x,y] = projectIso(u,v);
  const [labelX,labelY] = projectIso(u,v+halfV);
  const [,drop] = projectIso(halfU,halfV);
  const [spread] = projectIso(halfU,-halfV);
  const labelWidth = Math.max(48,Array.from(area.title).length*7.6+18);
  // Include the label and its rotation when fitting and exporting.
  const labelSpan = labelWidth/2;
  const bounds = {
    left:Math.min(x-spread,labelX-labelSpan-10),
    right:Math.max(x+spread,labelX+labelSpan+10),
    top:y-drop, bottom:Math.max(y+drop,labelY+labelSpan*.42+17),
  };
  return { x,y,width,depth,path:footprint.top,labelX,labelY:labelY+1,labelWidth,bounds };
}

export function areaMarkup(area,geometry,step,active,{ editor,selection }) {
  const { path,labelX,labelY,labelWidth } = geometry;
  const tone = colors[area.color] ?? colors[AREA_DEFAULTS.color];
  const hidden = step>active;
  const selected = editor && selection?.type==='area' && selection.id===area.id;
  return `<g class="diagram-area${hidden ? ' scene-hidden' : ''}${selected ? ' is-selected' : ''}" data-reveal-step="${step}"
    ${hidden ? 'aria-hidden="true"' : ''}${editor ? ` data-area="${esc(area.id)}" role="button" tabindex="${hidden ? -1 : 0}" aria-label="${esc(area.title)} area"` : ''}>
    <path class="area-boundary" d="${path}" fill="${tone.left}" fill-opacity=".19" stroke="${tone.ink}"
      stroke-opacity=".63" stroke-width="1.55" stroke-dasharray="6 5" vector-effect="non-scaling-stroke" pointer-events="none"/>
    ${editor ? `<path class="area-hit" d="${path}" fill="none" stroke="transparent" stroke-width="16" vector-effect="non-scaling-stroke"/>` : ''}
    <g transform="translate(${labelX} ${labelY}) rotate(24.2277)"${editor ? ' data-canvas-field="title"' : ''}>
      <rect x="${-labelWidth/2}" y="-10" width="${labelWidth}" height="20" rx="5" fill="#fcf9ff" stroke="${tone.ink}" stroke-opacity=".28"/>
      <text y="4" text-anchor="middle" fill="${tone.ink}" font-size="12.5" font-weight="700">${esc(area.title)}</text>
    </g></g>`;
}
