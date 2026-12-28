// ==> Section 1 - Wide Tables <==
// A table sits in .table-block > .table-scroll. Its column count becomes a CSS variable, from which style.css works out the width it
// needs: in Page width it first grows into the margins, then .table-scroll scrolls sideways. Node-safe to import.
const scrolling = new Set();
let sizes = null;
let listening = false;

function measure(scroll) {
  const table = scroll.querySelector(':scope > table');
  const overflows = Boolean(table) && table.offsetWidth > scroll.clientWidth + 1;
  scroll.classList.toggle('scrolls', overflows);
  if (overflows) {
    scrolling.add(scroll);
    if (!listening) {
      // Scroll events don't bubble: one capturing listener serves Visual and Hybrid.
      document.addEventListener('scroll', pinHeaders, { capture: true, passive: true });
      listening = true;
    }
    pinHeader(scroll);
  } else if (scrolling.delete(scroll)) scroll.pinned?.cancel();
}

function watch(scroll) {
  sizes ??= new ResizeObserver(entries => { for (const { target } of entries) measure(target.matches('table') ? target.parentElement : target); });
  sizes.observe(scroll);
  sizes.observe(scroll.querySelector(':scope > table'));
}

// ==> Section 2 - Frozen Headers <==
// Headers stick by CSS alone, except in a table that scrolls sideways: its scroller would catch them. There the header row is
// moved by an animation held in place, which leaves the editor's DOM untouched.
function pinHeader(scroll) {
  const editor = scroll.closest('.visual-editor, .hybrid-editor, #visual-editor, #hybrid-editor');
  const table = scroll.querySelector(':scope > table');
  const header = table?.rows[0];
  if (!editor || !header || header.querySelector(':scope > td')) { scroll.pinned?.cancel(); return; }
  const bounds = table.getBoundingClientRect();
  // Collapsed borders put the cells up to a pixel inside the table.
  const offset = Math.max(0, Math.min(editor.getBoundingClientRect().top - bounds.top - 1, bounds.height - header.offsetHeight));
  if (scroll.pinned?.effect.target !== header) {
    scroll.pinned?.cancel();
    scroll.pinned = null;
  }
  if (!offset) { scroll.pinned?.cancel(); return; }
  const frames = [{ transform: `translateY(${offset}px)` }, { transform: `translateY(${offset}px)` }];
  if (!scroll.pinned) scroll.pinned = header.animate(frames, { duration: 1, fill: 'both' });
  else {
    scroll.pinned.effect.setKeyframes(frames);
    if (scroll.pinned.playState === 'idle') scroll.pinned.play();
  }
}

function pinHeaders() {
  for (const scroll of scrolling) {
    if (scroll.isConnected) pinHeader(scroll);
    else scrolling.delete(scroll);
  }
}

// ==> Section 3 - Visual And Hybrid <==
export function tableNodeView({ node }) {
  const dom = document.createElement('div');
  dom.className = 'table-block';
  const scroll = document.createElement('div');
  scroll.className = 'table-scroll';
  const table = document.createElement('table');
  const contentDOM = document.createElement('tbody');
  table.append(contentDOM);
  scroll.append(table);
  dom.append(scroll);
  const setColumns = current => dom.style.setProperty('--table-columns', String(current.firstChild?.childCount || 1));
  setColumns(node);
  watch(scroll);
  return {
    dom,
    contentDOM,
    update(next) {
      if (next.type !== node.type) return false;
      setColumns(next);
      return true;
    },
    ignoreMutation: mutation => mutation.type !== 'selection' && !contentDOM.contains(mutation.target),
    destroy() {
      sizes.unobserve(scroll);
      sizes.unobserve(table);
      scrolling.delete(scroll);
    },
  };
}

// Hybrid grows the whole block, so its controls move along. A table that scrolls sideways can be focused and scrolled by keyboard.
export function layOutPreviewTables(preview) {
  const tables = [...preview.querySelectorAll('.table-scroll > table')];
  for (const table of tables) {
    const scroll = table.parentElement;
    scroll.tabIndex = 0;
    scroll.setAttribute('role', 'region');
    scroll.setAttribute('aria-label', 'Table');
    watch(scroll);
  }
  const columns = preview.querySelector(':scope > .table-block table')?.rows[0]?.cells.length || 0;
  queueMicrotask(() => {
    const block = preview.closest('.hybrid-block');
    if (columns) block?.style.setProperty('--table-columns', String(columns));
    else if (block?.style.getPropertyValue('--table-columns')) block.style.removeProperty('--table-columns');
  });
}
