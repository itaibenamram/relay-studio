export function createAuthoring(source) {
  const tool = {
    name:'create_diagram',
    description:'Create an editable animated isometric system diagram in Relay Studio. Pass a title, component IDs and types, directed edges, and optional labeled areas with member IDs. For a guided explanation add scene titles and set each new component or connection’s 1-based step. Relay lays out the graph and animates it. Return the editor link directly to the user.',
    inputSchema:source.schema,
    annotations:{ title:'Create animated diagram', readOnlyHint:false, destructiveHint:false, idempotentHint:true, openWorldHint:false },
  };
  return { tool, compile:source.compile };
}
