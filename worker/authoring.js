export function createAuthoring(catalog) {
  const { types, colors, signals, limits, areaDefaults } = catalog;
  const schema = {
    type: 'object',
    additionalProperties: false,
    required: ['title','nodes'],
    properties: {
      title: { type:'string', maxLength:75 },
      scenes: {
        type:'array', maxItems:limits.scenes, minItems:1,
        description:'Scene titles in playback order. Omit for a single scene.',
        items:{ type:'string', minLength:1, maxLength:32 },
      },
      nodes: {
        type:'array', minItems:1, maxItems:limits.nodes,
        items:{
          type:'object', additionalProperties:false, required:['id','type'],
          properties:{
            id:{type:'string', maxLength:32, pattern:'^[a-zA-Z0-9_-]+$'},
            type:{type:'string', enum:Object.keys(types)},
            label:{type:'string', maxLength:32},
            subtitle:{type:'string', maxLength:48},
            step:{type:'integer', minimum:1, maximum:limits.scenes, description:'First visible scene, 1-indexed. Default: 1.'},
            color:{type:'string', enum:colors},
            x:{type:'number', minimum:-50000, maximum:50000, description:'Optional canvas x coordinate. Usually omit.'},
            y:{type:'number', minimum:-50000, maximum:50000, description:'Optional canvas y coordinate. Usually omit.'},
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
              type:'array', minItems:1, maxItems:limits.nodes,
              description:'IDs of components inside the area.',
              items:{type:'string', minLength:1, maxLength:32},
            },
            color:{type:'string', enum:colors},
            step:{type:'integer', minimum:1, maximum:limits.scenes, description:'First visible scene. Defaults to the first member’s reveal.'},
          },
        },
      },
      edges:{
        type:'array', maxItems:limits.edges,
        items:{
          type:'object', additionalProperties:false, required:['from','to'],
          properties:{
            from:{type:'string', maxLength:32}, to:{type:'string', maxLength:32},
            label:{type:'string', maxLength:38},
            kind:{type:'string', enum:signals, description:'Defaults to request.'},
            step:{type:'integer', minimum:1, maximum:limits.scenes, description:'First visible scene. Defaults to when both endpoints are visible.'},
            still:{type:'boolean', description:'Set true for a connection without moving packets.'},
          },
        },
      },
    },
  };

  const tool = {
    name:'create_diagram',
    description:'Create an editable animated isometric system diagram in Relay Studio. Pass a title, component IDs and types, directed edges, and optional labeled areas with member IDs. For a guided explanation add scene titles and set each new component or connection’s 1-based step. Relay lays out the graph and animates it. Return the editor link directly to the user.',
    inputSchema:schema,
    annotations:{ title:'Create animated diagram', readOnlyHint:false, destructiveHint:false, idempotentHint:true, openWorldHint:false },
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
    const scenes = titles.map((title,index)=>({id:'s'+(index+1),title:title.trim(),duration:index===titles.length-1 ? 5 : 4}));
    const stage = (step,label) => {
      if (step > scenes.length) throw new TypeError(label + ': step ' + step + ' exceeds the ' + scenes.length + ' available scenes');
      return step;
    };
    const byId = new Map();
    for (const node of input.nodes) {
      if (byId.has(node.id)) throw new TypeError('Duplicate component ID: ' + node.id);
      byId.set(node.id,{ ...node,step:stage(node.step ?? 1,'Component ' + node.id) });
    }
    const edges = (input.edges ?? []).map((edge,index)=>{
      if (!byId.has(edge.from) || !byId.has(edge.to)) throw new TypeError('Connection ' + (index+1) + ': both endpoints must be component IDs');
      if (edge.from===edge.to) throw new TypeError('Connection ' + (index+1) + ': use two different component IDs');
      const endpoints = Math.max(byId.get(edge.from).step,byId.get(edge.to).step);
      const step = Math.max(endpoints,stage(edge.step ?? endpoints,'Connection ' + (index+1)));
      return { ...edge, step, kind:edge.kind ?? 'request' };
    });
    const areas = (input.areas ?? []).map((area,index)=>{
      const label = 'Area '+(index+1);
      const members = [...new Set(area.members)];
      if (members.some(id=>!byId.has(id))) throw new TypeError(label+': every member must be a component ID');
      const firstMemberStep = Math.min(...members.map(id=>byId.get(id).step));
      return {
        ...areaDefaults, id:'a'+(index+1), title:area.label.trim(),
        members:members.map(id=>'n-'+id), color:area.color ?? areaDefaults.color,
        x:0, y:0, reveal:'s'+stage(area.step ?? firstMemberStep,label),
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
          size:100,reveal:'s'+node.step,
        };
      }),
      edges:edges.map((edge,index)=>({
        id:'e'+(index+1),from:'n-'+edge.from,to:'n-'+edge.to,
        title:edge.label?.trim() ?? '',kind:edge.kind, motion:edge.still ? 'off' : 'flow',
        route:edge.kind==='response' ? 'angled' : 'straight',reveal:'s'+edge.step,
      })),
    };
  }

  return { tool, compile };
}
