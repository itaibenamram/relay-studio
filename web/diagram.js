import { projectIso, roundedTile } from './geometry.js';

import { colors, components, flowColors, icons, esc } from './catalog.js';
import { W, H, MIN_SCALE, MAX_SCALE, sceneContents, sceneTiming } from './project.js';
import { areaGeometry, areaMarkup } from './areas.js';

function glow(cx, cy, rx, ry) {
  return `<ellipse cx="${cx+3}" cy="${cy}" rx="${rx}" ry="${ry}" fill="#312638" opacity=".18" filter="url(#shadow)"/>
    <ellipse cx="${cx}" cy="${cy-2}" rx="${rx*.79}" ry="${ry*.66}" fill="#312638" opacity=".11"/>`;
}

function tint(hex, mix, ratio) {
  const channels = [1,3,5].map(i => Math.round(
    parseInt(hex.slice(i,i+2),16) * (1-ratio) + parseInt(mix.slice(i,i+2),16) * ratio
  ));
  return 'rgb(' + channels.join(' ') + ')';
}

function surfaceDefs(color, prefix) {
  const c = colors[color];
  const surfaces = [
    ['top',tint(c.top,'#ffffff',.65),c.top,'100%','100%'],
    ['left',tint(c.left,'#ffffff',.42),c.left,'20%','100%'],
    ['right',c.right,tint(c.right,'#3f2b56',.22),'100%','100%'],
    ['wall',tint(c.left,'#ffffff',.34),tint(c.right,'#4d3c63',.13),'100%','48%'],
    ['cylinder',tint(c.left,'#ffffff',.40),c.right,'100%','0%'],
  ];
  return surfaces.map(([face,start,end,x,y]) => `<linearGradient id="${prefix}-${color}-${face}" x1="0%" y1="0%" x2="${x}" y2="${y}">
    <stop stop-color="${start}"/><stop offset="1" stop-color="${end}"/></linearGradient>`).join('');
}

function glyph(name, x, y, size, color, extra = '') {
  return '<g transform="translate(' + x + ' ' + y + ') ' + extra + ' scale(' + (size / 24) +
    ')" fill="none" stroke="' + color + '" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">' + icons[name] + '</g>';
}

function plate(geometry, top, wall, stroke = 1.8, outline = '#474052') {
  return `<path d="${geometry.outline}" fill="${wall}" stroke="none"/>
    <path d="${geometry.top}" fill="${top}" stroke="none"/>
    <path d="${geometry.frontRim}" fill="none" stroke="#786f87" stroke-opacity=".35" stroke-width="1"/>
    <path d="${geometry.frontRim}" transform="translate(0 -1)" fill="none" stroke="#fff" stroke-opacity=".82" stroke-width="1"/>
    <path d="${geometry.outline}" fill="none" stroke="${outline}" stroke-width="${stroke}"/>`;
}

function block(c, depth = 42) {
  const geometry = roundedTile({halfU:42,halfV:42,radius:11,topZ:15,depth});
  return plate(geometry,c.top,c.wall);
}

