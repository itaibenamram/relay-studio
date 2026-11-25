import { longestText } from './storyboard.js';

const LABEL_HEIGHT = 22;
const CORNER_RADIUS = 12;
const LANE_SPACING = 32;
const MAX_LANE_SPREAD = 360;

const add = ([x,y],[u,v]) => [x+u,y+v];
const subtract = ([x,y],[u,v]) => [x-u,y-v];
const scale = ([x,y],factor) => [x*factor,y*factor];
const dot = ([x,y],[u,v]) => x*u+y*v;
const normal = ([x,y]) => [-y,x];
const length = ([x,y]) => Math.hypot(x,y);
const unit = vector => scale(vector,1/(length(vector) || 1));
const mix = (a,b,t) => add(scale(a,1-t),scale(b,t));
const point = pair => pair.map(value=>Number(value.toFixed(2))).join(' ');

function frame(node,box) {
  return {
    center:[node.x,(box.top+box.bottom+2*node.y)/4],
    radii:[(box.right-box.left)/2,(box.bottom-box.top)/2],
  };
}

// Intersect an offset ray with the component's silhouette envelope to spread the ports.
function port({center,radii},direction,lateral,offset) {
  const ray = direction.map((value,i)=>value/radii[i]);
  const shift = scale(lateral,offset).map((value,i)=>value/radii[i]);
  const a = dot(ray,ray);
  const b = dot(ray,shift);
  const t = (Math.sqrt(Math.max(0,b*b+a*(1-dot(shift,shift))))-b)/a;
  return add(add(center,scale(lateral,offset)),scale(direction,t+5));
}

function roundedTrack(points) {
  const start = points[0];
  const end = points.at(-1);
  const samples = [start];
  let path = 'M'+point(start);
  for (let i=1;i<points.length-1;i++) {
    const corner = points[i];
    const before = subtract(points[i-1],corner);
    const after = subtract(points[i+1],corner);
    const radius = Math.min(CORNER_RADIUS,length(before)*.37,length(after)*.37);
    const enter = add(corner,scale(unit(before),radius));
    const exit = add(corner,scale(unit(after),radius));
    path += 'L'+point(enter)+'Q'+point(corner)+' '+point(exit);
    samples.push(enter);
    for (const t of [.25,.5,.75,1]) samples.push(mix(mix(enter,corner,t),mix(corner,exit,t),t));
  }
  samples.push(end);
  path += 'L'+point(end);
  const stops = [0];
  for (let i=1;i<samples.length;i++) stops.push(stops.at(-1)+length(subtract(samples[i],samples[i-1])));
  const previous = samples.at(-2);
  return {
    path,end:point(end),angle:Math.atan2(end[1]-previous[1],end[0]-previous[0])*180/Math.PI,
    distance:stops.at(-1), samples, stops,
    bounds:{
      left:Math.min(...points.map(([x])=>x))-8, top:Math.min(...points.map(([,y])=>y))-8,
      right:Math.max(...points.map(([x])=>x))+8, bottom:Math.max(...points.map(([,y])=>y))+8,
    },
  };
}

function pointAlong({samples,stops,distance},fraction) {
  const at = distance*fraction;
  const next = stops.findIndex(stop=>stop>at);
  if (next<1) return samples.at(-1);
  return mix(samples[next-1],samples[next],(at-stops[next-1])/(stops[next]-stops[next-1]));
}

// Each response can share one reverse request's track. Extra requests keep their own lanes.
export function pairResponses(edges) {
  const available = new Map();
  for (const edge of edges) {
    if (edge.kind!=='request') continue;
    const key = JSON.stringify([edge.from,edge.to]);
    if (!available.has(key)) available.set(key,[]);
    available.get(key).push(edge);
  }
  const peers = new Map();
  for (const edge of edges) {
    if (edge.kind!=='response') continue;
    const request = available.get(JSON.stringify([edge.to,edge.from]))?.shift();
    if (!request) continue;
    peers.set(request.id,edge);
    peers.set(edge.id,request);
  }
  return peers;
}

