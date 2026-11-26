const horizontal = .9;
const slope = .405;

export function projectIso(u,v,z = 0) {
  return [horizontal * (u-v), slope * (u+v) - z];
}

export function unprojectIso(x,y) {
  return [(y/slope+x/horizontal)/2,(y/slope-x/horizontal)/2];
}

const coordinate = value => String(Number(value.toFixed(2)));
const point = pair => pair.map(coordinate).join(' ');
const radians = angle => angle*Math.PI/180;

function onArc([u,v],radius,angle) {
  return [u+radius*Math.cos(angle),v+radius*Math.sin(angle)];
}

function arcSegment(center,radius,from,to) {
  const a = radians(from);
  const b = radians(to);
  const [x1,y1] = onArc(center,radius,a);
  const [x2,y2] = onArc(center,radius,b);
  const k = 4/3 * Math.tan((b-a)/4) * radius;
  return [[x1-k*Math.sin(a),y1+k*Math.cos(a)], [x2+k*Math.sin(b),y2-k*Math.cos(b)], [x2,y2]];
}

// The front and rear chains meet at the tangencies of the projected outline.
function tileGeometry({halfU,halfV,radius,topZ,depth,centerU = 0,centerV = 0}) {
  const r = Math.min(radius,halfU,halfV);
  const [u1,u2] = [centerU-halfU+r,centerU+halfU-r];
  const [v1,v2] = [centerV-halfV+r,centerV+halfV-r];
  const back = [u1,v1];
  const right = [u2,v1];
  const front = [u2,v2];
  const left = [u1,v2];
  const rightStart = onArc(right,r,radians(-45));
  const leftStart = onArc(left,r,radians(135));
  const leading = [
    arcSegment(right,r,-45,0),[onArc(front,r,0)],
    arcSegment(front,r,0,90),[onArc(left,r,radians(90))],arcSegment(left,r,90,135),
  ];
  const trailing = [
    arcSegment(left,r,135,180),[onArc(back,r,radians(180))],
    arcSegment(back,r,180,270),[onArc(right,r,radians(270))],arcSegment(right,r,270,315),
  ];
  return {rightStart,leftStart,leading,trailing,topZ,bottomZ:topZ-depth};
}

export function roundedTile(options) {
  const {rightStart,leftStart,leading,trailing,topZ,bottomZ} = tileGeometry(options);
  const at = ([u,v],z) => point(projectIso(u,v,z));
  const trace = (segments,z) => segments.map(segment =>
    (segment.length===1 ? 'L' : 'C') + segment.map(pair=>at(pair,z)).join(' ')
  ).join('');
  const topRight = at(rightStart,topZ);
  const topLeft = at(leftStart,topZ);
  const bottomRight = at(rightStart,bottomZ);
  const bottomLeft = at(leftStart,bottomZ);
  const topFront = trace(leading,topZ);
  const lowerFront = trace(leading,bottomZ);
  const rearRim = trace(trailing,topZ);
  return {
    outline:'M'+bottomRight+lowerFront+'L'+topLeft+rearRim+'Z',
    top:'M'+topRight+topFront+rearRim+'Z',
    frontRim:'M'+topRight+topFront,
  };
}

// Ports use the same projected lower rim, side and upper rim as the artwork.
export function tilePerimeter(options) {
  const {rightStart,leftStart,leading,trailing,topZ,bottomZ} = tileGeometry(options);
  const sample = (start,segments,z) => {
    const points = [];
    let previous = start;
    for (const segment of segments) {
      if (segment.length===3) {
        const [b,c,d] = segment;
        for (const t of [.25,.5,.75,1]) {
          const u = 1-t;
          points.push(projectIso(...previous.map((value,i)=>u**3*value+3*u*u*t*b[i]+3*u*t*t*c[i]+t**3*d[i]),z));
        }
      } else {
        points.push(projectIso(...segment[0],z));
      }
      previous = segment.at(-1);
    }
    return points;
  };
  return [projectIso(...rightStart,bottomZ),...sample(rightStart,leading,bottomZ),
    projectIso(...leftStart,topZ),...sample(leftStart,trailing,topZ)];
}