function computer(c) {
  const platform = block(c,16);
  const deck = roundedTile({halfU:24,halfV:32,radius:4,topZ:19,depth:4,centerU:4});
  const screenOrigin = projectIso(-24,30,64);
  const screenPlane = `matrix(.9 -.405 .0818 1.0368 ${screenOrigin.join(' ')})`;
  const deckOrigin = projectIso(-20,32,19);
  const deckPlane = `matrix(.9 -.405 .9 .405 ${deckOrigin.join(' ')})`;
  const keyboard = Array.from({length:4},(_,row) =>
    Array.from({length:10},(_,col) =>
      `<rect x="${7.5+col*4.96}" y="${7.5+row*4.15}" width="3.95" height="2.95" rx=".66"/>`
    ).join('')
  ).join('');
  return platform + `
    <g stroke-linejoin="round">
      <g transform="${screenPlane}">
        <rect x="-3.3" y="-1.2" width="62" height="44" rx="3.1" fill="#5a5362" stroke="#332e3a" stroke-width="1.8"/>
        <rect width="62" height="44" rx="3.1" fill="#3d3744" stroke="#332e3a" stroke-width="1.7"/>
        <path d="M2.4 38V4.5q0-2 2-2H57" stroke="#8c8392" stroke-width=".8" fill="none"/>
        <rect x="4" y="4.5" width="54" height="34" rx="1.5" fill="#fbf9fd" stroke="none"/>
        <path d="M5 10h52V7q0-1-1-1H6q-1 0-1 1Z" fill="#ebe7f0" stroke="none"/>
        <g stroke="none">
          <circle cx="7.7" cy="8" r=".85" fill="#db8a9b"/><circle cx="10.5" cy="8" r=".85" fill="#e6b575"/>
          <circle cx="13.3" cy="8" r=".85" fill="#83b2a7"/>
          <rect x="7" y="12.5" width="48" height="12" rx="1" fill="${c.left}"/>
          <rect x="7" y="28.2" width="28" height="1.9" rx=".95" fill="#bcb3c9"/>
          <rect x="7" y="32.6" width="37" height="1.9" rx=".95" fill="#d1cada"/>
        </g>
        <path d="M27 41h8" stroke="#797080" stroke-width=".8"/>
      </g>
      ${plate(deck,'#f3eff5','#b6aabd',1.65,'#39333e')}
      <g transform="${deckPlane}">
        <rect x="5.7" y="5.6" width="53" height="20" rx="2.3" fill="#ded7e4" stroke="#c5baca" stroke-width=".63"/>
        <g fill="#fcfafc" stroke="#bcb1c5" stroke-width=".35">${keyboard}</g>
        <rect x="22.5" y="29" width="21" height="11" rx="1.95" fill="#efe9f0" stroke="#bcb0c2" stroke-width=".75"/>
      </g>
    </g>`;
}

function database(c) {
  return '<path d="M-48-45v66c0 13 21.5 23.5 48 23.5S48 34 48 21v-66" fill="' + c.cylinder + '"/>' +
    '<path d="M32-25v55q9-5 13-11v-54Z" fill="#554265" opacity=".1" stroke="none"/>' +
    '<path d="M-48-11C-48 2-26 12 0 12S48 2 48-11M-48 12c0 13 22 23 48 23s48-10 48-23" stroke="' + c.ink + '" stroke-opacity=".5" fill="none"/>' +
    '<ellipse cy="-45" rx="48" ry="23" fill="' + c.top + '"/><path d="M-40-41Q0-15 40-41" stroke="#fff" opacity=".7" fill="none"/>' +
    '<path d="M-34-22v42M-29-20v44" stroke="#fff" opacity=".27" fill="none"/>' +
    '<circle cx="28" cy="1" r="2" fill="#f8fffa" stroke="none"/><circle cx="28" cy="25" r="2" fill="#f8fffa" stroke="none"/>';
}

function queue(c) {
  const items = [-16,0,16].map(offset=>{
    const parcel = roundedTile({
      centerU:offset-3,centerV:-offset-3,halfU:7.7,halfV:7.7,radius:1.65,topZ:32,depth:17,
    });
    return plate(parcel,c.top,c.wall,1.15,c.ink);
  }).join('');
  return block(c,17) + items;
}

function worker(c) {
  const housing = roundedTile({
    halfU:17,halfV:17,radius:3.2,topZ:47,depth:32,centerU:-2,centerV:-2,
  });
  return block(c,31) + plate(housing,c.top,c.wall,1.45,c.ink) +
    glyph('worker',5,-37,22,c.ink,'skewY(-24)');
}

function users(c) {
  const people = [[-30,-22],[1,-36],[31,-23],[-12,-7],[18,3]];
  return block(c, 13) + people.map(([x,y], i) => '<g transform="translate(' + x + ' ' + y + ')"><rect x="-7" y="-16" width="14" height="23" rx="5" fill="' + (i % 2 ? c.top : c.left) + '"/><circle cy="-21" r="6.4" fill="' + c.top + '"/></g>').join('');
}

