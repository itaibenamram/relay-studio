import { components, colors, flowColors, icon, esc } from './catalog.js';
import {
  drawDiagram, diagramBox, nodeBox, applyScene, selectionFrame, resizeComponent, paletteArt,
} from './diagram.js';
import {
  W, H, MIN_SCALE, MAX_SCALE, LIMITS, AREA_DEFAULTS, AREA_MIN_SIZE, AREA_MAX_SIZE,
  sceneContents, validateProject, exampleProject,
} from './project.js';
import { makeTwoWay,pairResponses } from './connections.js';
import { areaGeometry, drawnArea, areaMembersInBox } from './areas.js';
import { exportedHTML, exportedSVG } from './export.js';
import { readDiagramFile, writeDiagramSource } from './source.js';
import { inspectorMarkup } from './inspector.js';
import { FLOW_DELAY_LIMIT,itemFrame,setItemFrame,setPlaybackMotion } from './storyboard.js';

const $ = id => document.getElementById(id);
const itemSelector = '[data-node], [data-edge], [data-area]';
const collections = { node:'nodes', edge:'edges', area:'areas' };
const diagram = $('diagram');
const labelEditor = $('canvas-label-editor');
const sceneList = $('scenes');
const inspector = $('inspector-content');
const dialog = $('dialog');
const requestedDiagram = new URLSearchParams(location.search).get('diagram');
const diagramId = /^[a-f0-9]{24}$/.test(requestedDiagram ?? '') ? requestedDiagram : null;
const storageKey = 'relay-studio-project-v1' + (diagramId ? ':'+diagramId : '');
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const undoStack = [];
const redoStack = [];
const clone = value => structuredClone(value);
const clamp = (value,min,max) => Math.max(min, Math.min(max,value));
const freshId = () => globalThis.crypto?.randomUUID?.() ?? Date.now().toString(36) + Math.random().toString(36).slice(2);
let project = exampleProject();
let sceneId = 'full';
let selection = { type: 'node', id: 'gateway' };
let tool = 'select';
let connectFrom = null;
const isConnectionTool = () => tool==='connect' || tool==='two-way';
let grid = true;
let playing = !reducedMotion;
let sequencing = false;
let sceneTimer;
let sceneRemaining;
let sceneStarted;
let presenting = false;
let previousScene;
let toastTimer;
let camera = { x: W/2, y: H/2, zoom: 1 };
let viewBox = { x: 0, y: 0, width: W, height: H };
let gesture = null;
let textEdit = null;
let inlineEdit = null;

let loadedDraft = false;
try {
  const stored = localStorage.getItem(storageKey);
  if (stored) {
    const record = JSON.parse(stored);
    project = validateProject(record.project);
    sceneId = project.scenes.find(item => item.id === record.sceneId)?.id || project.scenes.at(-1).id;
    selection = null;
    loadedDraft = true;
  }
} catch {}

let diagramLoadFailed = false;
if (diagramId && !loadedDraft) {
  try {
    const response = await fetch('/api/diagrams/' + diagramId);
    if (!response.ok) throw new Error('Diagram unavailable');
    project = validateProject(await response.json());
    sceneId = project.scenes.at(-1).id;
    selection = null;
  } catch {
    diagramLoadFailed = true;
    project = { version:1, title:'Diagram unavailable', scenes:[{id:'empty',title:'Scene',duration:4}], nodes:[], edges:[], areas:[] };
    sceneId = 'empty';
    selection = null;
  }
}

for (const element of document.querySelectorAll('[data-icon]')) {
  element.insertAdjacentHTML('afterbegin', icon(element.dataset.icon));
}

const palette = $('palette');
palette.innerHTML = Object.entries(components).map(([type,item]) =>
  '<button class="component" draggable="true" data-component="' + type + '" title="Add ' + item.name + '">' +
  paletteArt(type) + esc(item.name) + '</button>').join('');

function persist() {
  try {
    localStorage.setItem(storageKey, JSON.stringify({ project, sceneId }));
    $('save-status-text').textContent = 'Saved locally';
  } catch {
    $('save-status-text').textContent = 'Local save unavailable';
  }
}

function snapshot() {
  return { project: clone(project), sceneId, selection: selection && { ...selection } };
}

function remember(before = snapshot()) {
  undoStack.push(before);
  if (undoStack.length > 80) undoStack.shift();
  redoStack.length = 0;
}

function edit(mutator) {
  remember();
  mutator();
  persist();
  render();
}

function history(direction) {
  const from = direction === 'undo' ? undoStack : redoStack;
  const to = direction === 'undo' ? redoStack : undoStack;
  if (!from.length || presenting) return;
  to.push(snapshot());
  ({ project, sceneId, selection } = from.pop());
  connectFrom = null;
  stopSequence();
  persist();
  render();
}

function getScene() {
  return project.scenes.find(item => item.id === sceneId);
}

function getSelected() {
  return selection ? project[collections[selection.type]].find(item=>item.id===selection.id) : getScene();
}

function goToScene(id, { inspect = false, animate = true, restart = false } = {}) {
  if (!project.scenes.some(item => item.id === id)) return;
  finishInlineLabel();
  sceneId = id;
  connectFrom = null;
  if (inspect && !presenting) selection = null;
  persist();
  render(false, { reuse:!restart, animate });
}

function render(keepInspector = false, diagramOptions) {
  $('project-name-top').textContent = project.title;
  if (document.activeElement !== $('project-title')) $('project-title').value = project.title;
  const nouns = (number,word) => number + ' ' + word + (number === 1 ? '' : 's');
  $('project-summary').textContent = [
    nouns(project.nodes.length, 'component'), nouns(project.edges.length, 'connection'),
    ...(project.areas.length ? [nouns(project.areas.length, 'area')] : []),
    nouns(project.scenes.length, 'scene'),
  ].join('  ·  ');
  $('undo').disabled = undoStack.length === 0;
  $('redo').disabled = redoStack.length === 0;
  renderLayers();
  renderScenes();
  if (keepInspector) {
    const item = getSelected();
    const title = inspector.querySelector('.selected-meta strong');
    if (item && title) title.textContent = item.title || 'Connection';
  } else {
    textEdit = null;
    renderInspector();
  }
  renderDiagram(diagramOptions);
}

