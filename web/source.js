import { components, colors, flowColors } from './catalog.js';
import { FLOW_DELAY_LIMIT, SCENE_NOTE_LIMIT } from './storyboard.js';
import {
  AREA_DEFAULTS, AREA_MAX_PADDING, AREA_MAX_SIZE, AREA_MIN_PADDING, AREA_MIN_SIZE,
  H, LIMITS, MAX_SCALE, MIN_SCALE, W, validateProject,
} from './project.js';

export const sourceCatalog = {
  types:Object.fromEntries(Object.entries(components).map(([id,type])=>[id==='computer'?'client':id,{...type,id}])),
  colors:Object.keys(colors),
  signals:Object.keys(flowColors),
  limits:LIMITS,
  sceneNoteLimit:SCENE_NOTE_LIMIT, flowDelayLimit:FLOW_DELAY_LIMIT,
  areaDefaults:AREA_DEFAULTS,
  areaSize:{min:AREA_MIN_SIZE,max:AREA_MAX_SIZE},
  areaPadding:{min:AREA_MIN_PADDING,max:AREA_MAX_PADDING},
  scale:{min:MIN_SCALE,max:MAX_SCALE},
  canvasCenter:{x:W/2,y:H/2},
};

// The Worker bundle embeds this factory. Keep its dependencies in the catalog argument.
export function createDiagramSource(catalog) {
  const { types, colors, signals, limits, areaDefaults, areaSize, areaPadding, scale, canvasCenter, sceneNoteLimit, flowDelayLimit } = catalog;
  const format = 'relay/v1';
  const shortId = /^[a-zA-Z0-9_-]{1,32}$/;
  const nodeId = {type:'string', minLength:1, maxLength:32, pattern:'^[a-zA-Z0-9_-]+$'};
  const coordinate = {type:'number', minimum:-50000, maximum:50000, description:'Optional canvas coordinate. Usually omit.'};
  const defaultDuration = (index,count) => index===count-1 ? 5 : 4;
  const defaultRoute = 'straight';
  const stepNumber = {type:'integer',minimum:1,maximum:limits.scenes};
  const sceneFrames = properties => ({
    type:'array',maxItems:limits.scenes,
    items:{type:'object',additionalProperties:false,required:['step'],properties:{step:stepNumber,...properties}},
  });
  const schema = {
    type: 'object',
    additionalProperties: false,
    required: ['title','nodes'],
    properties: {
      format: { type:'string', enum:[format], description:'Version marker included in portable source files.' },
      title: { type:'string', maxLength:75 },
      scenes: {
        type:'array', maxItems:limits.scenes, minItems:1,
        description:'Scene titles in playback order. Omit for a single scene.',
        items:{ type:'string', minLength:1, maxLength:32 },
      },
      sceneDurations: {
        type:'array', minItems:1, maxItems:limits.scenes,
        description:'Optional duration in seconds for each scene, in order.',
        items:{type:'integer', minimum:1, maximum:60},
      },
      sceneNotes: {
        type:'array',maxItems:limits.scenes,
        description:'Optional text shown below the diagram in the specified scenes.',
        items:{type:'object',additionalProperties:false,required:['step','text'],
          properties:{step:stepNumber,text:{type:'string',minLength:1,maxLength:sceneNoteLimit}}},
      },
      nodes: {
        type:'array', maxItems:limits.nodes,
        items:{
          type:'object', additionalProperties:false, required:['id','type'],
          properties:{
            id:nodeId,
            type:{type:'string', enum:Object.keys(types)},
            label:{type:'string', maxLength:32},
            subtitle:{type:'string', maxLength:48},
            frames:{
              ...sceneFrames({label:{type:'string',minLength:1,maxLength:32},subtitle:{type:'string',maxLength:48},
                state:{type:'string',enum:['highlighted','active','inactive']},
                highlight:{type:'boolean',description:'Legacy shorthand for highlighted.'}}),
              description:'Change component text or state in individual scenes. Active keeps it at full strength. Highlighted adds a pulse. Inactive stops its links.',
            },
            step:{type:'integer', minimum:1, maximum:limits.scenes, description:'First visible scene, 1-indexed. Default: 1.'},
            color:{type:'string', enum:colors},
            x:coordinate,
            y:coordinate,
            size:{type:'integer', minimum:scale.min, maximum:scale.max, description:'Component scale as a percentage. Defaults to 100.'},
          },
        },
      },
      areas:{
        type:'array', maxItems:limits.areas,
        description:'Optional labeled isometric areas that group components.',
        items:{
          type:'object', additionalProperties:false, required:['label','members'],
          properties:{
            label:{type:'string', minLength:1, maxLength:40},
            members:{
              type:'array', maxItems:limits.nodes,
              description:'Component IDs. Use an empty array for a standalone area.',
              items:nodeId,
            },
            color:{type:'string', enum:colors},
            step:{type:'integer', minimum:1, maximum:limits.scenes, description:'First visible scene. Defaults to the earliest member reveal or scene 1 for a standalone area.'},
            x:coordinate,
            y:coordinate,
            width:{type:'integer', minimum:areaSize.min, maximum:areaSize.max, description:'Standalone area width along the floor plane.'},
            depth:{type:'integer', minimum:areaSize.min, maximum:areaSize.max, description:'Standalone area depth along the floor plane.'},
            padding:{type:'integer', minimum:areaPadding.min, maximum:areaPadding.max, description:'Padding around grouped components.'},
          },
        },
      },
      edges:{
        type:'array', maxItems:limits.edges,
        items:{
          type:'object', additionalProperties:false, required:['from','to'],
          properties:{
            from:nodeId, to:nodeId,
            label:{type:'string', maxLength:38},
            kind:{type:'string', enum:signals, description:'Defaults to request.'},
            pair:{...nodeId,description:'Give a request and its reverse response the same ID to pair them explicitly.'},
            step:{type:'integer', minimum:1, maximum:limits.scenes, description:'First visible scene. Defaults to when both endpoints are visible.'},
            route:{type:'string', enum:['straight','angled']},
            still:{type:'boolean', description:'Set true for a connection without moving packets.'},
            frames:{
              ...sceneFrames({label:{type:'string',maxLength:38},active:{type:'boolean'},
                delay:{type:'number',minimum:0,maximum:flowDelayLimit,description:'A paired response uses this as extra wait after the request arrives.'}}),
              description:'Change the connection message, activate or quiet the flow, or delay its packets in a scene. Each override applies only to its step.',
            },
          },
        },
      },
    },
  };

  function validate(value,rule,path) {
    const problem = message => { throw new TypeError(path + ': ' + message); };
    if (rule.enum && !rule.enum.includes(value)) problem('use ' + rule.enum.join(', '));
    if (rule.type==='object') {
      if (!value || typeof value!=='object' || Array.isArray(value)) problem('expected an object');
      for (const field of rule.required ?? []) {
        if (!Object.hasOwn(value,field)) problem('missing ' + field);
      }
      for (const [field,fieldValue] of Object.entries(value)) {
        if (!Object.hasOwn(rule.properties,field)) problem('unknown field ' + field);
        validate(fieldValue, rule.properties[field], path + '.' + field);
      }
    }
    if (rule.type==='array') {
      if (!Array.isArray(value)) problem('expected an array');
      if (value.length < (rule.minItems ?? 0) || value.length > rule.maxItems) {
        problem('expected ' + (rule.minItems ?? 0) + '–' + rule.maxItems + ' items');
      }
      value.forEach((item,index)=>validate(item,rule.items,path+'['+index+']'));
    }
    if (rule.type==='string') {
      if (typeof value!=='string') problem('expected text');
      if (value.trim().length<(rule.minLength ?? 0) || value.length>rule.maxLength) {
        problem('text must be ' + (rule.minLength ?? 0) + '–' + rule.maxLength + ' characters');
      }
      if (rule.pattern && !(new RegExp(rule.pattern).test(value))) problem('use letters, numbers, hyphens, or underscores');
    }
    if (rule.type==='number' || rule.type==='integer') {
      const valid = rule.type==='integer' ? Number.isInteger(value) : Number.isFinite(value);
      if (!valid || value<rule.minimum || value>rule.maximum) {
        problem('expected a ' + rule.type + ' from ' + rule.minimum + ' to ' + rule.maximum);
      }
    }
    if (rule.type==='boolean' && typeof value!=='boolean') problem('expected true or false');
  }

  function layout(nodes,edges) {
    const outgoing = new Map(nodes.map(node=>[node.id,[]]));
    const incoming = new Set();
    for (const edge of edges) {
      if (edge.kind==='response') continue;
      outgoing.get(edge.from).push(edge.to);
      incoming.add(edge.to);
    }
    const ranks = new Map();
    function visit(seeds) {
      const queue = seeds.map(id=>[id,0]);
      for (let i=0;i<queue.length;i++) {
        const [id,rank] = queue[i];
        if (ranks.has(id)) continue;
        ranks.set(id,rank);
        for (const next of outgoing.get(id)) {
          if (!ranks.has(next)) queue.push([next,rank+1]);
        }
      }
    }
    visit(nodes.filter(node=>!incoming.has(node.id)).map(node=>node.id));
    for (const node of nodes) if (!ranks.has(node.id)) visit([node.id]);

    const columns = new Map();
    for (const node of nodes) {
      const rank = ranks.get(node.id);
      if (!columns.has(rank)) columns.set(rank,[]);
      columns.get(rank).push(node);
    }
    const positions = new Map();
    const bands = Math.ceil(columns.size/5);
    let top = 160;
    for (let band=0;band<bands;band++) {
      const groups = Array.from({length:5},(_,index)=>columns.get(band*5+index) ?? []);
      const rows = Math.max(...groups.map(group=>group.length));
      groups.forEach((group,index)=>group.forEach((node,lane)=>{
        positions.set(node.id,{
          x:158+index*268,
          y:top+index*28+(lane+(rows-group.length)/2)*204,
        });
      }));
      top += rows*204+155;
    }
    return positions;
  }

  function compile(input) {
    validate(input,schema,'diagram');
    if (!input.title.trim()) throw new TypeError('diagram.title: enter a title');
    const titles = input.scenes ?? ['Overview'];
    if (input.sceneDurations && input.sceneDurations.length!==titles.length) {
      throw new TypeError('diagram.sceneDurations: provide one duration per scene');
    }
    const scenes = titles.map((title,index)=>({
      id:'s'+(index+1),title:title.trim(),duration:input.sceneDurations?.[index] ?? defaultDuration(index,titles.length),
    }));
    const stage = (step,label) => {
      if (step > scenes.length) throw new TypeError(label + ': step ' + step + ' exceeds the ' + scenes.length + ' available scenes');
      return step;
    };
    function framesAt(entries,label,read) {
      const frames = {};
      const seen = new Set();
      for (const entry of entries ?? []) {
        const step = stage(entry.step,label);
        if (seen.has(step)) throw new TypeError(label+': duplicate step '+step);
        seen.add(step);
        const frame = read(entry);
        if (Object.keys(frame).length) frames['s'+step] = frame;
      }
      return Object.keys(frames).length ? {frames} : {};
    }
    const noteFrames = framesAt(input.sceneNotes,'Scene notes',entry=>({note:entry.text.trim()})).frames;
    for (const scene of scenes) Object.assign(scene,noteFrames?.[scene.id]);
    const nodeFrame = entry => ({
      ...(entry.label!==undefined ? {title:entry.label.trim()} : {}),
      ...(entry.subtitle!==undefined ? {detail:entry.subtitle.trim()} : {}),
      ...(entry.highlight!==undefined ? {highlight:entry.highlight} : {}),
      ...(entry.state!==undefined ? {state:entry.state} : {}),
    });
    const edgeFrame = entry => ({
      ...(entry.label!==undefined ? {title:entry.label.trim()} : {}),
      ...(entry.active!==undefined ? {active:entry.active} : {}),
      ...(entry.delay!==undefined ? {delay:Math.round(entry.delay*10)/10} : {}),
    });
    const byId = new Map();
    for (const node of input.nodes) {
      if (byId.has(node.id)) throw new TypeError('Duplicate component ID: ' + node.id);
      byId.set(node.id,{ ...node,step:stage(node.step ?? 1,'Component ' + node.id) });
    }
    const edges = (input.edges ?? []).map((edge,index)=>{
      if (!byId.has(edge.from) || !byId.has(edge.to)) throw new TypeError('Connection ' + (index+1) + ': both endpoints must be component IDs');
      if (edge.from===edge.to) throw new TypeError('Connection ' + (index+1) + ': use two different component IDs');
      const endpoints = Math.max(byId.get(edge.from).step,byId.get(edge.to).step);
      const requested = stage(edge.step ?? endpoints,'Connection ' + (index+1));
      // Legacy requests store the effective reveal. Versioned files preserve the editor's configured reveal.
      const step = input.format===format ? requested : Math.max(endpoints,requested);
      return { ...edge, step, kind:edge.kind ?? 'request' };
    });
    const areas = (input.areas ?? []).map((area,index)=>{
      const label = 'Area '+(index+1);
      const members = [...new Set(area.members)];
      if (members.some(id=>!byId.has(id))) throw new TypeError(label+': every member must be a component ID');
      const firstMemberStep = members.length ? Math.min(...members.map(id=>byId.get(id).step)) : 1;
      const origin = members.length ? {x:0,y:0} : canvasCenter;
      return {
        ...areaDefaults, width:area.width ?? areaDefaults.width, depth:area.depth ?? areaDefaults.depth,
        padding:area.padding ?? areaDefaults.padding,id:'a'+(index+1),title:area.label.trim(),
        members:members.map(id=>'n-'+id),color:area.color ?? areaDefaults.color,
        x:Math.round(area.x ?? origin.x),y:Math.round(area.y ?? origin.y),reveal:'s'+stage(area.step ?? firstMemberStep,label),
      };
    });
    const positions = layout(input.nodes,edges);
    return {
      version:1,
      title:input.title.trim(),
      scenes,
      ...(areas.length ? { areas } : {}),
      nodes:Array.from(byId.values(),node=>{
        const type = types[node.type];
        const location = positions.get(node.id);
        return {
          id:'n-'+node.id,type:type.id,title:node.label?.trim() || type.name,
          detail:node.subtitle?.trim() ?? type.detail,color:node.color ?? type.color,
          x:Math.round(node.x ?? location.x),y:Math.round(node.y ?? location.y),
          size:node.size ?? 100,reveal:'s'+node.step,
          ...framesAt(node.frames,'Component '+node.id+' frames',nodeFrame),
        };
      }),
      edges:edges.map((edge,index)=>({
        id:'e'+(index+1),from:'n-'+edge.from,to:'n-'+edge.to,
        title:edge.label?.trim() ?? '',kind:edge.kind, motion:edge.still ? 'off' : 'flow',
        route:edge.route ?? defaultRoute,reveal:'s'+edge.step,
        ...(edge.pair ? {pair:edge.pair} : {}),
        ...framesAt(edge.frames,'Connection '+(index+1)+' frames',edgeFrame),
      })),
    };
  }


  function sourceIds(nodes) {
    const candidates = nodes.map(({id})=>{
      if (id.startsWith('n-') && shortId.test(id.slice(2))) return id.slice(2);
      if (/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) return id.replaceAll('-','');
      return shortId.test(id) ? id : null;
    });
    const reserved = new Set(candidates);
    const used = new Set();
    let next = 1;
    return new Map(nodes.map(({id},index)=>{
      let key = candidates[index];
      if (!key || used.has(key)) {
        do { key = 'node-'+next++; } while (reserved.has(key));
      }
      used.add(key);
      return [id,key];
    }));
  }

  function encode(project) {
    const aliases = sourceIds(project.nodes);
    const steps = new Map(project.scenes.map(({id},index)=>[id,index+1]));
    const nodeSteps = new Map(project.nodes.map(node=>[node.id,steps.get(node.reveal)]));
    const typeNames = Object.fromEntries(Object.entries(types).map(([name,type])=>[type.id,name]));
    const scenes = project.scenes.map(scene=>scene.title);
    const durations = project.scenes.map(scene=>scene.duration);
    const sceneNotes = project.scenes.flatMap((scene,index)=>scene.note ? [{step:index+1,text:scene.note}] : []);
    const writeFrames = item => Object.entries(item.frames ?? {}).sort(([a],[b])=>steps.get(a)-steps.get(b)).map(([id,frame])=>{
      const { title,detail,...rest } = frame;
      return {step:steps.get(id),...(title===undefined ? {} : {label:title}),
        ...(detail===undefined ? {} : {subtitle:detail}),...rest};
    });
    const nodes = project.nodes.map(node=>({id:aliases.get(node.id),type:typeNames[node.type]}));
    const edges = project.edges.map(edge=>{
      const step = steps.get(edge.reveal);
      const defaultStep = Math.max(nodeSteps.get(edge.from),nodeSteps.get(edge.to));
      const frames = writeFrames(edge);
      return {
        from:aliases.get(edge.from),to:aliases.get(edge.to),
        ...(edge.title ? {label:edge.title} : {}),
        ...(edge.kind!=='request' ? {kind:edge.kind} : {}),
        ...(edge.pair ? {pair:edge.pair} : {}),
        ...(edge.motion==='off' ? {still:true} : {}),
        ...(edge.route!==defaultRoute ? {route:edge.route} : {}),
        ...(step!==defaultStep ? {step} : {}),
        ...(frames.length ? {frames} : {}),
      };
    });
    const positions = layout(nodes,edges);
    project.nodes.forEach((node,index)=>{
      const spec = nodes[index];
      const type = types[spec.type];
      const step = nodeSteps.get(node.id);
      const origin = positions.get(spec.id);
      const frames = writeFrames(node);
      if (frames.length) spec.frames = frames;
      if (node.title!==type.name) spec.label = node.title;
      if (node.detail!==type.detail) spec.subtitle = node.detail;
      if (node.color!==type.color) spec.color = node.color;
      if (node.size!==100) spec.size = node.size;
      if (step!==1) spec.step = step;
      if (node.x!==Math.round(origin.x)) spec.x = node.x;
      if (node.y!==Math.round(origin.y)) spec.y = node.y;
    });
    const areas = project.areas.map(area=>{
      const {members,title,color,padding,width,depth,x,y,reveal} = area;
      const defaultStep = members.length ? Math.min(...members.map(id=>nodeSteps.get(id))) : 1;
      const origin = members.length ? {x:0,y:0} : canvasCenter;
      const step = steps.get(reveal);
      return {
        label:title,members:members.map(id=>aliases.get(id)),
        ...(color!==areaDefaults.color ? {color} : {}),
        ...(step!==defaultStep ? {step} : {}),
        ...(padding!==areaDefaults.padding ? {padding} : {}),
        ...(width!==areaDefaults.width ? {width} : {}),
        ...(depth!==areaDefaults.depth ? {depth} : {}),
        ...(x!==origin.x ? {x} : {}),
        ...(y!==origin.y ? {y} : {}),
      };
    });
    return {
      format,title:project.title,
      ...(scenes.length!==1 || scenes[0]!=='Overview' ? {scenes} : {}),
      ...(durations.some((value,index)=>value!==defaultDuration(index,scenes.length)) ? {sceneDurations:durations} : {}),
      ...(sceneNotes.length ? {sceneNotes} : {}),
      nodes,
      ...(edges.length ? {edges} : {}),
      ...(areas.length ? {areas} : {}),
    };
  }

  return { schema, compile, encode };
}

export const diagramSource = createDiagramSource(sourceCatalog);

export function readDiagramFile(text) {
  const value = JSON.parse(text);
  const isProject = value && Object.hasOwn(value,'version') && !Object.hasOwn(value,'format');
  return validateProject(isProject ? value : diagramSource.compile(value));
}

export function writeDiagramSource(project) {
  return JSON.stringify(diagramSource.encode(validateProject(project)),null,2)+'\n';
}