function note(c) {
  return block(c, 11) + '<path d="M-43-16v-43Q-43-63-39-63H39Q43-63 43-59v43Q43-12 39-12H-39Q-43-12-43-16Z" fill="' + c.top + '"/><path d="M-30-50h60m-60 10h45m-45 10h52" stroke="' + c.ink + '" opacity=".55" fill="none"/>';
}

function server(c) {
  return block(c, 35) + '<path d="m-30-11 28 13v12l-28-13Zm0 19 28 13v12l-28-13Z" fill="' + c.top + '"/>' +
    '<path d="m-25-2 3 1m4 2 11 5m-18 11 3 1m4 2 11 5" fill="none"/>' +
    '<path d="m14 12 37-17m-37 26 37-17m-37 26 37-17" stroke="' + c.ink + '" opacity=".55" fill="none"/>' +
    glyph('server', -13, -34, 26, c.ink, 'matrix(1 .43 -1 .43 12 -5)');
}

function agent(c) {
  const body = roundedTile({halfU:22,halfV:19,radius:7,topZ:41,depth:26,centerU:-4,centerV:-4});
  const panel = roundedTile({halfU:14,halfV:12,radius:4,topZ:46,depth:5,centerU:-4,centerV:-4});
  return block(c,16) + plate(body,c.top,c.wall,1.55,c.ink) + plate(panel,c.ink,c.right,1.25,c.ink) + `
    <path d="M0-56v7m-7 0h14m-11 0v4m8-4v4" fill="none" stroke="#f8edff" stroke-width="1.5"/>
    <ellipse cy="-53" rx="4" ry="2.5" fill="#fff" stroke="#f8edff" stroke-width="1"/>
    <g transform="matrix(.9 -.405 0 1 3 -22)" fill="#faf3ff" stroke="${c.ink}" stroke-width=".8">
      <rect width="6" height="5" rx="1"/><rect x="8" width="6" height="5" rx="1"/><rect x="16" width="6" height="5" rx="1"/>
    </g>`;
}

function cache(c) {
  const boards = [22,30,38].map(topZ=>{
    const board = roundedTile({halfU:29,halfV:16,radius:3.5,topZ,depth:topZ===22 ? 7 : 8,centerU:-5,centerV:-5});
    return plate(board,c.top,c.wall,1.35,c.ink);
  }).join('');
  const origin = projectIso(-25,-17,38);
  return block(c,14) + boards + `
    <g transform="matrix(.9 .405 -.9 .405 ${origin.join(' ')})" stroke="${c.ink}" stroke-width=".85">
      <rect x="9" y="4" width="10" height="10" rx="1.5" fill="${c.right}"/>
      <rect x="22" y="4" width="10" height="10" rx="1.5" fill="${c.right}"/>
      <rect x="35" y="4" width="10" height="10" rx="1.5" fill="${c.right}"/>
      <path d="M12 19v5m6-5v5m6-5v5m6-5v5m6-5v5m6-5v5" stroke="#a66b39" stroke-width="1.7"/>
    </g>`;
}

function loadBalancer(c) {
  const appliance = roundedTile({halfU:28,halfV:22,radius:5,topZ:31,depth:16,centerU:-3,centerV:-3});
  const origin = projectIso(-3,-3,31);
  return block(c,17) + plate(appliance,c.top,c.wall,1.6,c.ink) + `
    <g transform="matrix(.9 .405 -.9 .405 ${origin.join(' ')})" fill="#fbfdff" stroke="${c.ink}" stroke-width="2.6">
      <path d="M-18 0H0M0-13v26m0-26h16M0 0h16M0 13h16" fill="none"/>
      <circle cx="-18" r="3.1" fill="${c.right}"/>
      <circle cx="16" cy="-13" r="3.1"/><circle cx="16" r="3.1"/><circle cx="16" cy="13" r="3.1"/>
    </g>
    <circle cx="8" cy="-6.7" r="1.7" fill="#f3f9ff" stroke="none"/>`;
}

