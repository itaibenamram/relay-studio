import { colors, components, flowColors } from './catalog.js';
import { normalizeFrames, SCENE_NOTE_LIMIT } from './storyboard.js';

const clamp = (value,min,max) => Math.max(min,Math.min(max,value));

export const LIMITS = Object.freeze({ scenes:24, nodes:100, edges:200, areas:30 });
export const AREA_MIN_SIZE = 44;
export const AREA_MAX_SIZE = 50_000;
export const AREA_MIN_PADDING = 16;
export const AREA_MAX_PADDING = 120;
export const AREA_DEFAULTS = Object.freeze({ color:'violet', padding:29, width:160, depth:130 });

export function exampleProject() {
  return {
    version: 1, title: 'Order processing',
    scenes: [
      { id: 'request', title: 'Send request', duration: 3, note:'The browser submits a cart to the checkout API.' },
      { id: 'persist', title: 'Save order', duration: 3, note:'Checkout saves the order before confirming it.' },
      { id: 'publish', title: 'Publish event', duration: 4, note:'Checkout publishes an event so fulfillment can run asynchronously.' },
      { id: 'full', title: 'Fulfill order', duration: 6, note:'The worker takes the order from the queue and starts fulfillment.' },
    ],
    nodes: [
      { id: 'client', type: 'computer', title: 'Web client', detail: 'Browser', color: 'blue', x: 148, y: 277, size: 100, reveal: 'request', frames:{request:{detail:'Submitting cart',highlight:true}} },
      { id: 'gateway', type: 'server', title: 'Checkout API', detail: 'HTTP service', color: 'violet', x: 414, y: 246, size: 100, reveal: 'request', frames:{persist:{detail:'Saving order'},publish:{detail:'Order accepted'}} },
      { id: 'store', type: 'database', title: 'Order store', detail: 'PostgreSQL', color: 'mint', x: 690, y: 145, size: 100, reveal: 'persist', frames:{persist:{detail:'Order #1042 saved'}} },
      { id: 'queue', type: 'queue', title: 'Event queue', detail: 'Message broker', color: 'amber', x: 675, y: 343, size: 100, reveal: 'publish' },
      { id: 'worker', type: 'worker', title: 'Fulfillment', detail: 'Background worker', color: 'pink', x: 903, y: 467, size: 100, reveal: 'full', frames:{full:{detail:'Picking order #1042'}} },
    ],
    areas: [],
    edges: [
      { id: 'submit', from: 'client', to: 'gateway', title: 'POST /orders', kind: 'request', motion: 'flow', route: 'straight', reveal: 'request', frames:{request:{active:true}} },
      { id: 'write', from: 'gateway', to: 'store', title: 'write order', kind: 'request', motion: 'flow', route: 'straight', reveal: 'persist', frames:{persist:{active:true,title:'Save order #1042'}} },
      { id: 'order-event', from: 'gateway', to: 'queue', title: 'order.created', kind: 'event', motion: 'flow', route: 'straight', reveal: 'publish', frames:{publish:{active:true}} },
      { id: 'consume', from: 'queue', to: 'worker', title: 'consume', kind: 'event', motion: 'flow', route: 'straight', reveal: 'full', frames:{full:{active:true,delay:.4}} },
    ],
  };
}

export const W = 1040;
export const H = 600;
export const MIN_SCALE = 40;
export const MAX_SCALE = 250;

