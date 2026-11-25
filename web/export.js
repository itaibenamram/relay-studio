import { esc } from './catalog.js';
import { diagramBox, drawDiagram } from './diagram.js';
import { applyScene,setPlaybackMotion } from './storyboard.js';

export function exportedSVG(project,id,{ grid = true, animated = false, box = diagramBox(project,id) } = {}) {
  const data = animated ? project : { ...project, edges:project.edges.map(edge=>({ ...edge,motion:'off' })) };
  const width = Math.max(360, Math.round(Math.min(2000,box.width)));
  const height = Math.max(1, Math.round(width*box.height/box.width));
  return '<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="' + esc(project.title) + '" width="' + width +
    '" height="' + height + '" viewBox="' + [box.x,box.y,box.width,box.height].join(' ') + '">' +
    drawDiagram(data,id,{ grid,box,allStages:animated }) + '</svg>';
}

export function exportedHTML(project,{ grid = true } = {}) {
  const box = diagramBox(project,undefined,70);
  const scenes = esc(JSON.stringify(project.scenes.map(({title,duration,note})=>({title,duration,note}))));
  return '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>' + esc(project.title) + '</title><style>' +
    '*{box-sizing:border-box}body{margin:0;background:#faf7fb;color:#282039;font:15px system-ui,sans-serif}' +
    'main{margin:auto;max-width:1300px;padding:clamp(12px,4vw,35px)}h1{margin:0 0 .65em;letter-spacing:-.03em}' +
    '#frame{height:min(73vh,800px);display:grid;place-items:center;border:1px solid #e9dfee;border-radius:14px;overflow:hidden;background:#f8f4fb}' +
    '#frame svg{width:100%;height:100%;display:block}#caption{margin:10px 0;color:#574667;line-height:1.5}nav{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:12px 0}' +
    'button{cursor:pointer;font:inherit;border:1px solid #e0d6ef;border-radius:7px;background:white;color:#524269;padding:6px 10px}' +
    'button[aria-current]{background:#6c4cd7;color:white}button:disabled{opacity:.5}#steps{display:flex;flex-wrap:wrap;gap:6px}' +
    '</style><main><h1>' + esc(project.title) + '</h1><div id="frame" data-scenes="' + scenes + '">' +
    exportedSVG(project,project.scenes[0].id,{ grid,box,animated:true }) + '</div><p id="caption" aria-live="polite" hidden></p><nav aria-label="Playback">' +
    '<button id="previous">Previous</button><button id="toggle">Play</button><button id="next">Next</button>' +
    '<button id="restart">Replay</button><span id="steps"></span></nav></main>' +
    '<script>' + applyScene.toString() + ';' + setPlaybackMotion.toString() + ';const stage=document.querySelector("#frame"),svg=stage.querySelector("svg"),' +
    'scenes=JSON.parse(stage.dataset.scenes),caption=document.querySelector("#caption"),prev=document.querySelector("#previous"),next=document.querySelector("#next"),toggle=document.querySelector("#toggle");' +
    'let index=0,running=false,motion=!matchMedia("(prefers-reduced-motion: reduce)").matches,timer;' +
    'const buttons=scenes.map((scene,i)=>{const b=document.createElement("button");b.textContent=scene.title;' +
    'b.onclick=()=>move(i);document.querySelector("#steps").append(b);return b});' +
    'function update(){clearTimeout(timer);toggle.textContent=running?"Pause":"Play";' +
    'setPlaybackMotion(svg,motion);' +
    'if(running)timer=setTimeout(()=>{if(index<scenes.length-1){index++;render()}else{running=false;update()}},scenes[index].duration*1000)}' +
    'function render(restart=false){applyScene(svg,index,true,restart);caption.textContent=scenes[index].note||"";caption.hidden=!scenes[index].note;buttons.forEach((b,i)=>i===index?b.setAttribute("aria-current","step"):b.removeAttribute("aria-current"));' +
    'prev.disabled=index===0;next.disabled=index===scenes.length-1;update()}' +
    'function move(i){if(i<0||i>=scenes.length)return;index=i;running=false;render()}' +
    'function play(){motion=!running;running=!running;update()}' +
    'prev.onclick=()=>move(index-1);next.onclick=()=>move(index+1);toggle.onclick=play;' +
    'document.querySelector("#restart").onclick=()=>{index=0;running=true;motion=true;render(true)};' +
    'document.addEventListener("keydown",event=>{if(event.key==="ArrowRight")move(index+1);' +
    'if(event.key==="ArrowLeft")move(index-1);if(event.key===" "&&!event.target.matches("button")){event.preventDefault();play()}});render();</script></html>';
}
