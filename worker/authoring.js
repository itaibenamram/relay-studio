export function createAuthoring(source) {
  const tool = {
    name:'create_diagram',
    description:'Create an editable animated isometric system diagram in Relay Studio. Pass a title, component IDs and types, directed edges, and optional labeled areas with member IDs. For a guided explanation add scene titles and set each new component or connection’s 1-based step. Use optional component and connection frames to change text, spotlight components, or time packets at a given step. Use sceneNotes for short explanations. Relay lays out and animates the graph. Return the editor link directly to the user.',
    inputSchema:source.schema,
    annotations:{ title:'Create animated diagram', readOnlyHint:false, destructiveHint:false, idempotentHint:true, openWorldHint:false },
  };
  return { tool, compile:source.compile };
}
