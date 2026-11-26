import { projectIso, roundedTile, tilePerimeter } from './geometry.js';

import { colors, components, flowColors, icons, esc } from './catalog.js';
import { W, H, MIN_SCALE, MAX_SCALE, sceneContents, sceneTiming } from './project.js';
import { areaGeometry, areaMarkup } from './areas.js';
import { routeConnections } from './connections.js';
import { longestText,scenePresentation,exchangeCue,packetTravel } from './storyboard.js';

export { applyScene } from './storyboard.js';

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

const tileBase = {halfU:42,halfV:42,radius:11,topZ:15};
const tileDepth = {
  computer:16,server:35,queue:17,worker:31,users:13,note:11,agent:16,cache:14,
  'load-balancer':17,'object-storage':13,'api-gateway':16,'external-service':13,
};

const tileOptions = type => ({...tileBase,depth:tileDepth[type]});

function block(c,type) {
  return plate(roundedTile(tileOptions(type)),c.top,c.wall);
}

const cylinderPerimeter = [0,1].flatMap(half=>Array.from({length:17},(_,index)=>{
  const angle = (half+index/16)*Math.PI;
  return [48*Math.cos(angle),(half ? -45 : 21)+(half ? 23 : 23.5)*Math.sin(angle)];
}));
const componentPerimeters = new Map(Object.keys(tileDepth).map(type=>[type,tilePerimeter(tileOptions(type))]));
componentPerimeters.set('database',cylinderPerimeter);

export function componentAttachment(node) {
  const scale = node.size/100;
  const centerY = node.type==='database' ? -12 : tileDepth[node.type]/2-tileBase.topZ;
  return {
    center:[node.x,node.y+centerY*scale],
    perimeter:componentPerimeters.get(node.type).map(([x,y])=>[node.x+x*scale,node.y+y*scale]),
  };
}

function computer(c) {
  const platform = block(c,'computer');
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
  return block(c,'queue') + items;
}

function worker(c) {
  const housing = roundedTile({
    halfU:17,halfV:17,radius:3.2,topZ:47,depth:32,centerU:-2,centerV:-2,
  });
  return block(c,'worker') + plate(housing,c.top,c.wall,1.45,c.ink) +
    glyph('worker',5,-37,22,c.ink,'skewY(-24)');
}

function users(c) {
  const people = [[-30,-22],[1,-36],[31,-23],[-12,-7],[18,3]];
  return block(c,'users') + people.map(([x,y], i) => '<g transform="translate(' + x + ' ' + y + ')"><rect x="-7" y="-16" width="14" height="23" rx="5" fill="' + (i % 2 ? c.top : c.left) + '"/><circle cy="-21" r="6.4" fill="' + c.top + '"/></g>').join('');
}

function note(c) {
  return block(c,'note') + '<path d="M-43-16v-43Q-43-63-39-63H39Q43-63 43-59v43Q43-12 39-12H-39Q-43-12-43-16Z" fill="' + c.top + '"/><path d="M-30-50h60m-60 10h45m-45 10h52" stroke="' + c.ink + '" opacity=".55" fill="none"/>';
}

function server(c) {
  return block(c,'server') + '<path d="m-30-11 28 13v12l-28-13Zm0 19 28 13v12l-28-13Z" fill="' + c.top + '"/>' +
    '<path d="m-25-2 3 1m4 2 11 5m-18 11 3 1m4 2 11 5" fill="none"/>' +
    '<path d="m14 12 37-17m-37 26 37-17m-37 26 37-17" stroke="' + c.ink + '" opacity=".55" fill="none"/>' +
    glyph('server', -13, -34, 26, c.ink, 'matrix(1 .43 -1 .43 12 -5)');
}

