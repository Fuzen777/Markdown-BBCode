// ==> Section 1 - Copy Link Button On Hovered Headings <==
import { slugifyHeading } from './heading-links.js';
import { setButtonIcon } from './icons.js';

const HEADINGS = ':is(#visual-editor .tiptap, #hybrid-editor .hybrid-preview) :is(h1, h2, h3, h4, h5, h6)';
const LABEL = 'Copy Heading Link';

// One floating button serves every heading, so documents get no extra elements.
export function installHeadingAnchor(host, copyText) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'heading-anchor';
  button.tabIndex = -1;
  button.hidden = true;
  setButtonIcon(button, 'tag', LABEL);
  document.body.append(button);
  let heading = null;
  let copiedTimer = null;

  const hide = () => {
    heading = null;
    button.hidden = true;
  };
  const reset = () => {
    clearTimeout(copiedTimer);
    button.classList.remove('copied');
    button.dataset.tooltip = LABEL;
  };
  const show = target => {
    // Headings drawn from a raw HTML block have no anchor in the outline.
    if (!slugifyHeading(target.textContent) || target.closest('.html-block')) { hide(); return; }
    if (heading !== target) reset();
    heading = target;
    const text = document.createRange();
    text.selectNodeContents(target);
    const line = [...text.getClientRects()].at(-1) || target.getBoundingClientRect();
    const bounds = host.getBoundingClientRect();
    button.hidden = false;
    button.style.left = `${Math.round(Math.min(line.right + 6, bounds.right - button.offsetWidth - 8))}px`;
    button.style.top = `${Math.round(line.top + line.height / 2 - button.offsetHeight / 2)}px`;
  };

  button.onmousedown = event => event.preventDefault();
  button.onclick = async () => {
    if (!heading) return;
    await copyText(`#${slugifyHeading(heading.textContent)}`);
    button.classList.add('copied');
    button.dataset.tooltip = 'Copied';
    clearTimeout(copiedTimer);
    copiedTimer = setTimeout(reset, 1200);
  };
  document.addEventListener('pointermove', event => {
    if (event.target === button || button.contains(event.target)) return;
    const target = event.buttons ? null : event.target.closest?.(HEADINGS);
    if (target) show(target);
    else if (heading) hide();
  });
  document.addEventListener('scroll', hide, true);
  document.addEventListener('keydown', hide, true);
  window.addEventListener('resize', hide);
}
