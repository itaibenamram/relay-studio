export function createWorker(assets,authoring) {
  const version = '2026-07-28';
  const json = (value,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'no-store'}});
  const rpc = (id,result)=>json({jsonrpc:'2.0',id,result});
  const fail = (id,code,message,status=200)=>json({jsonrpc:'2.0',id,error:{code,message}},status);

  async function handleMCP(request,env,url) {
    if (request.method!=='POST') return new Response('Use POST',{status:405,headers:{Allow:'POST'}});
    let message;
    try {
      if (Number(request.headers.get('Content-Length'))>100_000) return fail(null,-32600,'Request too large',413);
      const text = await request.text();
      if (text.length>100_000) return fail(null,-32600,'Request too large',413);
      message = JSON.parse(text);
    } catch {
      return fail(null,-32700,'Invalid JSON',400);
    }
    const id = message?.id ?? null;
    if (message?.jsonrpc!=='2.0' || typeof message.method!=='string') return fail(id,-32600,'Invalid JSON-RPC request',400);
    if (message.method.startsWith('notifications/') && !Object.hasOwn(message,'id')) return new Response(null,{status:202});
    if (message.method==='server/discover') return rpc(id,{supportedVersions:[version],capabilities:{tools:{}}});
    if (message.method==='initialize') return rpc(id,{
      protocolVersion:version,capabilities:{tools:{}},serverInfo:{name:'Relay Studio',version:'1.1.0'},
    });
    if (message.method==='ping') return rpc(id,{});
    if (message.method==='tools/list') return rpc(id,{tools:[authoring.tool]});
    if (message.method!=='tools/call') return fail(id,-32601,'Unknown method');
    if (message.params?.name!==authoring.tool.name) return fail(id,-32602,'Unknown tool');
    let project;
    try {
      project = authoring.compile(message.params.arguments);
    } catch (error) {
      return rpc(id,{isError:true,content:[{type:'text',text:error.message}]});
    }
    try {
      const body = JSON.stringify(project);
      const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(body)));
      const diagramId = Array.from(bytes.slice(0,12),byte=>byte.toString(16).padStart(2,'0')).join('');
      await env.BUCKET.put('diagrams/'+diagramId+'.json',body,{httpMetadata:{contentType:'application/json'}});
      const link = new URL('/?diagram='+diagramId,env.RELAY_SITE_ORIGIN ?? url.origin).href;
      return rpc(id,{content:[{type:'text',text:'Open the editable diagram in Relay Studio: '+link}]});
    } catch (error) {
      console.error('Relay: diagram creation failed',error);
      return rpc(id,{isError:true,content:[{type:'text',text:'Could not save the diagram. Try again.'}]});
    }
  }

  return {
    async fetch(request,env) {
      const url = new URL(request.url);
      if (url.pathname==='/mcp') return handleMCP(request,env,url);
      if (request.method!=='GET' && request.method!=='HEAD') return new Response('Method not allowed',{status:405,headers:{Allow:'GET, HEAD'}});
      const id = /^\/api\/diagrams\/([a-f0-9]{24})$/.exec(url.pathname)?.[1];
      if (id) {
        const object = await env.BUCKET.get('diagrams/'+id+'.json');
        if (!object) return json({error:'Diagram not found'},404);
        return new Response(request.method==='HEAD' ? null : object.body,{
          headers:{'Content-Type':'application/json','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'},
        });
      }
      const asset = Object.hasOwn(assets,url.pathname) ? assets[url.pathname] : null;
      if (!asset) return new Response('Not found',{status:404});
      return new Response(request.method==='HEAD' ? null : asset.body,{
        headers:{'Content-Type':asset.type,'Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'},
      });
    },
  };
}
