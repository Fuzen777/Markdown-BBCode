// ==> Section 1 - Drawing <==
// Lazy chunk for src/mermaid.js. A diagram is shown as an image inside a shadow root: nothing in it can run, load or link anywhere, its
// IDs can't clash with another diagram's, and the editors' own image tools don't see it.
import mermaid from 'mermaid';
import { createIcon, setButtonIcon } from './icons.js';

const dark = matchMedia('(prefers-color-scheme: dark)');
const CACHE_LIMIT = 60;
const pictures = new Map();
let queue = Promise.resolve();
let nextId = 0;

function configure() {
  const style = getComputedStyle(document.documentElement);
  const token = name => style.getPropertyValue(`--${name}`).trim();
  const [surface, control, border, accent, text] = ['surface', 'control', 'border', 'accent', 'text'].map(token);
  // Charts, branches and mind maps tell their parts apart by color.
  const series = ['tok-number', 'tok-type', 'tok-string', 'tok-variable', 'tok-property', 'tok-diff-del', 'tok-function', 'accent'].map(token);
  const colors = {};
  for (let index = 0; index < 12; index++) {
    const color = series[index % series.length];
    Object.assign(colors, { [`pie${index + 1}`]: color, [`git${index}`]: color, [`gitBranchLabel${index}`]: surface, [`cScale${index}`]: color, [`cScaleLabel${index}`]: surface });
  }
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: 'strict',
    suppressErrorRendering: true,
    theme: 'base',
    fontFamily: token('font-ui') || 'Segoe UI, sans-serif',
    themeVariables: {
      ...colors,
      darkMode: dark.matches, background: surface, mainBkg: control, primaryColor: control, primaryTextColor: text, primaryBorderColor: accent,
      secondaryColor: surface, secondaryTextColor: text, tertiaryColor: surface, tertiaryTextColor: text, tertiaryBorderColor: border,
      lineColor: accent, textColor: text, noteBkgColor: control, noteTextColor: text, noteBorderColor: border, edgeLabelBackground: surface,
      clusterBkg: surface, clusterBorder: border, pieOpacity: '1', pieSectionTextColor: surface, pieStrokeColor: surface, pieOuterStrokeColor: border,
    },
  });
}

async function picture(source) {
  configure();
  const { svg: markup } = await mermaid.render(`mermaid-drawing-${nextId++}`, source);
  const svg = new DOMParser().parseFromString(markup, 'text/html').querySelector('svg');
  const [, , width, height] = (svg.getAttribute('viewBox') || '0 0 600 400').split(/[\s,]+/).map(Number);
  svg.setAttribute('width', width);
  svg.setAttribute('height', height);
  svg.style.maxWidth = '';
  return { url: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(svg))}`, width, height };
}

const cacheKey = source => `${dark.matches}\n${source}`;

export function draw(diagram) {
  const source = diagram.diagramSource;
  const key = cacheKey(source);
  if (pictures.has(key)) { show(diagram, pictures.get(key)); return; }
  // Mermaid draws one diagram at a time.
  queue = queue.then(async () => {
    if (diagram.diagramSource !== source) return;
    if (!pictures.has(key)) {
      const result = await picture(source).catch(error => ({ error: String(error?.message || error) }));
      if (key !== cacheKey(source)) return;
      pictures.set(key, result);
      if (pictures.size > CACHE_LIMIT) pictures.delete(pictures.keys().next().value);
    }
    if (diagram.diagramSource === source) show(diagram, pictures.get(key));
  });
}

dark.addEventListener('change', () => {
  for (const diagram of document.querySelectorAll('.mermaid-diagram')) if (diagram.diagramSource !== undefined) draw(diagram);
  if (zoom?.dialog.open) zoom.dialog.close();
});

function pictureElement({ url, width, height }) {
  const image = new Image(width, height);
  image.alt = 'Mermaid Diagram';
  image.draggable = false;
  image.src = url;
  return image;
}

function show(diagram, result) {
  const block = diagram.closest('.mermaid-block');
  block?.classList.toggle('is-drawn', !result.error);
  if (result.error) {
    const message = document.createElement('p');
    message.className = 'mermaid-error';
    message.textContent = `This diagram can't be drawn.\n${result.error}`;
    diagram.replaceChildren(message);
    return;
  }
  const canvas = document.createElement('div');
  canvas.className = 'mermaid-picture';
  const image = pictureElement(result);
  image.style.cssText = 'display: block; max-width: 100%; height: auto; margin: 0 auto;';
  canvas.attachShadow({ mode: 'open' }).append(image);
  const button = document.createElement('button');
  button.type = 'button';
  setButtonIcon(button, 'open_in_full', 'Zoom Diagram');
  button.onmousedown = event => event.preventDefault();
  button.onclick = event => { event.stopPropagation(); openZoom(result); };
  diagram.replaceChildren(canvas, button);
}