function renderDiagram({reuse = false, animate = true} = {}) {
  const { width, height } = diagram.getBoundingClientRect();
  const aspect = width > 0 && height > 0 ? width/height : W/H;
  const boxW = Math.max(W, H*aspect) / camera.zoom;
  const boxH = boxW / aspect;
  viewBox = { x: camera.x-boxW/2, y: camera.y-boxH/2, width: boxW, height: boxH };
  diagram.setAttribute('viewBox', [viewBox.x,viewBox.y,viewBox.width,viewBox.height].join(' '));
  const scene = sceneContents(project,sceneId);
  const step = project.scenes.findIndex(item=>item.id===sceneId);
  if (reuse) {
    for (const background of diagram.querySelectorAll('[data-canvas-background]')) {
      for (const [key,value] of Object.entries(viewBox)) background.setAttribute(key,value);
    }
    applyScene(diagram,step,animate && !reducedMotion);
    for (const item of diagram.querySelectorAll(itemSelector)) {
      const id = item.dataset.node ?? item.dataset.edge ?? item.dataset.area;
      item.classList.toggle('is-selected', !presenting && (id===selection?.id || id===connectFrom));
    }
  } else {
    const focused = diagram.contains(document.activeElement) ? document.activeElement.closest(itemSelector) : null;
    diagram.classList.remove('instant-scene');
    diagram.innerHTML = drawDiagram(project, sceneId, {
      selection: presenting ? null : selection,
      grid, connectFrom, editor: true, box: viewBox, allStages:true,
    });
    applyScene(diagram,step,false,true);
    if (focused) {
      const target = focused.dataset.node ? 'data-node' : focused.dataset.edge ? 'data-edge' : 'data-area';
      const id = focused.getAttribute(target);
      Array.from(diagram.querySelectorAll('[' + target + ']:not(.scene-hidden)')).find(item=>item.getAttribute(target)===id)?.focus({ preventScroll:true });
    }
  }
  const frameNode = !presenting && (tool==='select' && selection?.type==='node' ? getSelected() :
    isConnectionTool() && project.nodes.find(node=>node.id===connectFrom));
  const overlay = $('selection-overlay');
  const onScene = frameNode && scene.byId.has(frameNode.id);
  overlay.innerHTML = onScene && width > 0 ? selectionFrame(frameNode,boxW/width) : '';
  diagram.setAttribute('aria-label', presenting ? 'Animated isometric diagram' : 'Editable isometric diagram');
  diagram.classList.toggle('connecting', isConnectionTool() && !presenting);
  diagram.classList.toggle('panning', tool==='pan');
  diagram.classList.toggle('drawing-area',tool==='area' && !presenting);
  updatePlayback();
  $('zoom-level').textContent = Math.round(camera.zoom*100) + '%';
  $('grid-toggle').setAttribute('aria-pressed', String(grid));
  $('view-status').textContent = presenting ? getScene().title : isConnectionTool() ?
    (connectFrom ? 'Select the target component' : 'Select the source component') : tool === 'pan' ? 'Drag to pan' :
    tool === 'area' ? 'Drag around components to group them' : getScene().title;
  const caption = $('scene-caption');
  const note = getScene().note ?? '';
  if (caption.textContent!==note) caption.textContent = note;
  caption.hidden = !note;
  const { nodes,edges,areas } = scene;
  $('legend').hidden = !edges.length;
  $('legend').innerHTML = Object.entries(flowColors).filter(([kind]) =>
    edges.some(edge => edge.kind === kind)).map(([kind,color]) =>
    '<span><i style="background:' + color + '"></i>' + kind[0].toUpperCase() + kind.slice(1) + '</span>').join('');
  $('empty-canvas').hidden = nodes.length>0 || areas.length>0 || tool==='area';
  if (!$('empty-canvas').hidden) {
    $('empty-canvas').innerHTML = presenting ? '<strong>This scene is empty</strong>' :
      '<strong>Add a component</strong><span>Drag one from the library or click to place it.</span>';
  }
}

function renderLayers() {
  $('layer-count').textContent = project.nodes.length + project.edges.length + project.areas.length;
  const vis = sceneContents(project,sceneId);
  const nodeIds = new Set(vis.nodes.map(node => node.id));
  const edgeIds = new Set(vis.edges.map(edge => edge.id));
  const areaIds = new Set(vis.areas.map(area=>area.id));
  const row = (item,type,name,symbol,tone,visible) => {
    const active = selection?.id === item.id && selection.type === type;
    return '<button class="layer' + (active ? ' selected' : '') + (visible ? '' : ' off-scene') +
      '" data-layer="' + type + '" data-id="' + esc(item.id) + '" aria-pressed="' + active +
      '"><span class="layer-icon" style="--layer-color:' + tone + '">' + icon(symbol) +
      '</span><span class="layer-name">' + esc(name) + '</span>' +
      (visible ? '' : '<span class="layer-indicator" title="Appears in a later scene">·</span>') + '</button>';
  };
  $('layers').innerHTML = [
    ...project.areas.map(area=>row(area,'area',area.title,'area',colors[area.color].ink,areaIds.has(area.id))),
    ...project.nodes.map(node => row(node,'node',itemFrame(node,sceneId).title ?? node.title,node.type,colors[node.color].ink,nodeIds.has(node.id))),
    ...project.edges.map(edge => row(edge,'edge',(itemFrame(edge,sceneId).title ?? edge.title) || 'Connection','connect',flowColors[edge.kind],edgeIds.has(edge.id))),
  ].join('');
}

function renderScenes() {
  sceneList.innerHTML = project.scenes.map((item,index) =>
    '<div class="scene-entry"><button class="scene-card" data-scene="' + esc(item.id) + '"' + (item.id === sceneId ? ' aria-current="step"' : '') +
    '><span class="scene-index">' + (index+1) + '</span><span class="scene-text"><strong>' + esc(item.title) +
    '</strong><small>' + item.duration + 's</small></span></button>' +
    (presenting || project.scenes.length === 1 ? '' : '<button class="scene-remove" data-delete-scene="' + esc(item.id) + '" aria-label="Delete scene: ' +
      esc(item.title) + '" title="Delete scene">' + icon('trash') + '</button>') + '</div>').join('') +
    '<button class="add-scene" id="add-scene" type="button" title="Add scene" aria-label="Add scene">' + icon('plus') + '</button>';
  if (sceneList.scrollWidth > sceneList.clientWidth) {
    const active = sceneList.querySelector('[aria-current="step"]');
    const view = sceneList.getBoundingClientRect();
    const item = active?.parentElement.getBoundingClientRect();
    if (item && item.right > view.right) sceneList.scrollLeft += item.right - view.right + 2;
    if (item && item.left < view.left) sceneList.scrollLeft -= view.left - item.left + 2;
  }
}