function destinationHit(route) {
  const middle = pointAlong(route,.5);
  const points = route.samples.filter((_,index)=>route.stops[index]>route.distance/2);
  return 'M'+point(middle)+points.map(sample=>'L'+point(sample)).join('');
}

function routePair(edges,first,second,routes,obstacles,peers) {
  const delta = subtract(second.center,first.center);
  const forward = length(delta)>0 ? unit(delta) : [1,0];
  const lateral = normal(forward);
  const gaps = edges.length-1;
  const separated = gaps>0;
  const radius = Math.min(...first.radii,...second.radii);
  const portSpacing = Math.min(16,radius*.95/Math.max(1,gaps));
  const opposite = scale(forward,-1);
  const gap = subtract(port(second,opposite,lateral,0),port(first,forward,lateral,0));
  const runway = dot(gap,forward);
  const bendSide = Math.abs(forward[0])>=Math.abs(forward[1]) ? Math.sign(lateral[1]) : -Math.sign(lateral[0]);
  const outside = scale(lateral,bendSide);
  const laneSpacing = Math.min(LANE_SPACING,Math.max(12,Math.abs(runway)*.38),MAX_LANE_SPREAD/Math.max(1,gaps));

  const corridor = detour => edges.map(({edge},index)=>{

    const lane = index-gaps/2;
    const offset = lane*portSpacing;
    let a,b,c,d;
    if (runway<24) {
      const outFrom = unit(add(outside,scale(forward,.65)));
      const outTo = unit(subtract(outside,scale(forward,.65)));
      a = port(first,outFrom,normal(outFrom),offset*.6);
      d = port(second,outTo,normal(outTo),offset*.6);
      const lift = 27+index*Math.min(17,laneSpacing*.6)+detour*bendSide;
      b = add(a,add(scale(outside,lift),scale(forward,Math.max(12,length(delta)*.22))));
      c = add(d,subtract(scale(outside,lift),scale(forward,Math.max(12,length(delta)*.22))));
    } else {
      a = port(first,forward,lateral,offset);
      d = port(second,opposite,lateral,offset);
      const ahead = scale(forward,dot(subtract(d,a),forward)*.28);
      const angled = edge.route==='angled';
      const baseBend = lane*(laneSpacing-portSpacing);
      const curve = separated ? Math.min(2.5,laneSpacing*.1) : Math.min(30,runway*.21);
      const bend = detour+baseBend+(angled ? bendSide*curve : 0);
      const flare = scale(lateral,bend);
      b = add(add(a,ahead),flare);
      c = add(subtract(d,ahead),flare);
    }
    const straight = runway>=24 && !separated && edge.route==='straight' && detour===0;
    const points = straight ? [a,d] : [a,b,c,d];
    return {points,labelSide:Math.sign(lane) || (detour ? Math.sign(detour) :
      edge.route==='angled' || runway<24 ? bendSide : -bendSide)};
  });

  let chosen = corridor(0);
  const crossings = paths => paths.reduce((total,{points})=>{
    const route = roundedTrack(points);
    return total+obstacles.filter(box=>intersects(box,route.bounds) && coversTrack(box,route.samples)).length;
  },0);
  let blocked = crossings(chosen);
  if (blocked && runway>=24) {
    for (const offset of [48,92,150,224]) {
      for (const side of [bendSide,-bendSide]) {
        const candidate = corridor(offset*side);
        const hits = crossings(candidate);
        if (hits<blocked) {
          chosen = candidate;
          blocked = hits;
        }
        if (!blocked) break;
      }
      if (!blocked) break;
    }
  }
  edges.forEach(({edge,reverse},index)=>{
    const {points,labelSide} = chosen[index];
    const route = roundedTrack(reverse ? points.slice().reverse() : points);
    const peer = peers.get(edge.id);
    routes.set(edge.id,{...route,lateral,labelSide,reverse,...(peer ? {peer,hit:destinationHit(route)} : {})});
    if (peer) {
      const returning = roundedTrack(reverse ? points : points.slice().reverse());
      routes.set(peer.id,{
        ...returning,lateral,labelSide:-labelSide,reverse:!reverse,peer:edge,hit:destinationHit(returning),
      });
    }
  });
}