export function validateProject(data) {
  if (!data || data.version!==1 || !Array.isArray(data.scenes) || !Array.isArray(data.nodes) ||
      !Array.isArray(data.edges) || (data.areas!==undefined && !Array.isArray(data.areas)) ||
      !data.scenes.length || data.scenes.length>LIMITS.scenes || data.nodes.length>LIMITS.nodes ||
      data.edges.length>LIMITS.edges || (data.areas?.length ?? 0)>LIMITS.areas) {
    throw new Error('This file is not a supported Relay project.');
  }
  const ids = new Set();
  const id = value => {
    if (typeof value!=='string' || !value || value.length>80 || ids.has(value)) throw new Error('The project contains an invalid ID.');
    ids.add(value);
    return value;
  };
  const text = (value,max,defaultValue='') => (typeof value==='string' ? value.trim().slice(0,max) : '') || defaultValue;
  const num = (value,min,max,defaultValue) => typeof value==='number' && Number.isFinite(value) ? clamp(Math.round(value),min,max) : defaultValue;
  const scenes = data.scenes.map(item => {
    const note = text(item?.note,SCENE_NOTE_LIMIT);
    return {id:id(item?.id),title:text(item.title,32,'Scene'),duration:num(item.duration,1,60,4),...(note ? {note} : {})};
  });
  const sceneIds = new Set(scenes.map(item=>item.id));
  const reveal = value => sceneIds.has(value) ? value : scenes[0].id;
  const nodes = data.nodes.map(item => {
    const type = Object.hasOwn(components,item?.type) ? item.type : 'server';
    return {
      id:id(item?.id), type, title:text(item.title,32,components[type].name), detail:text(item.detail,48),
      color:Object.hasOwn(colors,item.color) ? item.color : components[type].color,
      size:num(item.size,MIN_SCALE,MAX_SCALE,100),
      x:num(item.x,-50_000,50_000,W/2), y:num(item.y,-50_000,50_000,H/2), reveal:reveal(item.reveal),
      ...normalizeFrames(item.frames,'node',sceneIds),
    };
  });
  const nodeIds = new Set(nodes.map(node=>node.id));
  const edges = data.edges.map(item => {
    if (!nodeIds.has(item?.from) || !nodeIds.has(item?.to) || item.from===item.to) throw new Error('The project contains an invalid connection.');
    return {
      id:id(item.id), from:item.from, to:item.to, title:text(item.title,38),
      kind:Object.hasOwn(flowColors,item.kind) ? item.kind : 'request', motion:item.motion==='off' ? 'off' : 'flow',
      route:item.route==='angled' ? 'angled' : 'straight', reveal:reveal(item.reveal),
      ...(typeof item.pair==='string' && /^[a-zA-Z0-9_-]{1,32}$/.test(item.pair) ? {pair:item.pair} : {}),
      ...normalizeFrames(item.frames,'edge',sceneIds),
    };
  });
  const areas = (data.areas ?? []).map(item => {
    const areaId = id(item?.id);
    if (!Array.isArray(item.members) || item.members.length > LIMITS.nodes || item.members.some(member=>!nodeIds.has(member))) {
      throw new Error('The project contains an invalid area member.');
    }
    return {
      id:areaId, title:text(item.title,40,'Area'),
      members:[...new Set(item.members)],
      color:Object.hasOwn(colors,item.color) ? item.color : AREA_DEFAULTS.color,
      x:num(item.x,-50_000,50_000,W/2), y:num(item.y,-50_000,50_000,H/2),
      width:num(item.width,AREA_MIN_SIZE,AREA_MAX_SIZE,AREA_DEFAULTS.width),
      depth:num(item.depth,AREA_MIN_SIZE,AREA_MAX_SIZE,AREA_DEFAULTS.depth),
      padding:num(item.padding,AREA_MIN_PADDING,AREA_MAX_PADDING,AREA_DEFAULTS.padding),
      reveal:reveal(item.reveal),
    };
  });
  return { version:1,title:text(data.title,75,'Untitled diagram'),scenes,nodes,edges,areas };
}

export function sceneTiming(project,sceneId) {
  const indexes = new Map(project.scenes.map((scene,index)=>[scene.id,index]));
  const active = indexes.get(sceneId) ?? 0;
  const reveal = item => indexes.get(item.reveal) ?? 0;
  return { active,reveal };
}

export function sceneContents(project,sceneId) {
  const { active, reveal } = sceneTiming(project,sceneId);
  const visible = item => reveal(item)<=active;
  const nodes = project.nodes.filter(visible);
  const byId = new Map(nodes.map(node=>[node.id,node]));
  const edges = project.edges.filter(edge=>visible(edge) && byId.has(edge.from) && byId.has(edge.to));
  return { nodes,edges,areas:(project.areas ?? []).filter(visible),byId };
}
