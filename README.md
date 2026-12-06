# Relay Studio

relay-studio is an MCP tool (`create_diagram`) that lets AI agents create animated isometric system diagrams.

Quickstart: with Node.js 20 or newer, run `npm run dev` and open http://localhost:4173.

The editor arranges components, connects them, and uses the storyboard to reveal the flow step by step. Export playable HTML, SVG, PNG, or editable project JSON.

[Open Relay Studio](https://relay-diagram-studio.itaybenamram.chatgpt.site/)

## Edit on the canvas

Select a component and drag a corner to resize it proportionally. The opposite corner stays anchored, and Undo applied once restores the whole drag. Double-click a component label, subtitle, or connection label to edit it. Press F2 to rename a focused item, and use the arrow keys to nudge a focused component.

The original SVG components share a 3D projection in `web/geometry.js`. It produces tangent curves for the top face, front rim, and outer silhouette. The renderer paints the wall and face first, then applies a single outside stroke. Surface fills separate planes and shadows stay close to the ground plane.

## Direct the storyboard

Select a scene to edit component activity together. **Highlighted** pulses a halo from the component’s silhouette. **Active** keeps the component at full strength with no pulse. **Inactive** dims the component and stops traffic on its links. **Automatic** follows the scene. You can set a connector to **Inactive** independently, leaving its endpoints in their current states. Use **This scene** on a component or connector to edit its label, subtitle, message, or packet delay.

Scenes use 1-based steps in Relay source and MCP. A node frame can use `{"step":2,"subtitle":"Order saved","state":"active"}`, with `highlighted` and `inactive` also supported. A connector frame can use `{"step":2,"label":"Order #1042","active":true,"delay":0.4}`. Each override applies to its own scene.

Choose **Two-way** in the canvas toolbar, then select the source and target. For an existing request or response, select the line and choose **Make two-way**. In Relay source, add a reverse edge with `"kind":"response"`. Use the same optional `pair` ID on the two edges to distinguish them from parallel links. Relay pairs opposite requests and responses on a shared track with directional arrows and colored packets. While both directions are active, each request arrives before the response travels back. A response’s packet delay adds time between arrival and reply. Each direction keeps its own label and scene activity. Additional same-direction requests keep their own lanes.

## Group components in an area

Select **Draw area** or press **A**, then drag around the components you want to group. Drag on empty space to create a standalone area. Use the Inspector to name the area, assign a color, edit its members, and choose when it appears in the storyboard. Member areas fit their components automatically and can be moved by dragging the dashed border. Removing an area leaves its components on the canvas.

## Keep diagrams as source files

In the editor, choose **Export → Relay source (.relay.json)**. Commit the file beside the code, then reopen it from the project menu using **Import JSON**. The same import also accepts full Project JSON snapshots and unversioned MCP arguments.

A Relay source file is the MCP input format with `"format": "relay/v1"`. It records manual layout, styling, groups, and scene timing when they differ from compiler defaults. Omitted coordinates use deterministic layout. An agent can send the file directly to `create_diagram` to publish another editable diagram.

## Create a diagram with an agent

Connect the **Relay Studio** plugin and ask the agent to create a diagram. The `create_diagram` tool takes a small graph and returns one link to the editable result. The tool places components, assigns colors, routes connections, and animates traffic. When you want a walkthrough, give the tool scene titles and a 1-based `step` for each component, connection, or area that appears later.

An example tool request

```json
{
  "title": "Checkout",
  "scenes": ["Send request", "Save order", "Process event"],
  "nodes": [
    { "id": "web", "type": "client", "label": "Browser" },
    { "id": "api", "type": "server", "label": "Checkout API" },
    { "id": "db", "type": "database", "label": "Orders", "step": 2 },
    { "id": "queue", "type": "queue", "step": 3 },
    { "id": "job", "type": "worker", "label": "Fulfillment", "step": 3 }
  ],
  "areas": [
    { "label": "Fulfillment pipeline", "members": ["queue", "job"], "color": "amber" }
  ],
  "edges": [
    { "from": "web", "to": "api", "label": "POST /orders" },
    { "from": "api", "to": "db", "label": "Write order" },
    { "from": "api", "to": "queue", "label": "order.created", "kind": "event" },
    { "from": "queue", "to": "job", "kind": "event" }
  ]
}
```

Supported component types are `client`, `server`, `database`, `queue`, `worker`, `users`, `note`, `agent`, `cache`, `load-balancer`, `object-storage`, `api-gateway`, and `external-service`. Edges default to moving request packets. Use `kind: "event"` or `kind: "response"` for other signals, and `still: true` for a static edge. Omit scene titles for a single scene and omit coordinates to use automatic placement. An area’s `members` are component IDs. Its reveal defaults to the earliest member’s scene.

The hosted site stores the generated project and gives the agent a short link. The editor keeps changes to that project in the current browser. Export project JSON to move those edits between devices.

## Run locally

Requires Node.js 20 or newer. There are no package installs.

```sh
npm run dev
npm run check
```

Open http://localhost:4173. The local preview stores generated projects in memory until the process stops. It exposes the same JSON-RPC endpoint at `POST /mcp` for testing. The hosted Worker uses the `BUCKET` R2 binding. The build packages the Worker at `dist/server/index.js`.

## Source boundaries

- `web/project.js` owns project limits, JSON normalization, and storyboard visibility. Version 1 files without areas normalize to an empty area list.
- `web/catalog.js` defines the component and color catalog used by the editor and MCP. `web/geometry.js` and `web/areas.js` define the projection and area footprints.
- `web/connections.js` routes around components when space permits, separates parallel links, and places labels for the whole storyboard.
- `web/storyboard.js` owns per-scene overrides, focus, and packet timing. The editor and standalone HTML player share scene playback.
- `web/diagram.js` renders the shared canvas, and `web/export.js` packages it for downloads. `web/inspector.js` renders editor controls. `web/app.js` owns interaction state and undo.
- `web/source.js` owns the versioned source format, validation, layout, and round-trip serialization. The editor and the Worker use the same compiler.
- `worker/authoring.js` adapts the source contract to the MCP tool. `worker/index.js` handles MCP transport and storage.

Run `npm run check` before pushing. It runs the regression suite, builds the Worker, and checks the generated entry point.