const studio = document.querySelector('.studio');
const panelChoices = [...studio.querySelectorAll('[data-panel-choice]')];
function setMobilePanel(panel) {
  studio.dataset.mobilePanel = panel;
  for (const choice of panelChoices) choice.setAttribute('aria-pressed',String(choice.dataset.panelChoice===panel));
}
for (const choice of panelChoices) choice.addEventListener('click',()=>setMobilePanel(choice.dataset.panelChoice));

function renderInspector() {
  if (!getSelected()) selection = null;
  const id = selection?.id ?? '';
  const sameItem = inspector.dataset.item===id;
  const groups = new Map(Array.from(inspector.querySelectorAll('details[data-inspector-group]'),
    group=>[group.dataset.inspectorGroup,group.open]));
  inspector.innerHTML = inspectorMarkup(project,selection?.type,getSelected(),getScene());
  inspector.dataset.item = id;
  if (sameItem) {
    for (const group of inspector.querySelectorAll('details[data-inspector-group]')) {
      if (groups.has(group.dataset.inspectorGroup)) group.open = groups.get(group.dataset.inspectorGroup);
    }
  } else if (id) setMobilePanel('inspector');
}

function updatePlayback() {
  setPlaybackMotion(diagram,playing);
  const label = playing ? 'Pause' : 'Play';
  if ($('play').getAttribute('aria-label') !== label) {
    $('play').setAttribute('aria-label',label);
    $('play').innerHTML = icon(playing ? 'pause' : 'play');
  }
}

function stopSequence() {
  sequencing = false;
  sceneRemaining = undefined;
  sceneStarted = undefined;
  clearTimeout(sceneTimer);
}

function scheduleScene() {
  clearTimeout(sceneTimer);
  if (!playing || !sequencing) return;
  const delay = sceneRemaining ?? getScene().duration * 1000;
  sceneStarted = performance.now();
  sceneTimer = setTimeout(() => {
    sceneRemaining = undefined;
    const index = project.scenes.findIndex(item=>item.id===sceneId);
    if (index < project.scenes.length-1) {
      goToScene(project.scenes[index+1].id);
      scheduleScene();
    } else {
      stopSequence();
    }
  }, delay);
}

function togglePlayback() {
  playing = !playing;
  if (playing) {
    sequencing = true;
    scheduleScene();
  } else {
    clearTimeout(sceneTimer);
    if (sequencing && sceneStarted !== undefined) {
      sceneRemaining = Math.max(0,(sceneRemaining ?? getScene().duration * 1000) - (performance.now() - sceneStarted));
      sceneStarted = undefined;
    }
  }
  updatePlayback();
}

function replay() {
  stopSequence();
  playing = true;
  sequencing = true;
  goToScene(project.scenes[0].id, { inspect: presenting,restart:true });
  scheduleScene();
}

function setTool(name, from = null) {
  tool = name;
  connectFrom = from;
  for (const button of document.querySelectorAll('[data-tool]')) {
    button.setAttribute('aria-pressed',String(button.dataset.tool===tool));
  }
  renderDiagram({reuse:true});
}

function showToast(message) {
  const toast = $('toast');
  clearTimeout(toastTimer);
  toast.textContent = message;
  toast.hidden = false;
  toastTimer = setTimeout(() => { toast.hidden = true; },2500);
}

function addNode(type,point) {
  if (presenting || !components[type]) return;
  if (project.nodes.length >= LIMITS.nodes) { showToast('This project already has '+LIMITS.nodes+' components.'); return; }
  const id = freshId();
  if (!point) {
    const obstacles = sceneContents(project,sceneId).nodes.map(node=>nodeBox(node,true));
    const offsets = [[0,0],[-172,0],[172,0],[0,-150],[0,150],[-176,-150],[176,-150],[-176,150],[176,150]];
    const candidates = offsets.map(([dx,dy]) => ({ x:camera.x+dx, y:camera.y+dy }));
    point = candidates.find(candidate => {
      const box = nodeBox({ ...candidate,type,size:100,title:components[type].name,detail:components[type].detail },true);
      return obstacles.every(other=>box.right+12<other.left || box.left-12>other.right ||
        box.bottom+12<other.top || box.top-12>other.bottom);
    }) ?? candidates[project.nodes.length % candidates.length];
  }
  edit(() => {
    project.nodes.push({
      id,type,title:components[type].name,detail:components[type].detail,color:components[type].color,
      x:Math.round(point.x), y:Math.round(point.y), size:100, reveal:sceneId,
    });
    selection = { type:'node', id };
    stopSequence();
  });
  setTool('select');
}

function addArea(first,last,before) {
  if (project.areas.length>=LIMITS.areas) { showToast('This diagram already has '+LIMITS.areas+' areas.'); return; }
  const members = areaMembersInBox(sceneContents(project,sceneId).nodes,first,last);
  const id = freshId();
  remember(before);
  project.areas.push({
    ...AREA_DEFAULTS,...drawnArea(first,last),id,members,title:'Area '+(project.areas.length+1),reveal:sceneId,
  });
  selection = {type:'area',id};
  setTool('select');
  persist();
  render();
  inspector.querySelector('[data-field="title"]')?.select();
}

function forgetAreaMember(area,id) {
  const geometry = areaGeometry(area,new Map(project.nodes.map(node=>[node.id,node])),nodeBox);
  area.members = area.members.filter(member=>member!==id);
  if (!area.members.length) {
    const { x,y,width,depth } = geometry;
    Object.assign(area,{ x:Math.round(x),y:Math.round(y),
      width:clamp(Math.round(width),AREA_MIN_SIZE,AREA_MAX_SIZE),
      depth:clamp(Math.round(depth),AREA_MIN_SIZE,AREA_MAX_SIZE) });
  }
}

function connectTwoWay(from,to,selected) {
  const result = makeTwoWay(project.edges,{from,to,sceneId,createId:freshId,selected});
  if (result.edges.length>LIMITS.edges) {
    showToast('This project already has '+LIMITS.edges+' connections.');
    return;
  }
  if (result.edges===project.edges) {
    setTool('select');
    selectItem('edge',result.id);
    return;
  }
  stopSequence();
  edit(()=>{
    project.edges = result.edges;
    selection = {type:'edge',id:result.id};
  });
  setTool('select');
  showToast('Two-way connection created');
}