function objectStorage(c) {
  const bin = roundedTile({halfU:23,halfV:19,radius:4,topZ:53,depth:38,centerU:-3,centerV:-3});
  const lid = roundedTile({halfU:24.3,halfV:20.3,radius:4,topZ:58,depth:5,centerU:-3,centerV:-3});
  const face = projectIso(-18,16,43);
  const cap = projectIso(-3,-3,58);
  return block(c,13) + plate(bin,c.top,c.wall,1.5,c.ink) + plate(lid,c.top,c.wall,1.4,c.ink) + `
    <g transform="matrix(.9 .405 0 1 ${face.join(' ')})">
      <rect width="26" height="14" rx="2" fill="#f7fffc" stroke="${c.ink}" stroke-width="1"/>
      <path d="M6 5h14M6 9h10" stroke="${c.ink}" stroke-width=".95"/>
    </g>
    <g transform="matrix(.9 .405 -.9 .405 ${cap.join(' ')})" fill="none" stroke="${c.ink}" stroke-width="1.35">
      <rect x="-9" y="-9" width="18" height="18" rx="2.6"/><path d="M-9-3H9M3-3v-6"/>
    </g>`;
}

function apiGateway(c) {
  const pillars = [-20,20].map(offset=>roundedTile({
    centerU:offset-4,centerV:-offset-4,halfU:7,halfV:7,radius:2.5,topZ:61,depth:46,
  }));
  const rail = 'M-43-67h79q4 0 6 3l3 4v7q0 5-5 5h-82q-4 0-4-4v-11q0-4 3-4Z';
  return block(c,16) + pillars.map(pillar=>plate(pillar,c.top,c.wall,1.5,c.ink)).join('') + `
    <path d="${rail}" fill="${c.wall}" stroke="none"/>
    <path d="M-43-67h79q4 0 5 4v6q0 4-4 4h-79q-4 0-4-4v-6q0-4 3-4Z" fill="${c.top}" stroke="none"/>
    <path d="M-43-54h80q3 0 4-3" stroke="#fff" stroke-width="1" fill="none"/>
    <path d="${rail}" fill="none" stroke="${c.ink}" stroke-width="1.45"/>
    <path d="M-20-60h40m-2-2 2 2-2 2" stroke="${c.ink}" stroke-width="1.15" fill="none"/>
    <path d="M-23-9h44m-6-5 6 5-6 5" fill="none" stroke="${c.ink}" stroke-width="1.8"/>`;
}

function externalService(c) {
  const stand = roundedTile({halfU:14,halfV:10,radius:4,topZ:29,depth:14,centerU:0,centerV:0});
  const cloud = 'M-30-19C-39-19-45-25-45-33c0-7 5-13 12-15 1-11 11-19 22-19 10 0 18 5 22 13 3-2 7-3 11-2 7 1 12 7 13 14 6 1 10 6 10 12 0 6-5 11-11 11Z';
  return block(c,13) + plate(stand,c.top,c.wall,1.4,c.ink) + `
    <path d="${cloud}" transform="translate(3.4 3.1)" fill="${c.wall}" stroke="${c.ink}" stroke-width="1.55"/>
    <path d="${cloud}" fill="${c.top}" stroke="${c.ink}" stroke-width="1.55"/>
    <path d="M-31-45c2-9 10-15 20-15" fill="none" stroke="#fff" stroke-width="1.8"/>
    <rect x="-11" y="-50" width="23" height="20" rx="3.5" fill="#fdfbff" stroke="${c.ink}" stroke-width="1.2"/>
    <path d="M-5-36 6-45m-6 0h6v5" fill="none" stroke="${c.ink}" stroke-width="1.65"/>`;
}