function intersects(a,b) {
  return a.left<b.right && a.right>b.left && a.top<b.bottom && a.bottom>b.top;
}

function coversTrack(box,samples) {
  for (let i=1;i<samples.length;i++) {
    const [x,y] = samples[i-1];
    const [u,v] = samples[i];
    const dx = u-x;
    const dy = v-y;
    if ((!dx && (x<box.left || x>box.right)) || (!dy && (y<box.top || y>box.bottom))) continue;
    const timesX = dx ? [(box.left-x)/dx,(box.right-x)/dx] : [-Infinity,Infinity];
    const timesY = dy ? [(box.top-y)/dy,(box.bottom-y)/dy] : [-Infinity,Infinity];
    if (Math.max(0,Math.min(...timesX),Math.min(...timesY))<=Math.min(1,Math.max(...timesX),Math.max(...timesY))) return true;
  }
  return false;
}

function labelBox([x,y],width,padding = 0) {
  return {left:x-width/2-padding,right:x+width/2+padding,top:y-LABEL_HEIGHT/2-padding,bottom:y+LABEL_HEIGHT/2+padding};
}

function placeLabel(title,route,tracks,occupied) {
  const width = Array.from(title).length*7.65+16;
  let best;
  for (const distance of [0,12,27]) {
    for (const side of [route.labelSide,-route.labelSide]) {
      for (const t of [.5,.38,.62,.26,.74]) {
        const anchor = pointAlong(route,route.reverse ? 1-t : t);
        const [nx,ny] = route.lateral;
        const offset = Math.abs(nx)*width/2+Math.abs(ny)*LABEL_HEIGHT/2+7+distance;
        const center = add(anchor,scale(route.lateral,offset*side));
        const box = labelBox(center,width,4);
        const hits = occupied.filter(other=>intersects(box,other)).length;
        const crossings = tracks.filter(track=>intersects(box,track.bounds) && coversTrack(box,track.samples)).length;
        const score = hits*200+crossings*65+distance+Math.abs(t-.5)*60+(side!==route.labelSide ? 9 : 0);
        if (!best || score<best.score) best = {center,width,box,score};
        if (best.score===0) return best;
      }
    }
  }
  return best;
}

// Layout the entire graph once so lanes and labels stay put as the storyboard reveals them.
export function routeConnections(edges,nodes,nodeBox) {
  const pairs = new Map();
  const peers = pairResponses(edges);
  for (const edge of edges) {
    if (edge.kind==='response' && peers.has(edge.id)) continue;
    const reverse = edge.from>edge.to;
    const [first,second] = reverse ? [edge.to,edge.from] : [edge.from,edge.to];
    const key = JSON.stringify([first,second]);
    if (!pairs.has(key)) pairs.set(key,{first,second,edges:[]});
    pairs.get(key).edges.push({edge,reverse});
  }

  const bodies = new Map(Array.from(nodes,([id,node])=>[id,nodeBox(node)]));
  const frames = new Map(Array.from(nodes,([id,node])=>[id,frame(node,bodies.get(id))]));
  const routes = new Map();
  for (const {first,second,edges:links} of pairs.values()) {
    const obstacles = Array.from(bodies,([id,box])=>id!==first && id!==second ? box : null).filter(Boolean);
    routePair(links,frames.get(first),frames.get(second),routes,obstacles,peers);
  }

  const tracks = [...routes.values()];
  const occupied = Array.from(nodes.values(),node=>nodeBox(node,true));
  for (const edge of edges) {
    const title = longestText(edge,'title');
    if (!title) continue;
    const route = routes.get(edge.id);
    const {center,width,box} = placeLabel(title,route,tracks,occupied);
    route.label = {center:point(center),width,height:LABEL_HEIGHT};
    route.bounds = {
      left:Math.min(route.bounds.left,box.left),top:Math.min(route.bounds.top,box.top),
      right:Math.max(route.bounds.right,box.right),bottom:Math.max(route.bounds.bottom,box.bottom),
    };
    occupied.push(box);
  }

  return new Map(Array.from(routes,([id,{path,end,angle,distance,label,bounds,peer,hit}])=>[id,{path,end,angle,distance,label,bounds,peer,hit}]));
}