function addEdge(id) {
  if (!connectFrom) {
    selection = { type:'node', id };
    setTool(tool,id);
    renderInspector();
    renderLayers();
    return;
  }
  if (connectFrom === id) {
    setTool(tool);
    return;
  }
  if (tool==='two-way') {
    connectTwoWay(connectFrom,id);
    return;
  }
  if (project.edges.length >= LIMITS.edges) { showToast('This project already has '+LIMITS.edges+' connections.'); return; }
  const edgeId = freshId();
  edit(() => {
    project.edges.push({
      id:edgeId, from:connectFrom, to:id, title:'', kind:'request', motion:'flow', route:'straight', reveal:sceneId,
    });
    selection = { type:'edge', id:edgeId };
    stopSequence();
  });
  setTool('select');
}

function selectItem(type,id,{ reveal = true } = {}) {
  if (presenting) return;
  selection = { type,id };
  textEdit = null;
  const item = getSelected();
  if (reveal && item) {
    const sceneIndex = project.scenes.findIndex(scene=>scene.id===sceneId);
    const needed = [item.reveal];
    if (type==='edge') {
      for (const node of project.nodes.filter(node=>node.id===item.from || node.id===item.to)) needed.push(node.reveal);
    }
    const itemIndex = Math.max(...needed.map(required=>project.scenes.findIndex(scene=>scene.id===required)));
    if (itemIndex > sceneIndex) {
      stopSequence();
      goToScene(project.scenes[itemIndex].id);
      return;
    }
  }
  renderLayers();
  renderInspector();
  renderDiagram({reuse:true});
}

function removeScene(id) {
  if (presenting || project.scenes.length === 1) return;
  const index = project.scenes.findIndex(scene=>scene.id===id);
  if (index < 0) return;
  const replacement = project.scenes[index+1] ?? project.scenes[index-1];
  const removed = project.scenes[index];
  stopSequence();
  edit(() => {
    for (const object of [...project.nodes,...project.edges,...project.areas]) {
      if (object.reveal===id) object.reveal=replacement.id;
      if (Object.hasOwn(object.frames ?? {},id)) setItemFrame(object,id,{});
    }
    project.scenes.splice(index,1);
    if (sceneId===id) sceneId = replacement.id;
  });
  showToast('Deleted “' + removed.title + '”. Undo to restore.');
}

function removeItem() {
  if (presenting) return;
  const item = getSelected();
  if (!item) return;
  if (!selection) {
    removeScene(sceneId);
    return;
  }
  stopSequence();
  edit(() => {
    if (selection.type === 'node') {
      for (const area of project.areas.filter(area=>area.members.includes(item.id))) forgetAreaMember(area,item.id);
      project.nodes = project.nodes.filter(node => node.id !== item.id);
      project.edges = project.edges.filter(edge => edge.from !== item.id && edge.to !== item.id);
    } else {
      const key = collections[selection.type];
      project[key] = project[key].filter(entry=>entry.id!==item.id);
    }
    selection = null;
    connectFrom = null;
  });
}

function duplicateNode() {
  if (selection?.type !== 'node' || presenting) return;
  if (project.nodes.length >= LIMITS.nodes) { showToast('This project already has '+LIMITS.nodes+' components.'); return; }
  const original = getSelected();
  edit(() => {
    const id = freshId();
    project.nodes.push({ ...clone(original), id, x:original.x+42, y:original.y+55, reveal:sceneId });
    selection = { type:'node', id };
  });
}

function fitDiagram(useAll = true) {
  const scene = useAll ? sceneContents(project,sceneId) : project;
  if (!scene.nodes.length && !scene.areas.length) {
    camera = { x:W/2,y:H/2,zoom:1 };
  } else {
    const { x,y,width,height } = diagramBox(project,useAll ? sceneId : undefined,70);
    const frame = diagram.getBoundingClientRect();
    const aspect = frame.width && frame.height ? frame.width/frame.height : W/H;
    const standardWidth = Math.max(W,H*aspect);
    const standardHeight = standardWidth/aspect;
    camera = {
      x:x+width/2,y:y+height/2,
      zoom:clamp(Math.min(standardWidth/width,standardHeight/height),.01,useAll ? 2.75 : 1.2),
    };
  }
  renderDiagram({reuse:true});
}

function toWorld(event) {
  const rect = diagram.getBoundingClientRect();
  return {
    x:viewBox.x+(event.clientX-rect.left)*viewBox.width/rect.width,
    y:viewBox.y+(event.clientY-rect.top)*viewBox.height/rect.height,
  };
}

function zoomBy(factor,point) {
  const newZoom = clamp(camera.zoom*factor,.01,5);
  if (point) {
    const ratio = camera.zoom/newZoom;
    camera.x = point.x-(point.x-camera.x)*ratio;
    camera.y = point.y-(point.y-camera.y)*ratio;
  }
  camera.zoom = newZoom;
  renderDiagram({reuse:true});
}

diagram.addEventListener('pointerdown',event => {
  if (gesture || (event.button!==0 && event.button!==1)) return;
  finishInlineLabel();
  const handle = event.target.closest('[data-resize-corner]');
  const target = event.target.closest(itemSelector);
  const nodeId = target?.dataset.node ?? handle?.closest('[data-resize-node]')?.dataset.resizeNode;
  const edgeId = target?.dataset.edge;
  const areaId = target?.dataset.area;
  const panning = tool==='pan' || event.button===1 || event.altKey;
  const drawing = tool==='area' && !panning;
  if (presenting && !panning) return;
  if (!panning && isConnectionTool()) {
    if (nodeId) addEdge(nodeId);
    else setTool(tool);
    event.preventDefault();
    return;
  }
  if (!panning && !drawing && edgeId) {
    selectItem('edge',edgeId);
    return;
  }
  const node = nodeId && project.nodes.find(item=>item.id===nodeId);
  const area = areaId && project.areas.find(item=>item.id===areaId);
  if (!panning && !drawing) {
    if (!node && !area) {
      selection = null;
      render(false,{reuse:true});
      return;
    }
    selectItem(node ? 'node' : 'area',nodeId ?? areaId,{reveal:false});
    if (event.target.closest('[data-canvas-field]') && event.pointerType==='mouse') return;
  }
  const scale = viewBox.width/diagram.getBoundingClientRect().width;
  const mode = panning ? 'pan' : drawing ? 'area' : 'move';
  const corner = !panning && !drawing && handle?.dataset.resizeCorner;
  const members = new Set(area?.members ?? []);
  const moving = mode!=='move' ? [] : node ? [node] : members.size ?
    project.nodes.filter(item=>members.has(item.id)) : [area];
  gesture = {
    id:event.pointerId, x:event.clientX, y:event.clientY, scale, mode, corner,
    start:toWorld(event), camera:{...camera}, before:snapshot(), moved:false,
    moving:moving.map(item=>({ item,original:{...item} })),
  };
  stopSequence();
  diagram.setPointerCapture(event.pointerId);
  event.preventDefault();
});

