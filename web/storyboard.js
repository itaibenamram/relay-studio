export const SCENE_NOTE_LIMIT = 180;
export const FLOW_DELAY_LIMIT = 12;

const frameFields = {
  node:{ title:32, detail:48, highlight:'boolean' },
  edge:{ title:38, active:'boolean', delay:'delay' },
};

// Frames are local overrides. Missing fields always inherit the item's base values.
export function normalizeFrames(raw,type,sceneIds) {
  const frames = [];
  if (!raw || typeof raw!=='object' || Array.isArray(raw)) return {};
  for (const sceneId of sceneIds) {
    const frame = Object.hasOwn(raw,sceneId) ? raw[sceneId] : null;
    if (!frame || typeof frame!=='object') continue;
    const result = {};
    for (const [key,rule] of Object.entries(frameFields[type])) {
      const value = frame[key];
      if (typeof rule==='number' && typeof value==='string' && (key!=='title' || type==='edge' || value.trim())) {
        result[key] = value.trim().slice(0,rule);
      } else if (rule==='boolean' && typeof value==='boolean') {
        result[key] = value;
      } else if (rule==='delay' && Number.isFinite(value)) {
        result[key] = Math.max(0,Math.min(FLOW_DELAY_LIMIT,Math.round(value*10)/10));
      }
    }
    if (Object.keys(result).length) frames.push([sceneId,result]);
  }
  return frames.length ? {frames:Object.fromEntries(frames)} : {};
}

export function itemFrame(item,sceneId) {
  return item?.frames && Object.hasOwn(item.frames,sceneId) ? item.frames[sceneId] : {};
}

export function setItemFrame(item,sceneId,frame) {
  const frames = { ...item.frames };
  if (Object.keys(frame).length) Object.defineProperty(frames,sceneId,{value:frame,enumerable:true,configurable:true});
  else delete frames[sceneId];
  if (Object.keys(frames).length) item.frames = frames;
  else delete item.frames;
}

export function longestText(item,field) {
  return Object.values(item.frames ?? {}).reduce((longest,frame)=>{
    const value = frame[field];
    return value && Array.from(value).length>Array.from(longest).length ? value : longest;
  },item[field] ?? '');
}

export function scenePresentation(project,reveal) {
  const nodes = new Map(project.nodes.map(node=>[node.id,node]));
  const edgeStep = edge => Math.max(reveal(edge),reveal(nodes.get(edge.from)),reveal(nodes.get(edge.to)));
  const nodeFrames = new Map(project.nodes.map(node=>[node.id,[]]));
  const edgeFrames = new Map(project.edges.map(edge=>[edge.id,[]]));
  project.scenes.forEach((scene,step)=>{
    const visibleEdges = project.edges.filter(edge=>edgeStep(edge)<=step);
    const focused = new Set(project.nodes.filter(node=>reveal(node)<=step && itemFrame(node,scene.id).highlight).map(node=>node.id));
    const calledOut = visibleEdges.filter(edge=>itemFrame(edge,scene.id).active===true);
    for (const edge of calledOut) {
      focused.add(edge.from);
      focused.add(edge.to);
    }
    const hasFocus = focused.size>0;
    const newEdges = visibleEdges.filter(edge=>edgeStep(edge)===step);
    const automatic = hasFocus ? visibleEdges.filter(edge=>{
      const from = focused.has(edge.from), to = focused.has(edge.to);
      return (from && to) || (edgeStep(edge)===step && (from || to));
    }) : (newEdges.length ? newEdges : visibleEdges);
    const animate = new Set(calledOut.length ? calledOut : automatic);
    for (const node of project.nodes) {
      nodeFrames.get(node.id).push({ ...itemFrame(node,scene.id), emphasis:hasFocus ? focused.has(node.id) ? 2 : 1 : 0 });
    }
    for (const edge of project.edges) {
      const frame = itemFrame(edge,scene.id);
      const active = edgeStep(edge)<=step && (frame.active ?? animate.has(edge));
      edgeFrames.get(edge.id).push({
        ...frame, emphasis:active && hasFocus ? 2 : hasFocus ? 1 : 0,
        flow:active && edge.motion==='flow' ? frame.delay ?? 0 : null,
      });
    }
  });
  return {nodes:nodeFrames,edges:edgeFrames,edgeStep};
}

// This function is also embedded in the standalone HTML player.
export function applyScene(svg,step,animate = true,restart = false) {
  svg.classList.toggle('instant-scene',!animate);
  const changed = svg.dataset.playbackStep!==String(step);
  svg.dataset.playbackStep = step;
  for (const item of svg.querySelectorAll('[data-reveal-step]')) {
    const hidden = Number(item.dataset.revealStep)>step;
    item.classList.toggle('scene-hidden',hidden);
    if (hidden) item.setAttribute('aria-hidden','true');
    else item.removeAttribute('aria-hidden');
    if (item.hasAttribute('tabindex')) item.setAttribute('tabindex',hidden ? '-1' : '0');
    const emphasis = Number(item.dataset.emphasis?.[step]);
    item.classList.toggle('scene-focused',emphasis===2);
    item.classList.toggle('scene-muted',emphasis===1);
    for (const variant of item.querySelectorAll('[data-text-steps]')) {
      const visible = variant.dataset.textSteps.split(' ').includes(String(step));
      variant.classList.toggle('scene-text-hidden',!visible);
      variant.setAttribute('aria-hidden',String(!visible));
      if (visible && item.hasAttribute('aria-label')) item.setAttribute('aria-label',variant.dataset.textName);
    }
    if (!item.hasAttribute('data-flow-steps')) continue;
    const packet = item.querySelector('.edge-packet');
    const delay = item.dataset.flowSteps.split(',')[step] ?? '';
    if (delay===packet.dataset.delay && !restart && (!changed || delay==='' || Number(delay)===0)) continue;
    // Replacing only the packet cancels scheduled starts from the prior scene.
    const next = packet.cloneNode(true);
    next.dataset.delay = delay;
    next.classList.toggle('packet-hidden',delay==='');
    packet.replaceWith(next);
    if (delay!=='') {
      for (const animation of next.querySelectorAll('animateMotion,animate')) animation.beginElementAt?.(Number(delay));
    }
  }
}