const drawings = {
  computer, server, database, queue, worker, users, note, agent, cache,
  'load-balancer': loadBalancer, 'object-storage': objectStorage,
  'api-gateway': apiGateway, 'external-service': externalService,
};
const bounds = {
  computer: [-76,-90,76,35], server: [-74,-53,74,52], database: [-50,-70,50,47],
  queue: [-74,-45,74,37], worker: [-74,-72,74,45], users: [-74,-67,74,31], note: [-74,-65,74,27],
  agent: [-72,-63,72,35], cache: [-72,-60,72,34], 'load-balancer': [-72,-57,72,36],
  'object-storage': [-72,-75,72,33], 'api-gateway': [-72,-76,72,35], 'external-service': [-72,-68,72,33],
};

function drawing(type, color, prefix = 'relay') {
  const tones = { ink: colors[color].ink };
  for (const face of ['top','left','right','wall','cylinder']) tones[face] = `url(#${prefix}-${color}-${face})`;
  return '<g stroke="#4b4158" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">' +
    drawings[type](tones) + '</g>';
}

export function paletteArt(type) {
  const [x1,y1,x2,y2] = bounds[type];
  const { color } = components[type];
  const prefix = 'palette-' + type;
  return '<svg aria-hidden="true" viewBox="' + (x1-5) + ' ' + (y1-8) + ' ' + (x2-x1+10) + ' ' + (y2-y1+16) + '">' +
    '<defs>' + surfaceDefs(color,prefix) + '</defs>' + drawing(type,color,prefix) + '</svg>';
}

function labelWidth(node) {
  return Math.max(49, Array.from(node.title).length * 8.4 + 20);
}

export function nodeBox(node, withLabel = false) {
  const [x1,y1,x2,y2] = bounds[node.type];
  const size = node.size / 100;
  const wide = withLabel ? Math.max(labelWidth(node), Array.from(node.detail || '').length * 7.25) / 2 : 0;
  return {
    left: node.x + Math.min(x1,-wide) * size, top: node.y + y1 * size,
    right: node.x + Math.max(x2,wide) * size, bottom: node.y + (y2 + (withLabel ? (node.detail ? 55 : 34) : 0)) * size,
  };
}

export function resizeComponent(node,corner,dx,dy) {
  const box = nodeBox(node);
  const east = corner.endsWith('e');
  const south = corner.startsWith('s');
  const anchorX = east ? box.left : box.right;
  const anchorY = south ? box.top : box.bottom;
  const diagonalX = (east ? box.right : box.left)-anchorX;
  const diagonalY = (south ? box.bottom : box.top)-anchorY;
  const delta = (dx*diagonalX+dy*diagonalY)/(diagonalX*diagonalX+diagonalY*diagonalY);
  const size = Math.max(MIN_SCALE,Math.min(MAX_SCALE,Math.round(node.size*(1+delta))));
  const ratio = size/node.size;
  return {
    size,
    x:Math.round(anchorX+(node.x-anchorX)*ratio),
    y:Math.round(anchorY+(node.y-anchorY)*ratio),
  };
}

export function selectionFrame(node,unitsPerPixel) {
  const {left,top,right,bottom} = nodeBox(node);
  const px = unitsPerPixel;
  const margin = 7*px;
  const x = left-margin;
  const y = top-margin;
  const width = right-left+2*margin;
  const height = bottom-top+2*margin;
  const corners = [['nw',x,y],['ne',x+width,y],['sw',x,y+height],['se',x+width,y+height]];
  return `<g data-resize-node="${esc(node.id)}" aria-hidden="true">
    <rect x="${x}" y="${y}" width="${width}" height="${height}" rx="${7*px}" fill="none" stroke="#a183e9"
      stroke-width="${px}" stroke-dasharray="${4*px} ${4*px}" pointer-events="none"/>
    ${corners.map(([corner,cx,cy])=>`<g data-resize-corner="${corner}" class="resize-handle resize-${corner}">
      <circle cx="${cx}" cy="${cy}" r="${13*px}" fill="transparent"/>
      <rect x="${cx-4*px}" y="${cy-4*px}" width="${8*px}" height="${8*px}" rx="${1.8*px}"
        fill="#fff" stroke="#8660dc" stroke-width="${1.4*px}" pointer-events="none"/>
    </g>`).join('')}
  </g>`;
}