diagram.addEventListener('pointermove',event => {
  if (!gesture || gesture.id!==event.pointerId) return;
  const dx = event.clientX-gesture.x;
  const dy = event.clientY-gesture.y;
  if (!gesture.moved && Math.hypot(dx,dy)<3) return;
  gesture.moved = true;
  const { scale,corner,moving,mode,start } = gesture;
  if (mode==='area') {
    const end = toWorld(event);
    $('selection-overlay').innerHTML = `<rect class="area-marquee" x="${Math.min(start.x,end.x)}" y="${Math.min(start.y,end.y)}"
      width="${Math.abs(end.x-start.x)}" height="${Math.abs(end.y-start.y)}"/>`;
    return;
  }
  diagram.classList.toggle('dragging',!corner);
  if (mode==='pan') {
    camera.x = gesture.camera.x-dx*scale;
    camera.y = gesture.camera.y-dy*scale;
  }
  for (const {item,original} of moving) {
    if (corner) {
      Object.assign(item,resizeComponent(original,corner,dx*scale,dy*scale));
      const input = inspector.querySelector('[data-field="size"]');
      if (input) input.value = item.size;
    } else {
      item.x = Math.round(original.x+dx*scale);
      item.y = Math.round(original.y+dy*scale);
    }
  }
  renderDiagram({reuse:mode==='pan'});
});

function finishGesture(event,cancelled) {
  if (!gesture || gesture.id!==event.pointerId) return;
  const { mode,moved,before,start,camera:previousCamera } = gesture;
  gesture = null;
  diagram.classList.remove('dragging');
  if (!moved) return;
  if (mode==='area') {
    $('selection-overlay').replaceChildren();
    if (!cancelled) addArea(start,toWorld(event),before);
  } else if (mode==='move') {
    if (cancelled) ({ project,selection } = before);
    else { remember(before); persist(); }
    render();
  } else if (cancelled) {
    camera = previousCamera;
    renderDiagram({reuse:true});
  }
}
diagram.addEventListener('pointerup',event => finishGesture(event,false));
diagram.addEventListener('pointercancel',event => finishGesture(event,true));
diagram.addEventListener('lostpointercapture',event => finishGesture(event,true));

diagram.addEventListener('wheel',event => {
  if (event.ctrlKey || event.metaKey || tool==='pan') {
    event.preventDefault();
    zoomBy(event.deltaY > 0 ? 1/1.14 : 1.14, toWorld(event));
  }
}, { passive:false });

function openInlineLabel(type,id,target,field = 'title') {
  if (presenting || tool!=='select') return;
  finishInlineLabel();
  const bounds = target.getBoundingClientRect();
  const stage = $('stage').getBoundingClientRect();
  selectItem(type,id,{reveal:false});
  const item = getSelected();
  if (!item) return;
  const width = Math.min(Math.max(bounds.width+24,164),300,stage.width-24);
  const frame = itemFrame(item,sceneId);
  const inScene = type!=='area' && Object.hasOwn(frame,field);
  inlineEdit = {item,field,type,id,inScene};
  labelEditor.maxLength = field==='detail' ? 48 : type==='node' ? 32 : type==='area' ? 40 : 38;
  labelEditor.setAttribute('aria-label',field==='detail' ? 'Edit subtitle' : 'Edit label');
  labelEditor.value = inScene ? frame[field] : item[field];
  labelEditor.style.width = width+'px';
  labelEditor.style.left = clamp(bounds.left-stage.left+bounds.width/2,width/2+10,stage.width-width/2-10)+'px';
  labelEditor.style.top = clamp(bounds.top-stage.top+bounds.height/2,27,stage.height-27)+'px';
  labelEditor.hidden = false;
  labelEditor.focus();
  labelEditor.select();
}

function finishInlineLabel({commit = true, focus = false} = {}) {
  if (!inlineEdit) return;
  const {item,field,type,id,inScene} = inlineEdit;
  inlineEdit = null;
  const value = labelEditor.value.trim();
  labelEditor.hidden = true;
  const current = inScene ? itemFrame(item,sceneId)[field] : item[field];
  if (commit && value!==current && (value || type==='edge' || field==='detail')) {
    edit(() => {
      if (inScene) setItemFrame(item,sceneId,{...itemFrame(item,sceneId),[field]:value});
      else item[field] = value;
    });
  }
  if (focus) diagram.querySelector('[data-'+type+'="'+CSS.escape(id)+'"]')?.focus({preventScroll:true});
}

labelEditor.addEventListener('blur',()=>finishInlineLabel());
labelEditor.addEventListener('keydown',event=>{
  if (event.key!=='Enter' && event.key!=='Escape') return;
  event.preventDefault();
  event.stopPropagation();
  finishInlineLabel({commit:event.key==='Enter',focus:true});
});

diagram.addEventListener('dblclick',event=>{
  const label = event.target.closest('[data-canvas-field]');
  if (!label) return;
  const item = label.closest(itemSelector);
  if (item) {
    const type = item.dataset.node ? 'node' : item.dataset.edge ? 'edge' : 'area';
    openInlineLabel(type,item.dataset[type],label,label.dataset.canvasField);
  }
});

