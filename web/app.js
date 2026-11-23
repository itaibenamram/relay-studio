import {
  W, H, MIN_SCALE, MAX_SCALE, components, colors, flowColors, icon, esc, paletteArt, exampleProject,
  drawDiagram, visibleScene, enclosingBox, nodeBox, applyScene, selectionFrame, resizeComponent,
} from './diagram.js';

const $ = id => document.getElementById(id);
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
    project = { version:1, title:'Diagram unavailable', scenes:[{id:'empty',title:'Scene',duration:4}], nodes:[], edges:[] };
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
  if (selection?.type === 'node') return project.nodes.find(item => item.id === selection.id);
  if (selection?.type === 'edge') return project.edges.find(item => item.id === selection.id);
  return getScene();
}

function goToScene(id, { inspect = false, animate = true } = {}) {
  if (!project.scenes.some(item => item.id === id)) return;
  finishInlineLabel();
  sceneId = id;
  connectFrom = null;
  if (inspect && !presenting) selection = null;
  persist();
  render(false, { reuse:true, animate });
}

function render(keepInspector = false, diagramOptions) {
  $('project-name-top').textContent = project.title;
  if (document.activeElement !== $('project-title')) $('project-title').value = project.title;
  const nouns = (number,word) => number + ' ' + word + (number === 1 ? '' : 's');
  $('project-summary').textContent = [
    nouns(project.nodes.length, 'component'), nouns(project.edges.length, 'connection'), nouns(project.scenes.length, 'scene'),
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
  if (reuse) {
    applyScene(diagram,project.scenes.findIndex(item=>item.id===sceneId),animate && !reducedMotion);
    for (const item of diagram.querySelectorAll('[data-node], [data-edge]')) {
      const id = item.dataset.node ?? item.dataset.edge;
      item.classList.toggle('is-selected', !presenting && (id===selection?.id || id===connectFrom));
    }
  } else {
    const focused = document.activeElement?.closest('#diagram [data-node], #diagram [data-edge]');
    diagram.classList.remove('instant-scene');
    diagram.innerHTML = drawDiagram(project, sceneId, {
      selection: presenting ? null : selection,
      grid, connectFrom, editor: true, box: viewBox, allStages:true,
    });
    if (focused) {
      const target = focused.dataset.node ? 'data-node' : 'data-edge';
      const id = focused.getAttribute(target);
      Array.from(diagram.querySelectorAll('[' + target + ']:not(.scene-hidden)')).find(item=>item.getAttribute(target)===id)?.focus({ preventScroll:true });
    }
  }
  const frameNode = !presenting && (tool==='select' && selection?.type==='node' ? getSelected() :
    tool==='connect' && project.nodes.find(node=>node.id===connectFrom));
  const overlay = $('selection-overlay');
  const onScene = frameNode && visibleScene(project,sceneId).byId.has(frameNode.id);
  overlay.innerHTML = onScene && width > 0 ? selectionFrame(frameNode,boxW/width) : '';
  diagram.setAttribute('aria-label', presenting ? 'Animated isometric diagram' : 'Editable isometric diagram');
  diagram.classList.toggle('connecting', tool==='connect' && !presenting);
  diagram.classList.toggle('panning', tool==='pan');
  updatePlayback();
  $('zoom-level').textContent = Math.round(camera.zoom*100) + '%';
  $('grid-toggle').setAttribute('aria-pressed', String(grid));
  $('view-status').textContent = presenting ? getScene().title : tool === 'connect' ?
    (connectFrom ? 'Select the destination' : 'Select the starting component') : tool === 'pan' ? 'Drag to pan' : getScene().title;
  const { nodes, edges } = visibleScene(project,sceneId);
  $('legend').hidden = !edges.some(edge => edge.motion === 'flow');
  $('legend').innerHTML = Object.entries(flowColors).filter(([kind]) =>
    edges.some(edge => edge.kind === kind && edge.motion === 'flow')).map(([kind,color]) =>
    '<span><i style="background:' + color + '"></i>' + kind[0].toUpperCase() + kind.slice(1) + '</span>').join('');
  $('empty-canvas').hidden = !!nodes.length;
  if (!nodes.length) {
    $('empty-canvas').innerHTML = presenting ? '<strong>This scene is empty</strong>' :
      '<strong>Add a component</strong><span>Drag one from the library or click to place it.</span>';
  }
}

function renderLayers() {
  $('layer-count').textContent = project.nodes.length + project.edges.length;
  const vis = visibleScene(project,sceneId);
  const nodeIds = new Set(vis.nodes.map(node => node.id));
  const edgeIds = new Set(vis.edges.map(edge => edge.id));
  const row = (item,type,name,symbol,tone,visible) => {
    const active = selection?.id === item.id && selection.type === type;
    return '<button class="layer' + (active ? ' selected' : '') + (visible ? '' : ' off-scene') +
      '" data-layer="' + type + '" data-id="' + esc(item.id) + '" aria-pressed="' + active +
      '"><span class="layer-icon" style="--layer-color:' + tone + '">' + icon(symbol) +
      '</span><span class="layer-name">' + esc(name) + '</span>' +
      (visible ? '' : '<span class="layer-indicator" title="Appears in a later scene">·</span>') + '</button>';
  };
  $('layers').innerHTML = [
    ...project.nodes.map(node => row(node,'node',node.title,node.type,colors[node.color].ink,nodeIds.has(node.id))),
    ...project.edges.map(edge => row(edge,'edge',edge.title || 'Connection','connect',flowColors[edge.kind],edgeIds.has(edge.id))),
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

function field(label, name, value, placeholder = '', max = 42) {
  return '<label>' + label + '<input class="pane-input" data-field="' + name + '" value="' + esc(value) +
    '" placeholder="' + placeholder + '" maxlength="' + max + '"></label>';
}

function choose(label,name,value,options) {
  return '<label>' + label + '<select aria-label="' + label + '" class="pane-input" data-field="' + name + '">' +
    options.map(([id,title]) => '<option value="' + esc(id) + '"' + (id===value ? ' selected' : '') + '>' +
      esc(title) + '</option>').join('') + '</select></label>';
}

function actions(options) {
  return '<div class="inspector-section"><div class="inspector-actions">' +
    options.map(([id,title,symbol]) => '<button class="button secondary' + (id==='delete' ? ' danger' : '') +
      '" data-inspect-action="' + id + '">' + icon(symbol) + esc(title) + '</button>').join('') + '</div></div>';
}

function inspectorCard(symbol,title,subtitle) {
  return '<div class="selected-card"><span class="selected-icon">' + icon(symbol) +
    '</span><span class="selected-meta"><strong>' + esc(title) + '</strong><small>' + esc(subtitle) + '</small></span></div>';
}

function renderInspector() {
  const item = getSelected();
  if (!item) {
    selection = null;
    renderInspector();
    return;
  }
  const revealOptions = project.scenes.map(scene => [scene.id,scene.title]);
  let details;
  if (selection?.type === 'node') {
    details = inspectorCard(item.type,item.title,components[item.type].name) + '<div class="properties">' +
      field('Label','title',item.title,'Component name',32) + field('Subtitle','detail',item.detail,'Optional subtitle',48) +
      choose('Component type','type',item.type,Object.entries(components).map(([id,type]) => [id,type.name])) +
      '<div class="field">Color<div class="swatches" aria-label="Component color">' +
      Object.entries(colors).map(([key,color]) => '<button class="swatch" style="--swatch:' + color.left + '" data-color="' +
        key + '" aria-label="' + color.label + '" title="' + color.label + '" aria-pressed="' + (item.color === key) + '"></button>').join('') + '</div></div>' +
      '<label>Scale (%)<input type="number" class="pane-input" data-field="size" min="' + MIN_SCALE + '" max="' +
        MAX_SCALE + '" value="' + item.size + '"><span class="field-hint">Drag a corner to resize.</span></label>' +
      choose('Appears in','reveal',item.reveal,revealOptions) + '</div>' +
      actions([['connect','Connect','connect'],['duplicate','Duplicate','copy'],['delete','Delete','trash']]);
  } else if (selection?.type === 'edge') {
    const from = project.nodes.find(node => node.id === item.from);
    const to = project.nodes.find(node => node.id === item.to);
    details = inspectorCard('connect',item.title || 'Connection',from.title + ' → ' + to.title) + '<div class="properties">' +
      field('Label','title',item.title,'Optional label',38) +
      choose('Signal','kind',item.kind,[['request','Request'],['event','Event'],['response','Response']]) +
      choose('Motion','motion',item.motion,[['flow','Moving packets'],['off','Still']]) +
      choose('Route','route',item.route,[['angled','Angled'],['straight','Straight']]) +
      choose('Appears in','reveal',item.reveal,revealOptions) + '</div>' +
      actions([['reverse','Reverse','connect'],['delete','Delete','trash']]);
  } else {
    const index = project.scenes.indexOf(item);
    details = inspectorCard('film',item.title,'Scene ' + (index+1) + ' of ' + project.scenes.length) + '<div class="properties">' +
      field('Scene title','title',item.title,'Scene name',32) +
      '<label>Duration (seconds)<input type="number" class="pane-input" data-field="duration" min="1" max="60" value="' + item.duration + '"></label>' +
      '</div><div class="inspector-section"><h3>Scene visibility</h3><p class="inspector-note">Set “Appears in” on a component or connection to reveal it in that scene.</p></div>' +
      (project.scenes.length > 1 ? '<div class="properties">' + actions([['delete','Delete scene','trash']]) + '</div>' : '');
  }
  inspector.innerHTML = details;
}

function updatePlayback() {
  if (playing) diagram.unpauseAnimations?.();
  else diagram.pauseAnimations?.();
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
  diagram.setCurrentTime?.(0);
  goToScene(project.scenes[0].id, { inspect: presenting });
  scheduleScene();
}

function setTool(name, from = null) {
  tool = name;
  connectFrom = from;
  for (const button of document.querySelectorAll('[data-tool]')) {
    button.setAttribute('aria-pressed',String(button.dataset.tool===tool));
  }
  renderDiagram();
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
  if (project.nodes.length >= 100) { showToast('This project already has 100 components.'); return; }
  const id = freshId();
  if (!point) {
    const obstacles = visibleScene(project,sceneId).nodes.map(node=>nodeBox(node,true));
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

function addEdge(id) {
  if (!connectFrom) {
    selection = { type:'node', id };
    setTool('connect',id);
    renderInspector();
    renderLayers();
    return;
  }
  if (connectFrom === id) {
    setTool('connect');
    return;
  }
  const existing = project.edges.find(edge => edge.from===connectFrom && edge.to===id);
  if (existing) {
    selectItem('edge', existing.id);
    setTool('select');
    showToast('These components are already connected.');
    return;
  }
  if (project.edges.length >= 200) { showToast('This project already has 200 connections.'); return; }
  const edgeId = freshId();
  edit(() => {
    project.edges.push({
      id:edgeId, from:connectFrom, to:id, title:'', kind:'request', motion:'flow', route:'angled', reveal:sceneId,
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
    for (const object of [...project.nodes,...project.edges]) {
      if (object.reveal===id) object.reveal=replacement.id;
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
      project.nodes = project.nodes.filter(node => node.id !== item.id);
      project.edges = project.edges.filter(edge => edge.from !== item.id && edge.to !== item.id);
    } else project.edges = project.edges.filter(edge => edge.id !== item.id);
    selection = null;
    connectFrom = null;
  });
}

function duplicateNode() {
  if (selection?.type !== 'node' || presenting) return;
  if (project.nodes.length >= 100) { showToast('This project already has 100 components.'); return; }
  const original = getSelected();
  edit(() => {
    const id = freshId();
    project.nodes.push({ ...original, id, x:original.x+42, y:original.y+55, reveal:sceneId });
    selection = { type:'node', id };
  });
}

function fitDiagram(useAll = true) {
  const nodes = useAll ? visibleScene(project,sceneId).nodes : project.nodes;
  if (!nodes.length) {
    camera = { x:W/2,y:H/2,zoom:1 };
  } else {
    const { x,y,width,height } = enclosingBox(nodes,70);
    const frame = diagram.getBoundingClientRect();
    const aspect = frame.width && frame.height ? frame.width/frame.height : W/H;
    const standardWidth = Math.max(W,H*aspect);
    const standardHeight = standardWidth/aspect;
    camera = {
      x:x+width/2,y:y+height/2,
      zoom:clamp(Math.min(standardWidth/width,standardHeight/height),.01,useAll ? 2.75 : 1.2),
    };
  }
  renderDiagram();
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
  renderDiagram();
}

diagram.addEventListener('pointerdown',event => {
  if (gesture || (event.button!==0 && event.button!==1)) return;
  const handle = event.target.closest('[data-resize-corner]');
  const nodeElement = event.target.closest('[data-node]');
  const edgeElement = event.target.closest('[data-edge]');
  const label = event.target.closest('[data-canvas-field]');
  const nodeId = nodeElement?.dataset.node ?? handle?.closest('[data-resize-node]')?.dataset.resizeNode;
  const panning = tool==='pan' || event.button===1 || event.altKey;
  if (presenting && !panning) return;
  if (!panning && tool==='connect') {
    if (nodeId) addEdge(nodeId);
    else setTool('connect');
    event.preventDefault();
    return;
  }
  if (!panning && edgeElement && !nodeId) {
    selectItem('edge',edgeElement.dataset.edge);
    return;
  }
  const node = nodeId && project.nodes.find(item=>item.id===nodeId);
  if (!panning && !node) {
    selection = null;
    render(false,{reuse:true});
    return;
  }
  if (!panning && label && event.pointerType==='mouse') {
    selectItem('node',node.id,{reveal:false});
    return;
  }
  const scale = viewBox.width/diagram.getBoundingClientRect().width;
  gesture = {
    id:event.pointerId, x:event.clientX, y:event.clientY, scale,
    camera:{...camera}, node:panning ? null : node, before:snapshot(), moved:false,
    corner:!panning && handle?.dataset.resizeCorner,
  };
  stopSequence();
  if (!panning) selectItem('node',node.id,{reveal:false});
  diagram.setPointerCapture(event.pointerId);
  event.preventDefault();
});

diagram.addEventListener('pointermove',event => {
  if (!gesture || gesture.id!==event.pointerId) return;
  const dx = event.clientX-gesture.x;
  const dy = event.clientY-gesture.y;
  if (!gesture.moved && Math.hypot(dx,dy) < 3) return;
  gesture.moved = true;
  diagram.classList.toggle('dragging',!gesture.corner);
  const { node, scale, before, corner } = gesture;
  if (node) {
    const original = before.project.nodes.find(item=>item.id===node.id);
    if (corner) {
      Object.assign(node,resizeComponent(original,corner,dx*scale,dy*scale));
      const input = inspector.querySelector('[data-field="size"]');
      if (input) input.value = node.size;
    } else {
      node.x = Math.round(original.x+dx*scale);
      node.y = Math.round(original.y+dy*scale);
    }
  } else {
    camera.x = gesture.camera.x-dx*scale;
    camera.y = gesture.camera.y-dy*scale;
  }
  renderDiagram();
});

function finishGesture(event, cancelled) {
  if (!gesture || gesture.id!==event.pointerId) return;
  if (gesture.moved && gesture.node) {
    if (cancelled) project = gesture.before.project;
    else {
      remember(gesture.before);
      persist();
    }
    render();
  } else if (cancelled) {
    camera = gesture.camera;
    renderDiagram();
  }
  gesture = null;
  diagram.classList.remove('dragging');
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
  inlineEdit = {item,field,type,id};
  labelEditor.maxLength = field==='detail' ? 48 : type==='node' ? 32 : 38;
  labelEditor.setAttribute('aria-label',field==='detail' ? 'Edit subtitle' : 'Edit label');
  labelEditor.value = item[field];
  labelEditor.style.width = width+'px';
  labelEditor.style.left = clamp(bounds.left-stage.left+bounds.width/2,width/2+10,stage.width-width/2-10)+'px';
  labelEditor.style.top = clamp(bounds.top-stage.top+bounds.height/2,27,stage.height-27)+'px';
  labelEditor.hidden = false;
  labelEditor.focus();
  labelEditor.select();
}

function finishInlineLabel({commit = true, focus = false} = {}) {
  if (!inlineEdit) return;
  const {item,field,type,id} = inlineEdit;
  inlineEdit = null;
  const value = labelEditor.value.trim();
  labelEditor.hidden = true;
  if (commit && value!==item[field] && (value || type==='edge' || field==='detail')) {
    edit(() => { item[field] = value; });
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
  const node = label.closest('[data-node]');
  const edge = label.closest('[data-edge]');
  if (node) openInlineLabel('node',node.dataset.node,label,label.dataset.canvasField);
  else if (edge) openInlineLabel('edge',edge.dataset.edge,label);
});

diagram.addEventListener('keydown',event => {
  const node = event.target.closest('[data-node]');
  const edge = event.target.closest('[data-edge]');
  if (presenting || !(node || edge)) return;
  if (event.key==='F2' && tool==='select') {
    event.preventDefault();
    const item = node ?? edge;
    const anchor = item.querySelector('[data-canvas-field="title"]') ?? item;
    openInlineLabel(node ? 'node' : 'edge',node?.dataset.node ?? edge.dataset.edge,anchor);
    return;
  }
  const arrows = {ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
  if (node && tool==='select' && Object.hasOwn(arrows,event.key)) {
    event.preventDefault();
    event.stopPropagation();
    const component = project.nodes.find(item=>item.id===node.dataset.node);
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
  if (node && tool==='connect') addEdge(node.dataset.node);
  else if (node) selectItem('node',node.dataset.node);
  else selectItem('edge',edge.dataset.edge);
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
  if (button.dataset.layer==='node' && tool==='connect') {
    const needed = project.nodes.find(node=>node.id===button.dataset.id).reveal;
    if (!visibleScene(project,sceneId).byId.has(button.dataset.id)) {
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
    if (project.scenes.length >= 24) { showToast('This project already has 24 scenes.'); return; }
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
  if (!['title','detail'].includes(field)) return;
  const item = isProject ? project : getSelected();
  if (!item) return;
  const next = target.value.trim();
  if (field==='title' && (isProject || selection?.type!=='edge') && !next) return;
  if (next===item[field]) return;
  if (textEdit !== target) {
    remember();
    textEdit = target;
  }
  item[field] = next;
  persist();
  render(true);
}

function commitProperty(target) {
  const field = target.dataset.field;
  if (!field) return;
  if (field==='title' || field==='detail') {
    updateText(target);
    target.value = getSelected()[field];
    return;
  }
  const item = getSelected();
  if (!item) return;
  const value = target.value;
  let next = value;
  if (field==='size') next = clamp(Math.round(Number(value)) || item.size,MIN_SCALE,MAX_SCALE);
  if (field==='duration') next = clamp(Math.round(Number(value)) || item.duration,1,60);
  target.value = next;
  if (next===item[field]) return;
  remember();
  item[field] = next;
  if (field==='duration') { sceneRemaining = undefined; scheduleScene(); }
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
  if (swatch && selection?.type==='node' && swatch.dataset.color!==item.color) {
    edit(() => { item.color = swatch.dataset.color; });
  }
  if (action==='connect' && selection?.type==='node') setTool('connect',item.id);
  if (action==='delete') removeItem();
  if (action==='duplicate') duplicateNode();
  if (action==='reverse' && selection?.type==='edge') {
    edit(() => { [item.from,item.to] = [item.to,item.from]; });
  }
});

for (const fieldHost of [inspector,$('project-title')]) {
  fieldHost.addEventListener('input',event => updateText(event.target));
  fieldHost.addEventListener('focusout',event => {
    const target = event.target;
    if (target===$('project-title')) target.value = project.title;
    else if (['title','detail'].includes(target.dataset.field)) {
      target.value = getSelected()?.[target.dataset.field] ?? target.value;
    }
    if (target===textEdit) textEdit = null;
  });
  fieldHost.addEventListener('keydown',event => {
    if (event.key==='Enter' && event.target.matches('input')) {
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
    if (button.dataset.zoom==='reset') { camera = { x:W/2,y:H/2,zoom:1 }; renderDiagram(); }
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
  if (key==='c') setTool('connect');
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
    ['Select, pan, connect','V · H · C'],['Toggle grid','G'],['Play or pause','Space'],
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
  if (next.nodes.length) fitDiagram(false);
}

$('project-menu').addEventListener('click',event => {
  const action = event.target.closest('[data-action]')?.dataset.action;
  if (!action) return;
  closeMenus();
  if (action==='import') { $('import-file').click(); return; }
  if (action==='new') {
    ask('New diagram','This replaces the current diagram. You can bring it back with Undo during this session.','Create diagram',() => {
      loadIntoStudio({ version:1,title:'Untitled diagram',scenes:[{id:freshId(),title:'First scene',duration:4}],nodes:[],edges:[] });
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
    const next = validateProject(JSON.parse(await file.text()));
    ask('Import diagram?','This replaces the current diagram. You can bring it back with Undo during this session.','Import diagram',() => {
      loadIntoStudio(next);
      showToast('Project imported');
    });
  } catch (error) {
    showToast(error instanceof SyntaxError ? 'That file is not valid project JSON.' : error.message);
  }
});

function validateProject(data) {
  if (!data || data.version!==1 || !Array.isArray(data.scenes) || !Array.isArray(data.nodes) ||
      !Array.isArray(data.edges) || !data.scenes.length || data.scenes.length>24 || data.nodes.length>100 || data.edges.length>200) {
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
  const scenes = data.scenes.map(item => ({ id:id(item?.id),title:text(item.title,32,'Scene'),duration:num(item.duration,1,60,4) }));
  const sceneIds = new Set(scenes.map(item=>item.id));
  const reveal = value => sceneIds.has(value) ? value : scenes[0].id;
  const nodes = data.nodes.map(item => {
    const type = Object.hasOwn(components,item?.type) ? item.type : 'server';
    return {
      id:id(item?.id), type, title:text(item.title,32,components[type].name), detail:text(item.detail,48),
      color:Object.hasOwn(colors,item.color) ? item.color : components[type].color,
      size:num(item.size,MIN_SCALE,MAX_SCALE,100),
      x:num(item.x,-50_000,50_000,W/2), y:num(item.y,-50_000,50_000,H/2), reveal:reveal(item.reveal),
    };
  });
  const nodeIds = new Set(nodes.map(node=>node.id));
  const edges = data.edges.map(item => {
    if (!nodeIds.has(item?.from) || !nodeIds.has(item?.to) || item.from===item.to) throw new Error('The project contains an invalid connection.');
    return {
      id:id(item.id), from:item.from, to:item.to, title:text(item.title,38),
      kind:Object.hasOwn(flowColors,item.kind) ? item.kind : 'request', motion:item.motion==='off' ? 'off' : 'flow',
      route:item.route==='straight' ? 'straight' : 'angled', reveal:reveal(item.reveal),
    };
  });
  return { version:1,title:text(data.title,75,'Untitled diagram'),scenes,nodes,edges };
}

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

function exportedSVG(id,box,animated) {
  const data = animated ? project : { ...project, edges:project.edges.map(edge=>({ ...edge,motion:'off' })) };
  const width = Math.max(360, Math.round(Math.min(2000,box.width)));
  const height = Math.max(1, Math.round(width*box.height/box.width));
  return '<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="' + esc(project.title) + '" width="' + width +
    '" height="' + height + '" viewBox="' + [box.x,box.y,box.width,box.height].join(' ') + '">' +
    drawDiagram(data,id,{ grid,box,allStages:animated }) + '</svg>';
}

function exportedHTML() {
  const box = enclosingBox(project.nodes,70);
  const scenes = esc(JSON.stringify(project.scenes.map(({title,duration})=>({title,duration}))));
  return '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>' + esc(project.title) + '</title><style>' +
    '*{box-sizing:border-box}body{margin:0;background:#faf7fb;color:#282039;font:15px system-ui,sans-serif}' +
    'main{margin:auto;max-width:1300px;padding:clamp(12px,4vw,35px)}h1{margin:0 0 .65em;letter-spacing:-.03em}' +
    '#frame{height:min(73vh,800px);display:grid;place-items:center;border:1px solid #e9dfee;border-radius:14px;overflow:hidden;background:#f8f4fb}' +
    '#frame svg{width:100%;height:100%;display:block}nav{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:12px 0}' +
    'button{cursor:pointer;font:inherit;border:1px solid #e0d6ef;border-radius:7px;background:white;color:#524269;padding:6px 10px}' +
    'button[aria-current]{background:#6c4cd7;color:white}button:disabled{opacity:.5}#steps{display:flex;flex-wrap:wrap;gap:6px}' +
    '</style><main><h1>' + esc(project.title) + '</h1><div id="frame" data-scenes="' + scenes + '">' +
    exportedSVG(project.scenes[0].id,box,true) + '</div><nav aria-label="Playback">' +
    '<button id="previous">Previous</button><button id="toggle">Play</button><button id="next">Next</button>' +
    '<button id="restart">Replay</button><span id="steps"></span></nav></main>' +
    '<script>' + applyScene.toString() + ';const stage=document.querySelector("#frame"),svg=stage.querySelector("svg"),' +
    'scenes=JSON.parse(stage.dataset.scenes),prev=document.querySelector("#previous"),next=document.querySelector("#next"),toggle=document.querySelector("#toggle");' +
    'let index=0,running=false,motion=!matchMedia("(prefers-reduced-motion: reduce)").matches,timer;' +
    'const buttons=scenes.map((scene,i)=>{const b=document.createElement("button");b.textContent=scene.title;' +
    'b.onclick=()=>move(i);document.querySelector("#steps").append(b);return b});' +
    'function update(){clearTimeout(timer);toggle.textContent=running?"Pause":"Play";' +
    'if(motion)svg.unpauseAnimations();else svg.pauseAnimations();' +
    'if(running)timer=setTimeout(()=>{if(index<scenes.length-1){index++;render()}else{running=false;update()}},scenes[index].duration*1000)}' +
    'function render(){applyScene(svg,index);buttons.forEach((b,i)=>i===index?b.setAttribute("aria-current","step"):b.removeAttribute("aria-current"));' +
    'prev.disabled=index===0;next.disabled=index===scenes.length-1;update()}' +
    'function move(i){if(i<0||i>=scenes.length)return;index=i;running=false;render()}' +
    'function play(){motion=!running;running=!running;update()}' +
    'prev.onclick=()=>move(index-1);next.onclick=()=>move(index+1);toggle.onclick=play;' +
    'document.querySelector("#restart").onclick=()=>{index=0;running=true;motion=true;svg.setCurrentTime(0);render()};' +
    'document.addEventListener("keydown",event=>{if(event.key==="ArrowRight")move(index+1);' +
    'if(event.key==="ArrowLeft")move(index-1);if(event.key===" "&&!event.target.matches("button")){event.preventDefault();play()}});render();</script></html>';
}

async function exportProject(format) {
  if (format==='json') {
    saveDownload(new Blob([JSON.stringify(project,null,2)],{type:'application/json'}),'json');
    return;
  }
  if (format==='html') {
    saveDownload(new Blob([exportedHTML()],{type:'text/html;charset=utf-8'}),'html');
    return;
  }
  const box = enclosingBox(visibleScene(project,sceneId).nodes);
  const svg = new Blob([exportedSVG(sceneId,box,false)],{type:'image/svg+xml;charset=utf-8'});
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
    showToast(format.toUpperCase() + ' downloaded');
  } catch {
    showToast('Export failed. Please try again.');
  }
});

new ResizeObserver(()=>renderDiagram()).observe(diagram);
render();
if (diagramLoadFailed) showToast('This diagram could not be opened. Check the link and try again.');
if (diagramId || project.nodes.some(node=>node.x<0 || node.x>W || node.y<0 || node.y>H)) fitDiagram(false);
