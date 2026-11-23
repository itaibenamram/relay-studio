import { components, colors, icon, esc } from './catalog.js';
import {
  MIN_SCALE, MAX_SCALE, AREA_MIN_SIZE, AREA_MAX_SIZE, AREA_MIN_PADDING, AREA_MAX_PADDING,
} from './project.js';

function field(label, name, value, placeholder = '', max = 42) {
  return '<label>' + label + '<input class="pane-input" data-field="' + name + '" value="' + esc(value) +
    '" placeholder="' + placeholder + '" maxlength="' + max + '"></label>';
}

function choose(label,name,value,options) {
  return '<label>' + label + '<select aria-label="' + label + '" class="pane-input" data-field="' + name + '">' +
    options.map(([id,title]) => '<option value="' + esc(id) + '"' + (id===value ? ' selected' : '') + '>' +
      esc(title) + '</option>').join('') + '</select></label>';
}

function actions(options) {
  return '<div class="inspector-section"><div class="inspector-actions">' +
    options.map(([id,title,symbol]) => '<button class="button secondary' + (id==='delete' ? ' danger' : '') +
      '" data-inspect-action="' + id + '">' + icon(symbol) + esc(title) + '</button>').join('') + '</div></div>';
}

function inspectorCard(symbol,title,subtitle) {
  return '<div class="selected-card"><span class="selected-icon">' + icon(symbol) +
    '</span><span class="selected-meta"><strong>' + esc(title) + '</strong><small>' + esc(subtitle) + '</small></span></div>';
}

function colorSwatches(current,label) {
  const swatches = Object.entries(colors).map(([id,color])=>
    `<button class="swatch" style="--swatch:${color.left}" data-color="${id}"
      aria-label="${color.label}" title="${color.label}" aria-pressed="${id===current}"></button>`).join('');
  return `<div class="field">Color<div class="swatches" aria-label="${label}">${swatches}</div></div>`;
}

function numberField(label,name,value,min,max) {
  return `<label>${label}<input type="number" class="pane-input" data-field="${name}"
    min="${min}" max="${max}" value="${value}"></label>`;
}

function areaInspector(area,nodes,revealOptions) {
  const members = new Set(area.members);
  const list = nodes.map(node=>`<label class="area-member">
    <input type="checkbox" data-area-member="${esc(node.id)}"${members.has(node.id) ? ' checked' : ''}>
    <span>${esc(node.title)}</span></label>`).join('');
  const dimensions = members.size ?
    numberField('Padding','padding',area.padding,AREA_MIN_PADDING,AREA_MAX_PADDING) :
    '<div class="area-dimensions">' + numberField('Width','width',area.width,AREA_MIN_SIZE,AREA_MAX_SIZE) +
    numberField('Depth','depth',area.depth,AREA_MIN_SIZE,AREA_MAX_SIZE) + '</div>';
  return inspectorCard('area',area.title,members.size + (members.size===1 ? ' component' : ' components')) +
    '<div class="properties">' + field('Label','title',area.title,'Area name',40) +
    colorSwatches(area.color,'Area color') + dimensions + choose('Appears in','reveal',area.reveal,revealOptions) +
    '</div><div class="inspector-section"><h3>Members</h3>' +
    (list ? '<div class="area-members">' + list + '</div>' : '<p class="inspector-note">Add components to the diagram to group them here.</p>') +
    '</div>' + actions([['delete','Remove area','trash']]);
}

export function inspectorMarkup(project,type,item) {
  const revealOptions = project.scenes.map(scene => [scene.id,scene.title]);
  let details;
  if (type === 'node') {
    details = inspectorCard(item.type,item.title,components[item.type].name) + '<div class="properties">' +
      field('Label','title',item.title,'Component name',32) + field('Subtitle','detail',item.detail,'Optional subtitle',48) +
      choose('Component type','type',item.type,Object.entries(components).map(([id,type]) => [id,type.name])) +
      colorSwatches(item.color,'Component color') +
      '<label>Scale (%)<input type="number" class="pane-input" data-field="size" min="' + MIN_SCALE + '" max="' +
        MAX_SCALE + '" value="' + item.size + '"><span class="field-hint">Drag a corner to resize.</span></label>' +
      choose('Appears in','reveal',item.reveal,revealOptions) + '</div>' +
      actions([['connect','Connect','connect'],['duplicate','Duplicate','copy'],['delete','Delete','trash']]);
  } else if (type === 'area') {
    details = areaInspector(item,project.nodes,revealOptions);
  } else if (type === 'edge') {
    const from = project.nodes.find(node => node.id === item.from);
    const to = project.nodes.find(node => node.id === item.to);
    details = inspectorCard('connect',item.title || 'Connection',from.title + ' → ' + to.title) + '<div class="properties">' +
      field('Label','title',item.title,'Optional label',38) +
      choose('Signal','kind',item.kind,[['request','Request'],['event','Event'],['response','Response']]) +
      choose('Motion','motion',item.motion,[['flow','Moving packets'],['off','Still']]) +
      choose('Route','route',item.route,[['angled','Angled'],['straight','Straight']]) +
      choose('Appears in','reveal',item.reveal,revealOptions) + '</div>' +
      actions([['reverse','Reverse','connect'],['delete','Delete','trash']]);
  } else {
    const index = project.scenes.indexOf(item);
    details = inspectorCard('film',item.title,'Scene ' + (index+1) + ' of ' + project.scenes.length) + '<div class="properties">' +
      field('Scene title','title',item.title,'Scene name',32) +
      '<label>Duration (seconds)<input type="number" class="pane-input" data-field="duration" min="1" max="60" value="' + item.duration + '"></label>' +
      '</div><div class="inspector-section"><h3>Scene visibility</h3><p class="inspector-note">Set “Appears in” on a component, connection, or area to reveal it in that scene.</p></div>' +
      (project.scenes.length > 1 ? '<div class="properties">' + actions([['delete','Delete scene','trash']]) + '</div>' : '');
  }
  return details;
}
