// Native clipboard events cover keyboard shortcuts and the platform clipboard.
// Copy/cut publish the Markdown synchronously before a cut changes the document.
export function installBlockClipboard({ active, markdown, serialize, cut, paste }) {
  function handle(event) {
    if (!event.clipboardData || !active(event.target)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.type === 'paste') {
      const text = event.clipboardData.getData('text/plain');
      if (text) paste(text);
    } else {
      const data = serialize ? serialize() : { text: markdown() };
      event.clipboardData.setData('text/plain', data.text);
      if (data.dom) event.clipboardData.setData('text/html', data.dom.innerHTML);
      if (event.type === 'cut') cut();
    }
  }
  const events = ['copy', 'cut', 'paste'];
  for (const type of events) document.addEventListener(type, handle, true);
  return () => { for (const type of events) document.removeEventListener(type, handle, true); };
}
