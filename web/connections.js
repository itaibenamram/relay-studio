const LABEL_HEIGHT = 22;
const ROUTE_SAMPLES = 12;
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

function curvePoint(points,t) {
  const [a,b,c,d] = points;
  const ab = mix(a,b,t), bc = mix(b,c,t), cd = mix(c,d,t);
  return mix(mix(ab,bc,t),mix(bc,cd,t),t);
}

function trace(points,straight) {
  const [start,first,last,end] = points;
  const samples = Array.from({length:ROUTE_SAMPLES+1},(_,i)=>curvePoint(points,i/ROUTE_SAMPLES));
  let distance = 0;
  for (let i=1;i<samples.length;i++) distance += length(subtract(samples[i],samples[i-1]));
  return {
    path:'M'+point(start)+(straight ? 'L'+point(end) : 'C'+[first,last,end].map(point).join(' ')),
    end:point(end),
    angle:Math.atan2(end[1]-last[1],end[0]-last[0])*180/Math.PI,
    distance,
    samples,
    bounds:{
      left:Math.min(...points.map(([x])=>x))-8, top:Math.min(...points.map(([,y])=>y))-8,
      right:Math.max(...points.map(([x])=>x))+8, bottom:Math.max(...points.map(([,y])=>y))+8,
    },
  };
}

function routePair(edges,first,second,routes) {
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

  edges.forEach(({edge,reverse},index)=>{
    const lane = index-gaps/2;
    const offset = lane*portSpacing;
    let a,b,c,d;
    if (runway<24) {
      const outFrom = unit(add(outside,scale(forward,.65)));
      const outTo = unit(subtract(outside,scale(forward,.65)));
      a = port(first,outFrom,normal(outFrom),offset*.6);
      d = port(second,outTo,normal(outTo),offset*.6);
      const lift = 24+index*Math.min(16,laneSpacing*.6);
      b = add(a,add(scale(outside,lift),scale(forward,Math.max(12,length(delta)*.22))));
      c = add(d,subtract(scale(outside,lift),scale(forward,Math.max(12,length(delta)*.22))));
    } else {
      a = port(first,forward,lateral,offset);
      d = port(second,opposite,lateral,offset);
      const ahead = scale(forward,dot(subtract(d,a),forward)*.34);
      const angled = edge.route==='angled';
      const baseBend = separated ? lane*(laneSpacing-portSpacing)*4/3 : 0;
      const curve = separated ? Math.min(3.5,laneSpacing*.15) : Math.min(47,runway*.23);
      const bend = baseBend+(angled ? bendSide*curve : 0);
      const flare = scale(lateral,bend);
      b = add(add(a,ahead),flare);
      c = add(subtract(d,ahead),flare);
    }
    const points = [a,b,c,d];
    const straight = runway>=24 && !separated && edge.route==='straight';
    const route = trace(reverse ? points.slice().reverse() : points,straight);
    routes.set(edge.id,{
      ...route,points,lateral,
      labelSide:Math.sign(lane) || (edge.route==='angled' || runway<24 ? bendSide : -bendSide),
    });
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

function placeLabel(edge,route,tracks,occupied) {
  const width = Array.from(edge.title).length*7.65+16;
  let best;
  for (const distance of [0,12,27]) {
    for (const side of [route.labelSide,-route.labelSide]) {
      for (const t of [.5,.38,.62,.26,.74]) {
        const anchor = curvePoint(route.points,t);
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
  for (const edge of edges) {
    const reverse = edge.from>edge.to;
    const [first,second] = reverse ? [edge.to,edge.from] : [edge.from,edge.to];
    const key = JSON.stringify([first,second]);
    if (!pairs.has(key)) pairs.set(key,{first,second,edges:[]});
    pairs.get(key).edges.push({edge,reverse});
  }

  const frames = new Map(Array.from(nodes,([id,node])=>[id,frame(node,nodeBox(node))]));
  const routes = new Map();
  for (const {first,second,edges:links} of pairs.values()) {
    routePair(links,frames.get(first),frames.get(second),routes);
  }

  const tracks = [...routes.values()];
  const occupied = Array.from(nodes.values(),node=>nodeBox(node,true));
  for (const edge of edges) {
    if (!edge.title) continue;
    const route = routes.get(edge.id);
    const {center,width,box} = placeLabel(edge,route,tracks,occupied);
    route.label = {center:point(center),width,height:LABEL_HEIGHT};
    route.bounds = {
      left:Math.min(route.bounds.left,box.left),top:Math.min(route.bounds.top,box.top),
      right:Math.max(route.bounds.right,box.right),bottom:Math.max(route.bounds.bottom,box.bottom),
    };
    occupied.push(box);
  }

  return new Map(Array.from(routes,([id,{path,end,angle,distance,label,bounds}])=>[id,{path,end,angle,distance,label,bounds}]));
}