diagram.addEventListener('keydown',event => {
  const item = event.target.closest(itemSelector);
  if (presenting || !item) return;
  const type = item.dataset.node ? 'node' : item.dataset.edge ? 'edge' : 'area';
  const id = item.dataset[type];
  if (event.key==='F2' && tool==='select') {
    event.preventDefault();
    openInlineLabel(type,id,item.querySelector('.scene-text-variant:not(.scene-text-hidden) [data-canvas-field="title"], [data-canvas-field="title"]:not(.scene-text-variant *)') ?? item);
    return;
  }
  const arrows = {ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
  if (type==='node' && tool==='select' && Object.hasOwn(arrows,event.key)) {
    event.preventDefault();
    event.stopPropagation();
    const component = project.nodes.find(item=>item.id===id);
    const [dx,dy] = arrows[event.key];
    const step = event.shiftKey ? 10 : 1;
    stopSequence();
    edit(()=>{
      component.x += dx*step;
      component.y += dy*step;
      selection = {type:'node',id:component.id};
    });
    return;
  }
  if (!['Enter',' '].includes(event.key)) return;
  event.preventDefault();
  event.stopPropagation();
  if (type==='node' && isConnectionTool()) addEdge(id);
  else selectItem(type,id);
});

palette.addEventListener('click',event => {
  const button = event.target.closest('[data-component]');
  if (button) addNode(button.dataset.component);
});

palette.addEventListener('dragstart',event => {
  const button = event.target.closest('[data-component]');
  if (!button) return;
  event.dataTransfer.setData('application/x-relay-component',button.dataset.component);
  event.dataTransfer.effectAllowed = 'copy';
});

diagram.addEventListener('dragover',event => {
  if (event.dataTransfer.types.includes('application/x-relay-component')) {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  }
});
diagram.addEventListener('drop',event => {
  const type = event.dataTransfer.getData('application/x-relay-component');
  if (!Object.hasOwn(components,type)) return;
  event.preventDefault();
  addNode(type,toWorld(event));
});

$('layers').addEventListener('click',event => {
  const button = event.target.closest('[data-layer]');
  if (!button) return;
  if (button.dataset.layer==='node' && isConnectionTool()) {
    const needed = project.nodes.find(node=>node.id===button.dataset.id).reveal;
    if (!sceneContents(project,sceneId).byId.has(button.dataset.id)) {
      // Retain the source while moving to a scene containing the selected destination.
      const source = connectFrom;
      goToScene(needed);
      connectFrom = source;
    }
    addEdge(button.dataset.id);
  } else selectItem(button.dataset.layer,button.dataset.id);
});

sceneList.addEventListener('click',event => {
  const remove = event.target.closest('[data-delete-scene]');
  if (remove) {
    removeScene(remove.dataset.deleteScene);
    sceneList.querySelector('[aria-current="step"]')?.focus({ preventScroll:true });
    return;
  }
  const chosen = event.target.closest('[data-scene]');
  if (chosen) {
    stopSequence();
    goToScene(chosen.dataset.scene,{ inspect:true });
    sceneList.querySelector('[aria-current="step"]')?.focus({ preventScroll:true });
  } else if (event.target.closest('#add-scene') && !presenting) {
    if (project.scenes.length >= LIMITS.scenes) { showToast('This project already has '+LIMITS.scenes+' scenes.'); return; }
    stopSequence();
    edit(() => {
      sceneId = freshId();
      project.scenes.push({ id:sceneId,title:'Scene '+(project.scenes.length+1),duration:4 });
      selection = null;
    });
    inspector.querySelector('[data-field="title"]').select();
  }
});

function updateText(target) {
  const isProject = target === $('project-title');
  const field = isProject ? 'title' : target.dataset.field;
  if (!['title','detail','note'].includes(field)) return;
  const item = isProject ? project : getSelected();
  if (!item) return;
  const next = target.value.trim();
  if (field==='title' && (isProject || selection?.type!=='edge') && !next) return;
  if (next===item[field]) return;
  if (textEdit !== target) {
    remember();
    textEdit = target;
  }
  if (field==='note' && !next) delete item.note;
  else item[field] = next;
  persist();
  render(true);
}

function updateFrameText(target) {
  const item = getSelected();
  const field = target.dataset.frameField;
  if (!item || !['title','detail'].includes(field) || target.disabled) return;
  const frame = {...itemFrame(item,sceneId)};
  const value = target.value.trim() || undefined;
  if (frame[field]===value) return;
  if (textEdit!==target) {
    remember();
    textEdit = target;
  }
  if (value===undefined) delete frame[field];
  else frame[field] = value;
  stopSequence();
  setItemFrame(item,sceneId,frame);
  inspector.querySelector('.frame-reset').hidden = !Object.keys(frame).length;
  persist();
  render(true);
}

function commitFrameProperty(target) {
  const item = getSelected();
  const field = target.dataset.frameField ?? target.dataset.frameHide;
  if (target.dataset.frameField && ['title','detail'].includes(field)) return updateFrameText(target);
  const frame = {...itemFrame(item,sceneId)};
  const raw = target.value.trim();
  let value;
  if (target.dataset.frameHide) value = target.checked ? '' : undefined;
  else if (field==='state') {
    delete frame.highlight;
    value = raw==='auto' ? undefined : raw;
  }
  else if (field==='active') value = raw==='auto' ? undefined : raw==='true';
  else if (field==='delay') value = raw === '' ? undefined : clamp(Math.round(Number(raw)*10)/10,0,FLOW_DELAY_LIMIT);
  else value = raw || undefined;
  if (field!=='state' && frame[field]===value) return;
  if (value===undefined) delete frame[field];
  else frame[field] = value;
  stopSequence();
  edit(()=>setItemFrame(item,sceneId,frame));
  const attribute = target.dataset.frameHide ? 'data-frame-hide' : 'data-frame-field';
  inspector.querySelector('['+attribute+'="'+field+'"]')?.focus({preventScroll:true});
}

function commitProperty(target) {
  const field = target.dataset.field;
  if ((target.dataset.frameField || target.dataset.frameHide) && ['node','edge'].includes(selection?.type)) return commitFrameProperty(target);
  if (target.dataset.sceneFocus && !selection) {
    const node = project.nodes.find(item=>item.id===target.dataset.sceneFocus);
    if (!node) return;
    const frame = {...itemFrame(node,sceneId)};
    delete frame.highlight;
    if (target.value==='auto') delete frame.state;
    else frame.state = target.value;
    stopSequence();
    edit(()=>setItemFrame(node,sceneId,frame));
    inspector.querySelector('[data-scene-focus="'+CSS.escape(node.id)+'"]')?.focus({preventScroll:true});
    return;
  }
  if (target.dataset.areaMember && selection?.type==='area') {
    const area = getSelected();
    const id = target.dataset.areaMember;
    const list = target.closest('.area-members');
    const scroll = list.scrollTop;
    edit(()=>{
      if (target.checked) {
        if (!area.members.includes(id)) area.members.push(id);
      } else forgetAreaMember(area,id);
    });
    const nextList = inspector.querySelector('.area-members');
    if (nextList) {
      nextList.scrollTop = scroll;
      nextList.querySelector('[data-area-member="'+CSS.escape(id)+'"]')?.focus({preventScroll:true});
    }
    return;
  }
  if (!field) return;
  if (['title','detail','note'].includes(field)) {
    updateText(target);
    target.value = getSelected()[field] ?? '';
    return;
  }
  const selected = getSelected();
  if (!selected) return;
  const request = selection?.type==='edge' && field==='route' && selected.kind==='response' ?
    pairResponses(project.edges).get(selected.id) : null;
  const item = request ?? selected;
  const value = target.value;
  const next = target.type==='number' ?
    clamp(value==='' ? item[field] : Math.round(Number(value)),Number(target.min),Number(target.max)) : value;
  target.value = next;
  if (next===item[field]) return;
  remember();
  item[field] = next;
  if (field==='duration') { sceneRemaining = undefined; scheduleScene(); }
  if (field==='kind') {
    renderInspector();
    inspector.querySelector('[data-field="kind"]')?.focus({preventScroll:true});
  }
  if (field==='type') {
    inspector.querySelector('.selected-icon').innerHTML = icon(next);
    inspector.querySelector('.selected-meta small').textContent = components[next].name;
  }
  persist();
  render(true);
}

inspector.addEventListener('change',event=>commitProperty(event.target));

inspector.addEventListener('click',event => {
  const swatch = event.target.closest('[data-color]');
  const action = event.target.closest('[data-inspect-action]')?.dataset.inspectAction;
  const item = getSelected();
  if (swatch && ['node','area'].includes(selection?.type) && swatch.dataset.color!==item.color) {
    edit(() => { item.color = swatch.dataset.color; });
  }
  if (action==='connect' && selection?.type==='node') setTool('connect',item.id);
  if (action==='delete') removeItem();
  if (action==='clear-frame' && ['node','edge'].includes(selection?.type)) {
    stopSequence();
    edit(()=>setItemFrame(item,sceneId,{}));
  }
  if (action==='duplicate') duplicateNode();
  if (action==='make-two-way' && selection?.type==='edge') {
    const [from,to] = item.kind==='response' ? [item.to,item.from] : [item.from,item.to];
    connectTwoWay(from,to,item);
  }
  if (action==='other-direction' && selection?.type==='edge') {
    const peer = pairResponses(project.edges).get(item.id);
    if (peer) selectItem('edge',peer.id);
  }
  if (action==='reverse' && selection?.type==='edge') {
    edit(() => { [item.from,item.to] = [item.to,item.from]; });
  }
});

for (const fieldHost of [inspector,$('project-title')]) {
  fieldHost.addEventListener('input',event => {
    if (event.target.dataset.frameField) updateFrameText(event.target);
    else updateText(event.target);
  });
  fieldHost.addEventListener('focusout',event => {
    const target = event.target;
    if (target===$('project-title')) target.value = project.title;
    else if (['title','detail'].includes(target.dataset.frameField)) target.value = itemFrame(getSelected(),sceneId)[target.dataset.frameField] ?? '';
    else if (['title','detail','note'].includes(target.dataset.field)) {
      target.value = getSelected()?.[target.dataset.field] ?? '';
    }
    if (target===textEdit) textEdit = null;
  });
  fieldHost.addEventListener('keydown',event => {
    if (event.key==='Enter' && event.target.matches('input:not([type=checkbox])')) {
      event.preventDefault();
      if (fieldHost===inspector) commitProperty(event.target);
      else updateText(event.target);
      event.target.blur();
    }
  });
}

for (const element of document.querySelectorAll('[data-tool]')) {
  element.addEventListener('click',() => setTool(element.dataset.tool));
}
for (const button of document.querySelectorAll('[data-zoom]')) {
  button.addEventListener('click',() => {
    if (button.dataset.zoom==='fit') fitDiagram();
    if (button.dataset.zoom==='reset') { camera = { x:W/2,y:H/2,zoom:1 }; renderDiagram({reuse:true}); }
    if (button.dataset.zoom==='in') zoomBy(1.2);
    if (button.dataset.zoom==='out') zoomBy(1/1.2);
  });
}
$('grid-toggle').addEventListener('click',() => { grid = !grid; renderDiagram(); });
$('undo').addEventListener('click',() => history('undo'));
$('redo').addEventListener('click',() => history('redo'));
$('replay').addEventListener('click',replay);
$('play').addEventListener('click',togglePlayback);
$('present').addEventListener('click',togglePresentation);

function togglePresentation() {
  finishInlineLabel();
  stopSequence();
  presenting = !presenting;
  document.body.classList.toggle('presenting',presenting);
  $('project-title').readOnly = presenting;
  $('present').innerHTML = icon(presenting ? 'x' : 'play') + (presenting ? 'Exit' : 'Present');
  $('project-menu-button').disabled = presenting;
  setTool('select');
  if (presenting) {
    previousScene = sceneId;
    fitDiagram(false);
    goToScene(project.scenes[0].id,{ animate:false });
  } else {
    goToScene(previousScene,{ animate:false });
  }
}

function changeScene(shift) {
  const index = project.scenes.findIndex(item=>item.id===sceneId);
  const next = project.scenes[index+shift];
  if (next) {
    stopSequence();
    goToScene(next.id,{ inspect:true });
  }
}

document.addEventListener('keydown',event => {
  if (dialog.open || event.target.matches('input, textarea, select, [contenteditable="true"]')) return;
  const key = event.key.toLowerCase();
  if (key==='escape') {
    closeMenus();
    if (presenting) togglePresentation();
    else if (tool!=='select') setTool('select');
    else { selection = null; render(); }
    return;
  }
  if ((event.metaKey || event.ctrlKey) && !presenting) {
    if (key==='z' || key==='y') {
      event.preventDefault();
      history(event.shiftKey || key==='y' ? 'redo' : 'undo');
    }
    if (key==='d' && selection?.type==='node') { event.preventDefault(); duplicateNode(); }
    return;
  }
  if (key===' ' && !event.target.closest('button')) {
    event.preventDefault();
    togglePlayback();
  }
  if (key==='r') replay();
  if (key==='arrowleft' || key==='arrowright') {
    event.preventDefault();
    changeScene(key==='arrowleft' ? -1 : 1);
  }
  if (presenting) return;
  if (key==='delete' || key==='backspace') {
    if (selection) { event.preventDefault(); removeItem(); }
  }
  if (key==='v') setTool('select');
  if (key==='h') setTool('pan');
  if (key==='c') setTool(event.shiftKey ? 'two-way' : 'connect');
  if (key==='a') setTool('area');
  if (key==='g') { grid = !grid; renderDiagram(); }
});

const menus = [[$('project-menu-button'),$('project-menu')],[$('export-button'),$('export-menu')]];
function closeMenus() {
  for (const [button,menu] of menus) {
    menu.hidden = true;
    button.setAttribute('aria-expanded','false');
  }
}
for (const [button,menu] of menus) {
  button.addEventListener('click',() => {
    const closed = menu.hidden;
    closeMenus();
    menu.hidden = !closed;
    button.setAttribute('aria-expanded',String(closed));
    if (closed) menu.querySelector('button')?.focus();
  });
}
document.addEventListener('click',event => {
  if (!event.target.closest('.project-menu-wrap,.export-wrap')) closeMenus();
});

function ask(title,text,confirmLabel,callback) {
  dialog.innerHTML = '<h2>' + esc(title) + '</h2><p>' + esc(text) + '</p><form method="dialog">' +
    '<div class="dialog-actions"><button class="button secondary" value="cancel" autofocus>Cancel</button>' +
    '<button class="button primary" value="confirm">' + esc(confirmLabel) + '</button></div></form>';
  dialog.returnValue = '';
  dialog.addEventListener('close',() => { if (dialog.returnValue==='confirm') callback(); },{once:true});
  dialog.showModal();
}

$('help').addEventListener('click',() => {
  const shortcuts = [
    ['Select, pan, connect, draw area','V · H · C · A'],['Two-way connection','Shift+C'],['Toggle grid','G'],['Play or pause','Space'],
    ['Replay storyboard','R'],['Previous / next scene','← · →'],['Undo / redo','Ctrl/⌘ Z · Shift Z'],
    ['Duplicate component','Ctrl/⌘ D'],['Delete selection','Del'],['Exit tool or present mode','Esc'],
    ['Edit the focused label','F2'],['Nudge the focused component','Arrow keys'],
  ];
  dialog.innerHTML = '<h2>Keyboard shortcuts</h2><dl class="shortcut-list">' +
    shortcuts.map(([label,keys])=>'<dt>'+label+'</dt><dd><kbd>'+keys+'</kbd></dd>').join('') +
    '</dl><form method="dialog" class="dialog-actions"><button class="button primary">Done</button></form>';
  dialog.showModal();
});

function loadIntoStudio(next) {
  stopSequence();
  edit(() => {
    project = next;
    sceneId = next.scenes.at(-1).id;
    selection = null;
    camera = { x:W/2,y:H/2,zoom:1 };
    connectFrom = null;
  });
  setTool('select');
  if (next.nodes.length || next.areas.length) fitDiagram(false);
}

$('project-menu').addEventListener('click',event => {
  const action = event.target.closest('[data-action]')?.dataset.action;
  if (!action) return;
  closeMenus();
  if (action==='import') { $('import-file').click(); return; }
  if (action==='new') {
    ask('New diagram','This replaces the current diagram. You can bring it back with Undo during this session.','Create diagram',() => {
      loadIntoStudio({ version:1,title:'Untitled diagram',scenes:[{id:freshId(),title:'First scene',duration:4}],nodes:[],edges:[],areas:[] });
      $('project-title').select();
    });
  }
  if (action==='example') {
    ask('Load the example?','This replaces the current diagram. You can bring it back with Undo during this session.','Load example', () => loadIntoStudio(exampleProject()));
  }
});

$('import-file').addEventListener('change',async event => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file || presenting) return;
  try {
    if (file.size>2_000_000) throw new Error('Project file exceeds 2 MB.');
    const next = readDiagramFile(await file.text());
    ask('Import diagram?','This replaces the current diagram. You can bring it back with Undo during this session.','Import diagram',() => {
      loadIntoStudio(next);
      showToast('Project imported');
    });
  } catch (error) {
    showToast(error instanceof SyntaxError ? 'That file is not valid JSON.' : error.message);
  }
});

