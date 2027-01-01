// ==> Section 1 - In-Memory Desktop That Logs Every Save <==
// Opens the given files as tabs. `window.safetyDesktop` holds their contents, every save, and whether the app closed.
export async function openFiles(page, documents, mode = 'visual') {
  await page.addInitScript(({ documents, mode }) => {
    let callbackId = 0;
    let revision = 100;
    const callbacks = {};
    const handlers = {};
    const files = Object.fromEntries(documents.map(({ name, content }) => [`C:\\Safety\\${name}`, { path: `C:\\Safety\\${name}`, content, revision: '1' }]));
    const desktop = window.safetyDesktop = {
      files, saves: [], closed: false,
      session: {
        version: 2, activeId: documents[0].name,
        documents: documents.map(({ name, content }) => ({ id: name, name, path: `C:\\Safety\\${name}`, content, savedContent: content, revision: '1', mode, open: true })),
      },
      emit(name, payload = null) { callbacks[handlers[name]]?.({ event: name, payload }); },
    };
    window.isTauri = true;
    window.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: 'main' }, currentWebview: { windowLabel: 'main', label: 'main' } },
      transformCallback(callback) { callbacks[++callbackId] = callback; return callbackId; },
      unregisterCallback(id) { delete callbacks[id]; },
      async invoke(command, options = {}) {
        if (command === 'plugin:event|listen') { handlers[options.event] = options.handler; return ++callbackId; }
        if (command === 'load_session') return structuredClone(desktop.session);
        if (command === 'save_session') { desktop.session = structuredClone(options.session); return; }
        if (command === 'take_pending_paths' || command === 'search_directory' || command === 'list_editor_fonts') return [];
        if (command === 'finish_close') { desktop.closed = true; return; }
        if (command === 'get_theme_preference') return 'dark';
        if (command === 'app_runtime_info') return { version: '0.0.0', isPortable: true, executablePath: '', installStatus: 'portable', dataLocation: 'local', dataFolder: 'C:\\Data', otherDataFolder: '', canUseLocalData: true };
        if (command === 'plugin:fuzen-updater|get_state') return { phase: 'upToDate', mode: 'notify', copyKind: 'portable', canSelfUpdate: true, currentVersion: '0.0.0', targetVersion: null, downloadedBytes: 0, lastCheckedAt: null, idleTimeoutSecs: 30 };
        if (command === 'path_info') return { path: options.path, exists: Boolean(files[options.path]), isDir: false };
        if (command === 'list_directory') return { root: 'C:\\Safety', parent: null, entries: [], truncated: false };
        if (command === 'read_file') {
          if (!files[options.path]) throw { kind: 'missing', message: 'Missing file' };
          return structuredClone(files[options.path]);
        }
        if (command === 'save_file') {
          if ((files[options.path]?.revision ?? null) !== options.expectedRevision) throw { kind: 'conflict', message: 'Changed outside editor' };
          files[options.path] = { path: options.path, content: options.content, revision: String(++revision) };
          desktop.saves.push(options.path);
          return structuredClone(files[options.path]);
        }
        return null;
      },
    };
  }, { documents, mode });
  await page.goto('/');
}

export const savedContent = (page, name) => page.evaluate(path => window.safetyDesktop.files[path]?.content, `C:\\Safety\\${name}`);

/** Asks the window to close, as Windows does. Resolves to whether the app closed. */
export async function closeWindow(page) {
  await page.evaluate(() => window.safetyDesktop.emit('request-close'));
  return page.waitForFunction(() => window.safetyDesktop.closed, undefined, { timeout: 5000 }).then(() => true, () => false);
}