function nodeMarkup(node, editor, revealStep, activeStep) {
  const [x1,y1,x2,y2] = bounds[node.type];
  const labelY = y2 + 22;
  const width = labelWidth(node);
  const hidden = revealStep > activeStep;
  const attrs = editor ? ' data-node="' + esc(node.id) + '" tabindex="' + (hidden ? -1 : 0) + '" role="button" aria-label="' + esc(node.title) + '"' : '';
  return '<g class="node' + (hidden ? ' scene-hidden' : '') + '" transform="translate(' +
    node.x + ' ' + node.y + ') scale(' + node.size / 100 + ')"' + attrs + revealAttrs(revealStep,hidden) + '>' +
    '<g class="node-visual">' + glow(4,y2-12,(x2-x1)*.45,10) +
    '<rect class="node-hit" x="' + (x1-5) + '" y="' + (y1-5) + '" width="' + (x2-x1+10) + '" height="' +
    (labelY-y1+(node.detail ? 33 : 17)) + '" rx="8" fill="transparent"/>' + drawing(node.type,node.color) +
    (editor ? '<g data-canvas-field="title">' : '<g>') +
    '<rect x="' + (-width/2) + '" y="' + (labelY-13) + '" width="' + width + '" height="25" rx="7" fill="#fffcff" stroke="#d7cce5" stroke-width="1.1"/>' +
    '<text y="' + (labelY+4.5) + '" text-anchor="middle" fill="#30263e" font-size="14" font-weight="700">' + esc(node.title) + '</text></g>' +
    (node.detail ? '<text' + (editor ? ' data-canvas-field="detail"' : '') + ' y="' + (labelY+27) +
      '" text-anchor="middle" fill="#675874" font-size="12">' + esc(node.detail) + '</text>' : '') +
    '</g></g>';
}

function pointOnNode(node, other, gap = 0) {
  const [x1,y1,x2,y2] = bounds[node.type];
  const scale = node.size / 100;
  const center = { x: node.x, y: node.y + (y1+y2)*scale*.24 };
  const dx = other.x - node.x;
  const dy = other.y - node.y;
  const angle = Math.atan2(dy, dx || .01);
  return [
    center.x + Math.cos(angle) * ((x2-x1)*scale*.48 + gap),
    center.y + Math.sin(angle) * ((y2-y1)*scale*.45 + gap),
  ];
}

function revealAttrs(step,hidden) {
  return ' data-reveal-step="' + step + '"' + (hidden ? ' aria-hidden="true"' : '');
}

