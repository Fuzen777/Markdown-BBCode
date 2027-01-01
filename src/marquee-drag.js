// ==> Section 1 - Marquee Drag Shared By Visual And Hybrid <==
const START_DISTANCE = 6;
const EDGE_ZONE = 36;
const MIN_EDGE_SPEED = 120; // Pixels per second.
const MAX_EDGE_SPEED = 1100;

// The selection box drawn from the gutter. Its start is pinned to the block it began beside, so it stays there in the document while the editor scrolls.
// `onSelect(top, bottom)` receives the covered span in window coordinates; it may reach past the visible area.
export class MarqueeDrag {
  constructor({ scroller, blocks, onStart, onSelect, edgeScroll = false }) {
    this.scroller = scroller;
    this.blocks = blocks;
    this.onStart = onStart;
    this.onSelect = onSelect;
    this.edgeScroll = edgeScroll;
    this.state = null;
    this.element = document.createElement('div');
    this.element.className = 'block-marquee';
    this.element.hidden = true;
    this.boundScroll = () => { if (this.state?.active) this.update(); };
    this.boundEdgeFrame = time => this.edgeFrame(time);
  }

  begin(event, details = {}) {
    this.end();
    let anchor = null;
    for (const block of this.blocks()) {
      if (anchor && block.getBoundingClientRect().top > event.clientY) break;
      anchor = block;
    }
    this.state = {
      ...details,
      active: false,
      anchor,
      anchorOffset: anchor ? event.clientY - anchor.getBoundingClientRect().top : 0,
      startX: event.clientX,
      startY: event.clientY,
      startScrollLeft: this.scroller.scrollLeft,
      startScrollTop: this.scroller.scrollTop,
      pointerX: event.clientX,
      pointerY: event.clientY,
      edgeFrame: 0,
      edgeTime: 0,
      edgeCarry: 0,
    };
    this.scroller.addEventListener('scroll', this.boundScroll);
  }

  // Blocks above can change height once drawn, so the block itself is followed rather than the scroll distance.
  pinnedStart() {
    const { anchor, anchorOffset, startX, startY, startScrollLeft, startScrollTop } = this.state;
    return {
      x: startX - (this.scroller.scrollLeft - startScrollLeft),
      y: anchor?.isConnected ? anchor.getBoundingClientRect().top + anchorOffset : startY - (this.scroller.scrollTop - startScrollTop),
    };
  }

  move(event) {
    if (!this.state) return;
    this.state.pointerX = event.clientX;
    this.state.pointerY = event.clientY;
    if (!this.state.active) {
      const start = this.pinnedStart();
      if (Math.hypot(event.clientX - start.x, event.clientY - start.y) < START_DISTANCE) return;
      this.state.active = true;
      this.onStart?.();
    }
    this.update();
    if (this.edgeScroll && !this.state.edgeFrame && this.edgeSpeed()) {
      this.state.edgeTime = 0;
      this.state.edgeFrame = requestAnimationFrame(this.boundEdgeFrame);
    }
  }

  update() {
    const view = this.scroller.getBoundingClientRect();
    const start = this.pinnedStart();
    const pointerY = Math.max(view.top, Math.min(this.state.pointerY, view.bottom));
    const top = Math.min(start.y, pointerY);
    const bottom = Math.max(start.y, pointerY);
    const left = Math.max(view.left, Math.min(start.x, this.state.pointerX));
    const right = Math.max(start.x, this.state.pointerX);
    // Only the part inside the editor is drawn, so the box never covers the bars around it.
    const drawnTop = Math.max(top, view.top);
    const drawnBottom = Math.min(bottom, view.bottom);
    Object.assign(this.element.style, {
      left: `${Math.round(left)}px`,
      top: `${Math.round(drawnTop)}px`,
      width: `${Math.round(Math.max(0, right - left))}px`,
      height: `${Math.round(Math.max(0, drawnBottom - drawnTop))}px`,
    });
    this.element.hidden = false;
    this.onSelect(top, bottom);
  }

  // Pixels per second, negative upward. A drag that began near an edge only scrolls once it heads toward that edge.
  edgeSpeed() {
    const view = this.scroller.getBoundingClientRect();
    const { pointerY, startY } = this.state;
    const speedFor = depth => MIN_EDGE_SPEED + (MAX_EDGE_SPEED - MIN_EDGE_SPEED) * Math.min(1, depth / EDGE_ZONE);
    const below = pointerY - (view.bottom - EDGE_ZONE);
    if (below > 0 && pointerY > startY) return speedFor(below);
    const above = view.top + EDGE_ZONE - pointerY;
    if (above > 0 && pointerY < startY) return -speedFor(above);
    return 0;
  }

  edgeFrame(time) {
    if (!this.state) return;
    const speed = this.edgeSpeed();
    if (!speed) { this.state.edgeFrame = 0; this.state.edgeCarry = 0; return; }
    const elapsed = this.state.edgeTime ? Math.min(50, time - this.state.edgeTime) : 0;
    this.state.edgeTime = time;
    // Whole pixels only: a fraction would be rounded away on fast screens.
    this.state.edgeCarry += speed * elapsed / 1000;
    const distance = Math.trunc(this.state.edgeCarry);
    this.state.edgeCarry -= distance;
    if (distance) this.scroller.scrollTop += distance;
    this.state.edgeFrame = requestAnimationFrame(this.boundEdgeFrame);
  }

  end() {
    const { state } = this;
    if (!state) return null;
    cancelAnimationFrame(state.edgeFrame);
    this.scroller.removeEventListener('scroll', this.boundScroll);
    this.state = null;
    this.element.hidden = true;
    return state;
  }

  destroy() {
    this.end();
    this.element.remove();
  }
}
