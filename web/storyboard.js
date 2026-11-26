export const SCENE_NOTE_LIMIT = 180;
export const FLOW_DELAY_LIMIT = 12;

const nodeStates = ['highlighted','active','inactive'];

const frameFields = {
  node:{ title:32, detail:48, highlight:'boolean', state:'node-state' },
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
      } else if (rule==='node-state' && nodeStates.includes(value)) {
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

export function componentState(frame) {
  return frame.state ?? (frame.highlight ? 'highlighted' : 'auto');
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
    const states = new Map(project.nodes.map(node=>[node.id,componentState(itemFrame(node,scene.id))]));
    const hasFocus = project.nodes.some(node=>reveal(node)<=step &&
      ['highlighted','active'].includes(states.get(node.id)));
    for (const edge of project.edges) {
      const frame = itemFrame(edge,scene.id);
      const from = states.get(edge.from);
      const to = states.get(edge.to);
      const connectsFocus = [from,to].some(state=>state==='highlighted' || state==='active');
      const active = edgeStep(edge)<=step && from!=='inactive' && to!=='inactive' &&
        (frame.active ?? (!hasFocus || connectsFocus));
      edgeFrames.get(edge.id).push({
        ...frame, emphasis:active ? hasFocus ? 2 : 0 : 1,
        flow:active && edge.motion==='flow' ? frame.delay ?? 0 : null,
      });
    }
    for (const node of project.nodes) {
      const state = states.get(node.id);
      const emphasis = state==='highlighted' ? 2 : state==='inactive' ? 1 : 0;
      nodeFrames.get(node.id).push({...itemFrame(node,scene.id),emphasis});
    }
  });
  return {nodes:nodeFrames,edges:edgeFrames,edgeStep};
}

export function packetTravel(distance) {
  return Math.round(Math.max(.78,Math.min(3.4,distance/120))*100)/100;
}

// Both directions use the same clock. Response delay adds dwell after the request arrives.
export function exchangeCue(ownDelay,peerDelay,trip,isResponse) {
  if (ownDelay===null || peerDelay===null) return '';
  const [requestDelay,responseDelay] = isResponse ? [peerDelay,ownDelay] : [ownDelay,peerDelay];
  const wait = .18+responseDelay;
  const start = isResponse ? requestDelay+trip+wait : requestDelay;
  return [start,trip,2*trip+wait+.24].map(value=>value.toFixed(2)).join(',');
}

// This function is also embedded in the standalone HTML player.
export function applyScene(svg,step,animate = true,restart = false) {
  svg.classList.toggle('instant-scene',!animate);
  const now = svg.getCurrentTime?.() ?? 0;
  for (const item of svg.querySelectorAll('[data-reveal-step]')) {
    const hidden = Number(item.dataset.revealStep)>step;
    item.classList.toggle('scene-hidden',hidden);
    if (hidden) item.setAttribute('aria-hidden','true');
    else item.removeAttribute('aria-hidden');
    if (item.hasAttribute('tabindex')) item.setAttribute('tabindex',hidden ? '-1' : '0');
    const emphasis = hidden ? 0 : Number(item.dataset.emphasis?.[step]);
    item.classList.toggle('scene-focused',emphasis===2);
    item.classList.toggle('scene-muted',emphasis===1);
    for (const variant of item.querySelectorAll('[data-text-steps]')) {
      const visible = variant.dataset.textSteps.split(' ').includes(String(step));
      variant.classList.toggle('scene-text-hidden',!visible);
      variant.setAttribute('aria-hidden',String(!visible));
      if (visible && item.hasAttribute('aria-label')) item.setAttribute('aria-label',variant.dataset.textName);
    }
    if (item.hasAttribute('data-peer-reveal')) {
      item.classList.toggle('edge-peer-visible',Number(item.dataset.peerReveal)<=step);
    }
    if (!item.hasAttribute('data-flow-steps')) continue;
    const traffic = item.querySelector('.edge-traffic');
    const delay = item.dataset.flowSteps.split(',')[step] ?? '';
    const exchange = item.dataset.exchangeSteps?.split(';')[step] ?? '';
    const [exchangeStart,trip,period] = exchange.split(',').map(Number);
    const previous = traffic.dataset.delay;
    const alreadyMoving = previous!==undefined && previous!=='' && Number(traffic.dataset.startsAt)<=now;
    const sameExchange = exchange===(traffic.dataset.exchange ?? '');
    if (!restart && sameExchange && (exchange || delay===previous || (delay==='0' && alreadyMoving))) {
      traffic.dataset.delay = delay;
      continue;
    }
    // Replace only the traffic group to cancel scheduled starts when a link goes quiet or is re-cued.
    const next = traffic.cloneNode(true);
    next.dataset.delay = delay;
    next.dataset.exchange = exchange;
    next.dataset.startsAt = String(now+(exchange ? exchangeStart : Number(delay)));
    next.classList.toggle('packet-hidden',delay==='');
    traffic.replaceWith(next);
    if (delay!=='') {
      let index = 0;
      for (const packet of next.querySelectorAll('.edge-packet')) {
        const secondary = index++ > 0;
        packet.classList?.toggle('packet-hidden',Boolean(exchange) && secondary);
        if (exchange && secondary) continue;
        const start = exchange ? exchangeStart : Number(delay)+Number(packet.dataset.offset);
        for (const animation of packet.querySelectorAll('animateMotion,animate')) {
          const defaults = animation.dataset?.defaultTiming;
          if (defaults) {
            const [duration,mode,times,sequence] = defaults.split('|');
            animation.setAttribute('dur',duration);
            animation.setAttribute('calcMode',mode);
            if (times) animation.setAttribute('keyTimes',times);
            else animation.removeAttribute('keyTimes');
            if (sequence) animation.setAttribute('values',sequence);
            else animation.removeAttribute('keyPoints');
          }
          if (exchange) {
            const fraction = trip/period;
            animation.setAttribute('dur',period+'s');
            animation.setAttribute('calcMode','linear');
            if (animation.localName==='animateMotion') {
              animation.setAttribute('keyPoints','0;1;1');
              animation.setAttribute('keyTimes','0;'+fraction+';1');
            } else {
              animation.setAttribute('values','0;1;1;0;0');
              animation.setAttribute('keyTimes',[0,fraction*.08,fraction*.89,fraction,1].join(';'));
            }
          }
          animation.beginElementAt?.(start);
        }
      }
    }
  }
}

// Embedded alongside applyScene in the standalone player.
export function setPlaybackMotion(svg,playing) {
  const moving = playing && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (moving) svg.unpauseAnimations?.();
  else svg.pauseAnimations?.();
}