function saveDownload(blob,extension) {
  const name = project.title.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'') || 'relay-diagram';
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name + '.' + extension;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),5000);
}

async function exportProject(format) {
  if (format==='relay') {
    saveDownload(new Blob([writeDiagramSource(project)],{type:'application/json'}),'relay.json');
    return;
  }
  if (format==='json') {
    saveDownload(new Blob([JSON.stringify(project,null,2)],{type:'application/json'}),'json');
    return;
  }
  if (format==='html') {
    saveDownload(new Blob([exportedHTML(project,{ grid })],{type:'text/html;charset=utf-8'}),'html');
    return;
  }
  const svg = new Blob([exportedSVG(project,sceneId,{ grid })],{type:'image/svg+xml;charset=utf-8'});
  if (format==='svg') { saveDownload(svg,'svg'); return; }
  const image = new Image();
  const source = URL.createObjectURL(svg);
  try {
    image.src = source;
    await image.decode();
    const canvas = document.createElement('canvas');
    const scale = Math.min(2,4000/Math.max(image.naturalWidth,image.naturalHeight));
    canvas.width = Math.ceil(image.naturalWidth*scale);
    canvas.height = Math.ceil(image.naturalHeight*scale);
    canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
    const blob = await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
    if (!blob) throw new Error('Could not create the PNG.');
    saveDownload(blob,'png');
  } finally { URL.revokeObjectURL(source); }
}

$('export-menu').addEventListener('click',async event => {
  const format = event.target.closest('[data-export]')?.dataset.export;
  if (!format) return;
  closeMenus();
  try {
    await exportProject(format);
    showToast((format==='relay' ? 'Relay source' : format.toUpperCase()) + ' downloaded');
  } catch {
    showToast('Export failed. Please try again.');
  }
});

new ResizeObserver(()=>renderDiagram({reuse:true})).observe(diagram);
render();
if (diagramLoadFailed) showToast('This diagram could not be opened. Check the link and try again.');
if (diagramId || (!project.nodes.length && project.areas.length) || project.nodes.some(node=>node.x<0 || node.x>W || node.y<0 || node.y>H)) fitDiagram(false);