// ==> Section 2 - Zoom <==
let zoom = null;

function createZoom() {
  const dialog = document.createElement('dialog');
  dialog.className = 'diagram-dialog';
  dialog.setAttribute('aria-label', 'Diagram');
  const stage = document.createElement('div');
  stage.className = 'diagram-stage';
  const bar = document.createElement('div');
  bar.className = 'diagram-bar';
  const view = { dialog, stage, image: null, scale: 1, x: 0, y: 0 };

  const place = () => {
    view.image.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.scale})`;
    level.textContent = `${Math.round(view.scale * 100)}%`;
  };
  view.fit = () => {
    const { width, height } = view.image;
    view.scale = Math.min(2, (stage.clientWidth - 48) / width, (stage.clientHeight - 48) / height);
    view.x = (stage.clientWidth - width * view.scale) / 2;
    view.y = (stage.clientHeight - height * view.scale) / 2;
    place();
  };
  // Keeps the point under the pointer (or the middle) where it is.
  const zoomBy = (factor, x = stage.clientWidth / 2, y = stage.clientHeight / 2) => {
    const scale = Math.max(0.1, Math.min(8, view.scale * factor));
    view.x = x - (x - view.x) * (scale / view.scale);
    view.y = y - (y - view.y) * (scale / view.scale);
    view.scale = scale;
    place();
  };
  const textButton = (label, name, action) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    if (name) button.setAttribute('aria-label', name);
    button.onclick = action;
    return button;
  };
  const level = document.createElement('span');
  level.className = 'diagram-level';
  const close = textButton('', null, () => dialog.close());
  close.append(createIcon('close'));
  close.setAttribute('aria-label', 'Close');
  bar.append(textButton('−', 'Zoom Out', () => zoomBy(1 / 1.25)), level, textButton('+', 'Zoom In', () => zoomBy(1.25)), textButton('Fit', null, view.fit), close);
  dialog.append(stage, bar);

  stage.addEventListener('wheel', event => {
    event.preventDefault();
    const bounds = stage.getBoundingClientRect();
    zoomBy(Math.exp(-event.deltaY / 500), event.clientX - bounds.left, event.clientY - bounds.top);
  }, { passive: false });
  stage.addEventListener('pointerdown', event => { if (event.button === 0) stage.setPointerCapture(event.pointerId); });
  stage.addEventListener('pointermove', event => {
    if (!stage.hasPointerCapture(event.pointerId)) return;
    view.x += event.movementX;
    view.y += event.movementY;
    place();
  });
  dialog.addEventListener('keydown', event => {
    const action = { '+': () => zoomBy(1.25), '=': () => zoomBy(1.25), '-': () => zoomBy(1 / 1.25), 0: view.fit }[event.key];
    if (!action || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    action();
  });
  dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
  document.body.append(dialog);
  return view;
}

function openZoom(result) {
  zoom ??= createZoom();
  zoom.image = pictureElement(result);
  zoom.stage.replaceChildren(zoom.image);
  zoom.dialog.showModal();
  zoom.fit();
}