function agent(c) {
  const body = roundedTile({halfU:22,halfV:19,radius:7,topZ:41,depth:26,centerU:-4,centerV:-4});
  const panel = roundedTile({halfU:14,halfV:12,radius:4,topZ:46,depth:5,centerU:-4,centerV:-4});
  return block(c,'agent') + plate(body,c.top,c.wall,1.55,c.ink) + plate(panel,c.ink,c.right,1.25,c.ink) + `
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
  return block(c,'cache') + boards + `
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
  return block(c,'load-balancer') + plate(appliance,c.top,c.wall,1.6,c.ink) + `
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
  return block(c,'object-storage') + plate(bin,c.top,c.wall,1.5,c.ink) + plate(lid,c.top,c.wall,1.4,c.ink) + `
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
  return block(c,'api-gateway') + pillars.map(pillar=>plate(pillar,c.top,c.wall,1.5,c.ink)).join('') + `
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
  return block(c,'external-service') + plate(stand,c.top,c.wall,1.4,c.ink) + `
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
  const title = withLabel ? longestText(node,'title') : node.title;
  const detail = withLabel ? longestText(node,'detail') : '';
  const wide = withLabel ? Math.max(labelWidth({title}),Array.from(detail).length*7.25)/2 : 0;
  return {
    left: node.x + Math.min(x1,-wide) * size, top: node.y + y1 * size,
    right: node.x + Math.max(x2,wide) * size, bottom: node.y + (y2 + (withLabel ? (detail ? 55 : 34) : 0)) * size,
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

function emphasisClass(value,hidden) {
  if (hidden) return '';
  return value===2 ? ' scene-focused' : value===1 ? ' scene-muted' : '';
}

function textVariants(item,frames,step,allStages,markup,fallback = '') {
  if (!allStages) return markup(frames[step].title ?? item.title,frames[step].detail ?? item.detail);
  const variants = new Map();
  frames.forEach((frame,index)=>{
    const title = frame.title ?? item.title;
    const detail = frame.detail ?? item.detail;
    const key = JSON.stringify([title,detail]);
    if (!variants.has(key)) variants.set(key,{title,detail,steps:[]});
    variants.get(key).steps.push(index);
  });
  return Array.from(variants.values(),({title,detail,steps})=>{
    const hidden = !steps.includes(step);
    return `<g class="scene-text-variant${hidden ? ' scene-text-hidden' : ''}" aria-hidden="${hidden}"
      data-text-steps="${steps.join(' ')}" data-text-name="${esc(title || fallback)}">${markup(title,detail)}</g>`;
  }).join('');
}

function itemAttrs(item,frames,revealStep,activeStep,options,context,type,ariaName,extraClass = '') {
  const hidden = revealStep>activeStep;
  const editor = options.editor ?
    ' data-'+type+'="'+esc(item.id)+'" tabindex="'+(hidden ? -1 : 0)+'" role="button" aria-label="'+esc(ariaName)+'"' : '';
  const emphasis = options.allStages ? ' data-emphasis="'+frames.map(frame=>frame.emphasis).join('')+'"' : '';
  const selected = options.selection?.id===item.id ? ' is-selected' : '';
  return `class="${type}${hidden ? ' scene-hidden' : ''}${emphasisClass(frames[activeStep].emphasis,hidden)}${selected}${extraClass}"${editor}
    data-reveal-step="${revealStep}"${hidden ? ' aria-hidden="true"' : ''}${emphasis}${context}`;
}

function nodeMarkup(node,frames,revealStep,activeStep,options) {
  const [x1,y1,x2,y2] = bounds[node.type];
  const labelY = y2+22;
  const editorField = field => options.editor ? ' data-canvas-field="'+field+'"' : '';
  const captions = textVariants(node,frames,activeStep,options.allStages,(title,detail)=>{
    const width = labelWidth({title});
    return `<g${editorField('title')}><rect x="${-width/2}" y="${labelY-13}" width="${width}" height="25" rx="7"
      fill="#fffcff" stroke="#d7cce5" stroke-width="1.1"/>
      <text y="${labelY+4.5}" text-anchor="middle" fill="#30263e" font-size="14" font-weight="700">${esc(title)}</text></g>${
      detail ? `<text${editorField('detail')} y="${labelY+27}" text-anchor="middle" fill="#675874" font-size="12">${esc(detail)}</text>` : ''}`;
  });
  const attrs = itemAttrs(node,frames,revealStep,activeStep,options,'','node',frames[activeStep].title ?? node.title);
  return `<g ${attrs} transform="translate(${node.x} ${node.y}) scale(${node.size/100})"><g class="node-visual">
    ${glow(4,y2-12,(x2-x1)*.45,10)}
    <rect class="node-hit" x="${x1-5}" y="${y1-5}" width="${x2-x1+10}" height="${labelY-y1+33}" rx="8" fill="transparent"/>
    <g class="component-art">${drawing(node.type,node.color)}</g>${captions}</g></g>`;
}

const edgeInk = {request:'#6e53a9',response:'#307664',event:'#9a5936'};

function edgeMarkup(edge,route,frames,from,to,revealStep,activeStep,peerStep,peerFrames,tripDistance,options) {
  const {path,end,angle,distance,label,peer,hit} = route;
  const ink = edgeInk[edge.kind];
  const shown = frames[activeStep];
  const fallback = from.title+' to '+to.title;
  const canAnimate = options.allStages && frames.some(frame=>frame.flow!==null);
  const flow = canAnimate ? ' data-flow-steps="'+frames.map(frame=>frame.flow ?? '').join(',')+'"' : '';
  const duration = packetTravel(tripDistance);
  const exchange = canAnimate && peer ? ' data-exchange-steps="' + frames.map((frame,index)=>
    exchangeCue(frame.flow,peerFrames[index].flow,duration,edge.kind==='response')).join(';') + '"' : '';
  const share = peer && options.allStages ? ' data-peer-reveal="'+peerStep+'"' : '';
  const peerVisible = peerStep<=activeStep ? ' edge-peer-visible' : '';
  const attrs = itemAttrs(edge,frames,revealStep,activeStep,options,flow+share+exchange,'edge',(shown.title ?? edge.title) || fallback,peerVisible);
  const response = peer && edge.kind==='response';
  const count = distance>100 ? 2 : 1;
  const packets = canAnimate ? `<g class="edge-traffic packet-hidden" pointer-events="none" aria-hidden="true">${
    Array.from({length:count},(_,index)=>`<g class="edge-packet" data-offset="${(duration*index/count).toFixed(2)}" opacity="0">
      ${response ?
        `<circle r="4.8" fill="#fff" stroke="${edgeInk.response}" stroke-width="2.1"/>` :
        `<circle r="4.7" fill="${flowColors[edge.kind]}" stroke="#fff" stroke-width="1.5"/>`}
      <animateMotion data-default-timing="${duration}s|paced||" dur="${duration}s" begin="indefinite" repeatCount="indefinite" calcMode="paced" path="${path}"/>
      <animate data-default-timing="${duration}s|linear|0;.10;.85;1|0;1;1;0" attributeName="opacity" values="0;1;1;0" keyTimes="0;.10;.85;1"
        dur="${duration.toFixed(2)}s" begin="indefinite" repeatCount="indefinite"/>
    </g>`).join('')}</g>` : '';
  const caption = textVariants(edge,frames,activeStep,options.allStages,title=>{
    if (!title || !label) return '';
    const width = Array.from(title).length*7.65+16;
    return `<g${options.editor ? ' data-canvas-field="title"' : ''} transform="translate(${label.center})">
      <rect x="${-width/2}" y="${-label.height/2}" width="${width}" height="${label.height}" rx="6"
        fill="#fffcff" stroke="${ink}" stroke-opacity=".28"/>
      <text text-anchor="middle" y="4.25" fill="#3d304c" font-size="12.5" font-weight="600">${esc(title)}</text></g>`;
  },fallback);
  const target = peer ?
    `<path class="edge-hit-half" d="${hit}" fill="none" stroke="transparent" stroke-width="16"/>
    <path class="edge-hit-solo" d="${path}" fill="none" stroke="transparent" stroke-width="16"/>` :
    `<path d="${path}" fill="none" stroke="transparent" stroke-width="16"/>`;
  return `<g ${attrs}>
    ${target}
    ${peer ? '' : edgeTrack(path,ink,edge.kind==='event')}
    <path class="edge-arrow" d="M-9.2-4.6 1 0-9.2 4.6Z" transform="translate(${end}) rotate(${angle})" fill="${ink}"
      pointer-events="none"/>${packets}${caption}</g>`;
}

function edgeTrack(path,ink,dashed = false) {
  return `<path class="edge-halo" d="${path}" fill="none" stroke="#fffcff" stroke-opacity=".92" stroke-width="5.4"
    stroke-linecap="round" pointer-events="none"/>
    <path class="edge-line" d="${path}" fill="none" stroke="${ink}" stroke-width="2.2" stroke-linecap="round"
      ${dashed ? 'stroke-dasharray="6 5"' : ''} pointer-events="none"/>`;
}

function sharedTrack(edge,route,presentation,active) {
  const {peer,path} = route;
  const reveal = Math.min(presentation.edgeStep(edge),presentation.edgeStep(peer));
  const left = presentation.edges.get(edge.id);
  const right = presentation.edges.get(peer.id);
  const emphasis = left.map((frame,index)=>{
    const pair = [frame.emphasis,right[index].emphasis];
    if (pair.includes(2)) return 2;
    return pair.includes(0) ? 0 : 1;
  });
  const hidden = active<reveal;
  return `<g class="shared-track${hidden ? ' scene-hidden' : ''}${emphasisClass(emphasis[active],hidden)}"
    data-reveal-step="${reveal}" data-emphasis="${emphasis.join('')}">
    ${edgeTrack(path,'#695f71')}</g>`;
}

// The two fixed soft shells crossfade. Changing a morphology radius steps between raster pixels.
const silhouettePulse = `
  <filter id="relay-silhouette-pulse" x="-24%" y="-30%" width="148%" height="160%">
    <feGaussianBlur in="SourceAlpha" stdDeviation="1.25" result="near-blur"/>
    <feGaussianBlur in="SourceAlpha" stdDeviation="3.3" result="far-blur"/>
    <feComposite in="near-blur" in2="SourceAlpha" operator="out" result="near-mask"/>
    <feComposite in="far-blur" in2="SourceAlpha" operator="out" result="far-mask"/>
    <feFlood flood-color="#45394d" flood-opacity=".08" result="near-ink">
      <animate attributeName="flood-opacity" values=".08;.76;.08;.08" keyTimes="0;.26;.73;1" calcMode="spline"
        keySplines=".28 0 .58 1;.36 0 .62 1;0 0 1 1" dur="2.65s" repeatCount="indefinite"/>
    </feFlood>
    <feFlood flood-color="#51445f" flood-opacity="0" result="far-ink">
      <animate attributeName="flood-opacity" values="0;.59;0" keyTimes="0;.47;1" calcMode="spline"
        keySplines=".36 0 .61 1;.41 0 .62 1" dur="2.65s" repeatCount="indefinite"/>
    </feFlood>
    <feComposite in="near-ink" in2="near-mask" operator="in" result="near-halo"/>
    <feComposite in="far-ink" in2="far-mask" operator="in" result="far-halo"/>
    <feMerge><feMergeNode in="far-halo"/><feMergeNode in="near-halo"/><feMergeNode in="SourceGraphic"/></feMerge>
  </filter>`;

const diagramMotion = `
  .diagram-area,.edge,.shared-track,.node{opacity:1;transition:opacity 320ms ease}
  .node-visual{transition:transform 380ms cubic-bezier(.2,.7,.2,1)}
  .node[data-emphasis].scene-focused:not(.scene-hidden) .component-art{filter:url(#relay-silhouette-pulse)}
  .node.scene-muted{opacity:.52}
  .edge.scene-muted,.shared-track.scene-muted{opacity:.34}
  .edge-hit-half{display:none}
  .edge-peer-visible .edge-hit-half{display:inline}
  .edge-peer-visible .edge-hit-solo{display:none}
  .scene-muted.is-selected{opacity:.9}
  .edge-line{transition:stroke-width 300ms ease}
  .scene-focused .edge-line{stroke-width:2.9}
  .scene-hidden{opacity:0;pointer-events:none}
  .node.scene-hidden .node-visual{transform:translateY(9px)}
  .scene-text-variant{transition:opacity 160ms ease}
  .scene-text-hidden{opacity:0;pointer-events:none}
  .scene-hidden .area-hit,.scene-hidden [data-canvas-field],.scene-text-hidden [data-canvas-field]{pointer-events:none}
  .packet-hidden{visibility:hidden}
  .instant-scene *{transition:none!important}
  @media(prefers-reduced-motion:reduce){.edge-traffic{display:none}.node[data-emphasis].scene-focused .component-art{filter:none}.diagram-area,.edge,.shared-track,.node,.node-visual,.edge-line,.scene-text-variant{transition:none}}
  .diagram-area.is-selected .area-boundary{stroke-width:2.5;stroke-opacity:1}
  .is-selected .edge-line{stroke:#8055e1;stroke-width:3}.is-selected .edge-arrow{fill:#8055e1}
`;

export function drawDiagram(project, sceneId, options = {}) {
  const { active,reveal } = sceneTiming(project,sceneId);
  const allNodes = new Map(project.nodes.map(node=>[node.id,node]));
  const { nodes, edges, areas, byId } = options.allStages ?
    { nodes:project.nodes, edges:project.edges, areas:project.areas ?? [], byId:allNodes } :
    sceneContents(project,sceneId);
  const routes = routeConnections(project.edges,allNodes,nodeBox,componentAttachment);
  const presentation = scenePresentation(project,reveal);
  const included = new Set(edges.map(edge=>edge.id));
  const sharedTracks = edges.filter(edge=>{
    const {peer} = routes.get(edge.id);
    return peer && (edge.kind==='request' || !included.has(peer.id));
  });
  const areaShapes = areas.map(area=>({area, geometry:areaGeometry(area,allNodes,nodeBox)}));
  areaShapes.sort((a,b)=>b.geometry.width*b.geometry.depth-a.geometry.width*a.geometry.depth);
  const { x,y,width,height } = options.box ?? { x:0,y:0,width:W,height:H };
  return '<style>' + diagramMotion + '</style><defs>' + Object.keys(colors).map(color=>surfaceDefs(color,'relay')).join('') +
    (options.allStages ? silhouettePulse : '') +
    '<filter id="shadow" x="-30%" y="-90%" width="160%" height="300%"><feGaussianBlur stdDeviation="5"/></filter>' +
    '<pattern id="floor" x="0" y="0" width="47" height="24" patternUnits="userSpaceOnUse">' +
    '<path d="M-47-24 94 48M-47 48 94-24" stroke="#e0d4ec" stroke-width="1" fill="none"/></pattern>' +
    '<radialGradient id="wash"><stop offset="0" stop-color="#f8f3ff" stop-opacity=".02"/><stop offset="1" stop-color="#f9f6fb" stop-opacity=".83"/></radialGradient></defs>' +
    `<rect data-canvas-background="" x="${x}" y="${y}" width="${width}" height="${height}" fill="#f8f4fb"/>` +
    (options.grid !== false ? `<rect data-canvas-background="" x="${x}" y="${y}" width="${width}" height="${height}" fill="url(#floor)"/>` : '') +
    `<rect data-canvas-background="" x="${x}" y="${y}" width="${width}" height="${height}" fill="url(#wash)" pointer-events="none"/>` +
    '<g font-family="ui-monospace, SFMono-Regular, Consolas, monospace">' +
    areaShapes.map(({area,geometry})=>areaMarkup(area,geometry,reveal(area),active,options)).join('') +
    sharedTracks.map(edge=>sharedTrack(edge,routes.get(edge.id),presentation,active)).join('') +
    edges.map(edge => {
      const from = byId.get(edge.from);
      const to = byId.get(edge.to);
      const route = routes.get(edge.id);
      const peerStep = route.peer ? presentation.edgeStep(route.peer) : Infinity;
      const peerFrames = presentation.edges.get(route.peer?.id);
      const tripDistance = route.peer && edge.kind==='response' ? routes.get(route.peer.id).distance : route.distance;
      return edgeMarkup(edge,route,presentation.edges.get(edge.id),from,to,presentation.edgeStep(edge),active,peerStep,peerFrames,tripDistance,options);
    }).join('') +
    nodes.slice().sort((a,b) => a.y-b.y).map(node=>nodeMarkup(node,presentation.nodes.get(node.id),reveal(node),active,options)).join('') +
    '</g>' + (options.editor ? '<g id="selection-overlay"></g>' : '');
}

export function diagramBox(project,sceneId,padding = 45) {
  const allNodes = new Map(project.nodes.map(node=>[node.id,node]));
  const { nodes,edges,areas } = sceneId===undefined ? project : sceneContents(project,sceneId);
  const routes = routeConnections(project.edges,allNodes,nodeBox,componentAttachment);
  const sizes = [
    ...nodes.map(node=>nodeBox(node,true)),
    ...edges.map(edge=>routes.get(edge.id).bounds),
    ...(areas ?? []).map(area=>areaGeometry(area,allNodes,nodeBox).bounds),
  ];
  if (!sizes.length) return { x:0,y:0,width:W,height:H };
  const left = Math.min(...sizes.map(box=>box.left))-padding;
  const top = Math.min(...sizes.map(box=>box.top))-padding;
  const right = Math.max(...sizes.map(box=>box.right))+padding;
  const bottom = Math.max(...sizes.map(box=>box.bottom))+padding;
  return { x:left,y:top,width:right-left,height:bottom-top };
}