function edgeMarkup(edge, from, to, selected, editor, phase, revealStep, activeStep) {
  const a = pointOnNode(from,to,3);
  const b = pointOnNode(to,from,8);
  const dx = b[0]-a[0], dy = b[1]-a[1];
  const mid = [(a[0]+b[0])/2,(a[1]+b[1])/2];
  let track = 'M' + a.join(' ') + 'L' + b.join(' ');
  let label = [mid[0],mid[1]-13];
  let last = a;
  if (edge.route === 'angled' && Math.abs(dx) > Math.abs(dy)*1.55 && Math.abs(dx)>46) {
    const sign = Math.sign(dx);
    const elbow = [mid[0] + dy * sign * .80, a[1] + Math.abs(dx)*.21 + dy/2];
    const bendLeft = [elbow[0]-sign*10, elbow[1]-5];
    const bendRight = [elbow[0]+sign*10, elbow[1]-5];
    track = 'M' + a.join(' ') + 'L' + bendLeft.join(' ') + 'Q' + elbow.join(' ') + ' ' + bendRight.join(' ') + 'L' + b.join(' ');
    label = [elbow[0],elbow[1]+18];
    last = bendRight;
  }
  const theta = Math.atan2(b[1]-last[1], b[0]-last[0])*180/Math.PI;
  const line = '#7d6b90';
  const color = flowColors[edge.kind];
  const hidden = revealStep > activeStep;
  const attrs = editor ? ' data-edge="' + esc(edge.id) + '" tabindex="' + (hidden ? -1 : 0) + '" role="button" aria-label="' +
    esc(edge.title || from.title + ' to ' + to.title) + '"' : '';
  const distance = Math.hypot(last[0]-a[0],last[1]-a[1]) + Math.hypot(b[0]-last[0],b[1]-last[1]);
  const duration = Math.max(1.65,Math.min(7,distance/65)).toFixed(2);
  const count = distance>180 ? 3 : 2;
  const packets = edge.motion === 'flow' ? Array.from({ length:count },(_,index) => {
    const begin = ((index/count + phase/4 - 1) * duration).toFixed(2);
    return `<circle r="${index===0 ? 5.8 : 4.65}" fill="${color}" stroke="#fff" stroke-width="1.25" opacity="0" pointer-events="none">
      <animateMotion dur="${duration}s" begin="${begin}s" repeatCount="indefinite" path="${track}"/>
      <animate attributeName="opacity" values="0;1;1;0" keyTimes="0;.11;.84;1" dur="${duration}s" begin="${begin}s" repeatCount="indefinite"/>
    </circle>`;
  }).join('') : '';
  return '<g class="edge' + (hidden ? ' scene-hidden' : '') + (selected ? ' is-selected' : '') + '"' +
    attrs + revealAttrs(revealStep,hidden) + '>' +
    '<path d="' + track + '" fill="none" stroke="transparent" stroke-width="17"/>' +
    '<path class="edge-line" d="' + track + '" fill="none" stroke="' + line +
    '" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"' +
    (edge.kind === 'event' ? ' stroke-dasharray="6 5"' : '') + '/>' +
    '<path class="edge-arrow" d="M-8-4 1 0-8 4Z" transform="translate(' + b.join(' ') + ') rotate(' + theta + ')" fill="' + line + '"/>' +
    packets +
    (edge.title ? '<g' + (editor ? ' data-canvas-field="title"' : '') + ' transform="translate(' + label.join(' ') + ')"><rect x="' + (-(Array.from(edge.title).length*7.25+16)/2) +
      '" y="-10" width="' + (Array.from(edge.title).length*7.25+16) + '" height="20" rx="6" fill="#fdfaff" stroke="#e4d8ef"/>' +
      '<text text-anchor="middle" y="4" fill="#5a4b6b" font-size="11.5" font-weight="600">' + esc(edge.title) + '</text></g>' : '') +
    '</g>';
}

export function applyScene(svg,step,animate = true) {
  svg.classList.toggle('instant-scene',!animate);
  for (const item of svg.querySelectorAll('[data-reveal-step]')) {
    const hidden = Number(item.dataset.revealStep) > step;
    item.classList.toggle('scene-hidden',hidden);
    if (hidden) item.setAttribute('aria-hidden','true');
    else item.removeAttribute('aria-hidden');
    if (item.hasAttribute('tabindex')) item.setAttribute('tabindex',hidden ? '-1' : '0');
  }
}

export function drawDiagram(project, sceneId, options = {}) {
  const { active,reveal } = sceneTiming(project,sceneId);
  const allNodes = new Map(project.nodes.map(node=>[node.id,node]));
  const { nodes, edges, areas, byId } = options.allStages ?
    { nodes:project.nodes, edges:project.edges, areas:project.areas ?? [], byId:allNodes } :
    sceneContents(project,sceneId);
  const areaShapes = areas.map(area=>({area, geometry:areaGeometry(area,allNodes,nodeBox)}));
  areaShapes.sort((a,b)=>b.geometry.width*b.geometry.depth-a.geometry.width*a.geometry.depth);
  const { x,y,width,height } = options.box ?? { x:0,y:0,width:W,height:H };
  return '<style>' +
    '.diagram-area,.edge,.node{opacity:1;transition:opacity 420ms ease}.node .node-visual{transition:transform 480ms cubic-bezier(.18,.75,.28,1)}' +
    '.scene-hidden{opacity:0;pointer-events:none}.node.scene-hidden .node-visual{transform:translateY(13px)}' +
    '.instant-scene .diagram-area,.instant-scene .node,.instant-scene .edge,.instant-scene .node-visual{transition:none}' +
    '@media(prefers-reduced-motion:reduce){.diagram-area,.node,.edge,.node .node-visual{transition:none}}' +
    '.diagram-area.is-selected .area-boundary{stroke-width:2.5;stroke-opacity:1}' +
    '.scene-hidden .area-hit,.scene-hidden [data-canvas-field]{pointer-events:none}' +
    '.is-selected .edge-line{stroke:#8055e1;stroke-width:3}.is-selected .edge-arrow{fill:#8055e1}' +
    '</style><defs>' + Object.keys(colors).map(color=>surfaceDefs(color,'relay')).join('') +
    '<filter id="shadow" x="-30%" y="-90%" width="160%" height="300%"><feGaussianBlur stdDeviation="5"/></filter>' +
    '<pattern id="floor" x="0" y="0" width="47" height="24" patternUnits="userSpaceOnUse">' +
    '<path d="M-47-24 94 48M-47 48 94-24" stroke="#e0d4ec" stroke-width="1" fill="none"/></pattern>' +
    '<radialGradient id="wash"><stop offset="0" stop-color="#f8f3ff" stop-opacity=".02"/><stop offset="1" stop-color="#f9f6fb" stop-opacity=".83"/></radialGradient></defs>' +
    '<rect x="' + x + '" y="' + y + '" width="' + width + '" height="' + height + '" fill="#f8f4fb"/>' +
    (options.grid !== false ? '<rect x="' + x + '" y="' + y + '" width="' + width + '" height="' + height + '" fill="url(#floor)"/>' : '') +
    '<rect x="' + x + '" y="' + y + '" width="' + width + '" height="' + height + '" fill="url(#wash)" pointer-events="none"/>' +
    '<g font-family="ui-monospace, SFMono-Regular, Consolas, monospace">' +
    areaShapes.map(({area,geometry})=>areaMarkup(area,geometry,reveal(area),active,options)).join('') +
    edges.map((edge,i) => {
      const from = byId.get(edge.from);
      const to = byId.get(edge.to);
      return edgeMarkup(edge,from,to,options.selection?.id===edge.id,options.editor,
        (i*.41)%1,Math.max(reveal(edge),reveal(from),reveal(to)),active);
    }).join('') +
    nodes.slice().sort((a,b) => a.y-b.y).map(node=>nodeMarkup(node,options.editor,reveal(node),active)).join('') +
    '</g>' + (options.editor ? '<g id="selection-overlay"></g>' : '');
}

export function diagramBox(project,sceneId,padding = 45) {
  const allNodes = new Map(project.nodes.map(node=>[node.id,node]));
  const { nodes,areas } = sceneId===undefined ? project : sceneContents(project,sceneId);
  const sizes = [
    ...nodes.map(node=>nodeBox(node,true)),
    ...(areas ?? []).map(area=>areaGeometry(area,allNodes,nodeBox).bounds),
  ];
  if (!sizes.length) return { x:0,y:0,width:W,height:H };
  const left = Math.min(...sizes.map(box=>box.left))-padding;
  const top = Math.min(...sizes.map(box=>box.top))-padding;
  const right = Math.max(...sizes.map(box=>box.right))+padding;
  const bottom = Math.max(...sizes.map(box=>box.bottom))+padding;
  return { x:left,y:top,width:right-left,height:bottom-top };
}
