/* The desktop bridge.
 *
 * Two jobs. The first is the project store: before the interface's own scripts
 * run, this seeds the project and the preferences the shell read from disk, and
 * afterwards it mirrors every write back to those files. The second is the nine
 * endpoints that used to come from serve.py, each answered by a Rust command
 * (docs/analysis.md has the table).
 *
 * This file must load before the rest of the interface, because the interface
 * reads localStorage the moment it parses and the project has to be there by
 * then. In a browser there is no shell to talk to, so everything below the seed
 * is skipped and the web build behaves as it did.
 */
(function () {
  'use strict';

  var tauri = typeof window !== 'undefined' && Boolean(window.__TAURI_INTERNALS__);
  var boot = window.__NORTHSTAR_BOOT__ || null;
  window.northstarDesktop = { running: tauri, backend: tauri };
  // A menu item that only a shell can honour is hidden rather than offered and
  // then doing nothing, which is what the web build would get.
  if (tauri) document.documentElement.classList.add('desktop-shell');

  var PROJECT_KEY = 'northstar-project';
  var PREFIX = 'northstar-';
  // Whether the browser copy has already been written to a file. Without this,
  // deleting a project would bring it back on the next launch from the copy the
  // import deliberately left behind.
  var IMPORTED_KEY = 'northstar-legacy-imported';
  var NOT_SETTINGS = { 'northstar-project': true, 'northstar-firms-map-key': true };
  var store = {
    id: null,
    name: null,
    path: null,
    projects: [],
    folder: ''
  };
  var legacy = null;
  var ready = false;

  function parse(text) {
    try {
      return JSON.parse(text);
    } catch (error) {
      return null;
    }
  }

  function textOf(value) {
    return typeof value === 'string' ? value : JSON.stringify(value);
  }

  /* ------------------------------------------------------------- the seed */

  // The shell injects the same startup payload into every reload. After the
  // first load the browser copy is the current one, so the payload must not
  // replace it, and `resume` says what the reload was for.
  var BOOTED = 'northstar-booted';
  var RESUME = 'northstar-resume';
  var reloaded = sessionStorage.getItem(BOOTED) === '1';
  var resume = parse(sessionStorage.getItem(RESUME) || '') || {};
  sessionStorage.removeItem(RESUME);
  sessionStorage.setItem(BOOTED, '1');

  if (boot && reloaded) {
    store.projects = boot.projects || [];
    store.folder = boot.dataFolder || '';
    store.id = resume.id || null;
    store.path = resume.path || null;
    store.name = resume.name || null;
  }

  if (boot && !reloaded) {
    var keys = (boot.settings && boot.settings.keys) || {};
    Object.keys(keys).forEach(function (key) {
      try {
        localStorage.setItem(key, textOf(keys[key]));
      } catch (error) {}
    });

    if (boot.project) {
      try {
        localStorage.setItem(PROJECT_KEY, JSON.stringify(boot.project));
      } catch (error) {}
      store.projects = boot.projects || [];
      store.folder = boot.dataFolder || '';
    } else {
      var imported =
        String((boot.settings && boot.settings.keys && boot.settings.keys[IMPORTED_KEY]) || '') === '1';
      store.projects = boot.projects || [];
      store.folder = boot.dataFolder || '';
      if (imported) {
        // The file was the authority from the moment the import ran, so a copy
        // left in the browser is history and must not become a project again.
        try {
          localStorage.removeItem(PROJECT_KEY);
        } catch (error) {}
      } else {
        // No project file yet. Batch 0 kept one in this webview's localStorage,
        // and that is the copy worth carrying over, once. It stays where it is
        // so the window opens on it, and the browser copy is never destroyed.
        legacy = localStorage.getItem(PROJECT_KEY);
      }
    }

    if (boot.project) {
      var match = (boot.projects || []).filter(function (entry) {
        return entry.path === boot.projectPath;
      })[0];
      store.id = (match && match.id) || null;
      store.path = boot.projectPath || null;
      store.name = (match && match.name) || boot.project.workspaceName || null;
    }
  }

  if (!tauri) {
    // Opened in a browser: nothing to answer, and serve.py is not here either.
    return;
  }

  var invoke = window.__TAURI_INTERNALS__.invoke.bind(window.__TAURI_INTERNALS__);

  /* ------------------------------------------------------------- the errors */

  function logFrontend(source, message, detail) {
    try {
      invoke('log_frontend_error', {
        source: String(source).slice(0, 64),
        message: String(message).slice(0, 4000),
        detail: String(detail || '').slice(0, 16000)
      }).catch(function () {});
    } catch (error) {}
  }

  window.addEventListener('error', function (event) {
    var error = event.error;
    logFrontend(
      'window.error',
      event.message || (error && error.message) || 'Script error',
      error && error.stack
        ? error.stack
        : event.filename
          ? event.filename + ':' + event.lineno + ':' + event.colno
          : ''
    );
  });

  window.addEventListener('unhandledrejection', function (event) {
    var reason = event.reason;
    logFrontend(
      'unhandledrejection',
      reason && reason.message ? reason.message : String(reason),
      reason && reason.stack ? reason.stack : ''
    );
  });

  /* ------------------------------------------------------- mirror the writes
   *
   * The interface writes localStorage on every change and reads it eagerly.
   * Rather than rewrite those call sites, a write is mirrored: the browser copy
   * stays authoritative for the running window, and the file follows a moment
   * later. Coalescing matters, because a pan across the map saves the project
   * many times a second and each save is a file.
   */

  var projectTimer = 0;
  var settingsTimer = 0;

  function mirrorProject() {
    if (projectTimer) clearTimeout(projectTimer);
    projectTimer = setTimeout(function () {
      projectTimer = 0;
      var document_ = parse(localStorage.getItem(PROJECT_KEY) || '');
      if (!document_ || typeof document_ !== 'object') return;
      setStatus('Saving…');
      invoke('project_save', { document: document_ }).then(function (saved) {
        adopt(saved.entry);
        setStatus('Saved');
      }).catch(function (error) {
        setStatus('Not saved: ' + error);
      });
    }, 400);
  }

  function mirrorSettings() {
    if (settingsTimer) clearTimeout(settingsTimer);
    settingsTimer = setTimeout(flushSettings, 600);
  }

  function flushSettings() {
    if (settingsTimer) {
      clearTimeout(settingsTimer);
      settingsTimer = 0;
    }
    var keys = {};
    for (var index = 0; index < localStorage.length; index += 1) {
      var key = localStorage.key(index);
      if (!key || key.indexOf(PREFIX) !== 0 || NOT_SETTINGS[key]) continue;
      var raw = localStorage.getItem(key);
      if (raw !== null) keys[key] = raw;
    }
    return invoke('settings_save', {
      document: { version: 1, lastProject: store.id || null, keys: keys }
    }).catch(function () {});
  }

  var setItem = Storage.prototype.setItem;
  var removeItem = Storage.prototype.removeItem;
  Storage.prototype.setItem = function (key, value) {
    setItem.call(this, key, value);
    if (!ready || this !== window.localStorage || typeof key !== 'string') return;
    if (key === PROJECT_KEY) mirrorProject();
    else if (key.indexOf(PREFIX) === 0 && !NOT_SETTINGS[key]) mirrorSettings();
  };
  Storage.prototype.removeItem = function (key) {
    removeItem.call(this, key);
    if (!ready || this !== window.localStorage || typeof key !== 'string') return;
    if (key.indexOf(PREFIX) === 0 && !NOT_SETTINGS[key]) mirrorSettings();
  };

  /* ------------------------------------------------------------- the status */

  function setStatus(text) {
    var label = document.getElementById('workspaceSaveLabel');
    if (label) label.textContent = text;
    var dot = document.getElementById('savedDot');
    if (dot) dot.classList.toggle('unsaved', text !== 'Saved');
  }

  function adopt(entry) {
    if (!entry) return;
    store.id = entry.id;
    store.name = entry.name;
    store.path = entry.path;
    var known = store.projects.filter(function (other) {
      return other.id === entry.id;
    })[0];
    if (known) Object.assign(known, entry);
    else store.projects.unshift(entry);
    flushSettings();
  }

  /* ------------------------------------------------------------ the commands */

  function refreshProjects() {
    return invoke('project_list').then(function (list) {
      store.projects = list || [];
      renderProjects();
      return store.projects;
    });
  }

  /** Write any edit still waiting on its timer. */
  function flush() {
    var pending = projectTimer ? saveNow() : Promise.resolve();
    return pending.then(flushSettings);
  }

  /** Reload on another project. Startup is the one loader that keeps every
   *  field, and a reload also empties the last project's undo history. */
  function reloadWith(project, next) {
    ready = false;
    clearTimeout(projectTimer);
    projectTimer = 0;
    if (project) localStorage.setItem(PROJECT_KEY, JSON.stringify(project));
    else localStorage.removeItem(PROJECT_KEY);
    sessionStorage.setItem(RESUME, JSON.stringify(next || {}));
    location.reload();
  }

  function projectFrom(document_) {
    var project = document_ && document_.format === 'NorthStar Project' ? document_.project : document_;
    if (!project || !Array.isArray(project.points)) throw new Error('no waypoints');
    project.points = project.points
      .filter(Boolean)
      .map(function (point) {
        return Object.assign({}, point, {
          id: String(point.id),
          name: String(point.name || 'Point'),
          lat: Number(point.lat),
          lon: Number(point.lon)
        });
      })
      .filter(function (point) {
        return Math.abs(point.lat) <= 90 && Math.abs(point.lon) <= 180;
      });
    return project;
  }

  function show(opened, next) {
    reloadWith(projectFrom(parse(opened.text)), Object.assign({ path: opened.path }, next));
  }

  function openById(id) {
    return flush()
      .then(function () {
        return invoke('project_open', { id: id });
      })
      .then(function (opened) {
        var known = store.projects.filter(function (entry) {
          return entry.id === id;
        })[0];
        show(opened, { id: id, name: known && known.name });
        return opened;
      })
      .catch(function (error) {
        window.northstarApp && window.northstarApp.message('That project did not open: ' + error);
        return null;
      });
  }

  /** Called by the shell when a project is dropped on the window or when a
   *  second launch names one. The shell evaluates this with the path. */
  window.northstarOpenPath = function (path) {
    if (!path) return;
    flush()
      .then(function () {
        return invoke('project_open_path', { path: path });
      })
      .then(function (opened) {
        show(opened, { message: 'Opened ' + opened.path });
      })
      .catch(function (error) {
        window.northstarApp && window.northstarApp.message('That file is not a Northstar project: ' + error);
      });
  };

  function chooseProject() {
    return flush()
      .then(function () {
        return invoke('project_pick');
      })
      .then(function (opened) {
        if (!opened) return null;
        show(opened);
        return opened;
      })
      .catch(function (error) {
        window.northstarApp && window.northstarApp.message('That project did not open: ' + error);
        return null;
      });
  }

  /** Bring a document into a file of its own, leaving the open one as it was. */
  function importDocument(document_) {
    var project = projectFrom(document_);
    return flush()
      .then(function () {
        return invoke('project_forget');
      })
      .then(function () {
        store.id = null;
        return flushSettings();
      })
      .then(function () {
        reloadWith(project, { save: true, message: 'Project imported' });
      });
  }
  window.northstarDesktop.importDocument = importDocument;

  window.northstarClose = function () {
    return flush().finally(function () {
      return invoke('app_quit');
    });
  };

  function saveNow() {
    if (projectTimer) {
      clearTimeout(projectTimer);
      projectTimer = 0;
    }
    var document_ = parse(localStorage.getItem(PROJECT_KEY) || '');
    if (!document_) return Promise.resolve(null);
    return invoke('project_save', { document: document_ }).then(function (saved) {
      adopt(saved.entry);
      setStatus('Saved');
      return saved.entry;
    }).catch(function (error) {
      setStatus('Not saved: ' + error);
      return null;
    });
  }

  function saveCopy() {
    var document_ = parse(localStorage.getItem(PROJECT_KEY) || '');
    if (!document_) return Promise.resolve(null);
    return invoke('project_save_as', { document: document_ }).then(function (saved) {
      if (!saved) return null;
      adopt(saved.entry);
      setStatus('Saved');
      window.northstarApp && window.northstarApp.message('Saved a copy at ' + saved.entry.path);
      return saved.entry;
    }).catch(function (error) {
      window.northstarApp && window.northstarApp.message('That copy was not saved: ' + error);
      return null;
    });
  }

  function newProject() {
    return flush()
      .then(function () {
        return invoke('project_forget');
      })
      .then(function () {
        store.id = null;
        return flushSettings();
      })
      .then(function () {
        reloadWith(null);
      });
  }

  /* ------------------------------------------------------------- the dialog */

  function projectsDialog() {
    return document.getElementById('projectsDialog');
  }

  function closeProjects() {
    var dialog = projectsDialog();
    if (dialog && dialog.open) dialog.close();
  }

  function markImported() {
    try {
      localStorage.setItem(IMPORTED_KEY, '1');
    } catch (error) {}
    flushSettings();
  }

  function when(entry) {
    if (!entry.modified) return '';
    var date = new Date(entry.modified);
    var days = Math.floor((Date.now() - entry.modified) / 86400000);
    if (days <= 0) {
      return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    }
    if (days === 1) return 'Yesterday';
    if (days < 7) return days + ' days ago';
    return date.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
  }

  // The file whose earlier versions the dialog is showing, if any.
  var historyFor = null;

  /** Put an earlier version of a project file back and show it. */
  function restoreVersion(path, backup) {
    // The open project goes to disk first, so the version the restore sets
    // aside is what is on screen. Another project only needs its pending edit.
    var first = path === store.path
      ? saveNow().then(function (entry) {
          if (!entry) throw new Error('the current version could not be saved');
        })
      : flush();
    return first
      .then(function () {
        // An autosave from here on would overwrite the restored file.
        ready = false;
        return invoke('project_restore', { path: path, backup: backup });
      })
      .then(function (opened) {
        var known = store.projects.filter(function (entry) {
          return entry.path === path;
        })[0];
        show(opened, {
          id: known && known.id,
          name: known && known.name,
          message: 'Restored an earlier version'
        });
        return opened;
      })
      .catch(function (error) {
        ready = true;
        window.northstarApp && window.northstarApp.message('That version was not restored: ' + error);
        return null;
      });
  }

  function textButton(className, label, action) {
    var button = document.createElement('button');
    button.type = 'button';
    button.className = className;
    button.textContent = label;
    button.addEventListener('click', action);
    return button;
  }

  function note(text) {
    var paragraph = document.createElement('p');
    paragraph.className = 'projects-empty';
    paragraph.textContent = text;
    return paragraph;
  }

  function showHistory(path, title) {
    var list = document.getElementById('projectsList');
    if (!list) return Promise.resolve();
    historyFor = path;
    return invoke('project_backups', { path: path }).then(function (backups) {
      if (historyFor !== path) return;
      list.textContent = '';
      list.appendChild(textButton('project-history', '← All projects', function () {
        historyFor = null;
        renderProjects();
      }));
      list.appendChild(note(backups && backups.length
        ? 'Earlier versions of ' + title + '. The current one is kept before it is replaced.'
        : 'No earlier versions of ' + title + ' yet.'));
      (backups || []).forEach(function (backup) {
        var item = document.createElement('div');
        item.className = 'project-item';
        var label = document.createElement('span');
        label.className = 'project-row';
        label.textContent = new Date(backup.taken).toLocaleString() + ' · ' +
          backup.points + (backup.points === 1 ? ' waypoint' : ' waypoints');
        var button = textButton('project-history', 'Restore', function () {
          // Two clicks, since the webview has no dependable confirm().
          if (!button.dataset.armed) {
            button.dataset.armed = '1';
            button.textContent = 'Confirm restore';
            return;
          }
          button.disabled = true;
          restoreVersion(path, backup.name).then(function (opened) {
            if (!opened) button.disabled = false;
          });
        });
        item.appendChild(label);
        item.appendChild(button);
        list.appendChild(item);
      });
    }).catch(function (error) {
      window.northstarApp && window.northstarApp.message('The earlier versions could not be read: ' + error);
    });
  }

  function renderProjects() {
    var list = document.getElementById('projectsList');
    if (!list || historyFor) return;
    list.textContent = '';
    // A file opened from elsewhere has no row of its own below.
    var outside = store.path && !store.projects.some(function (entry) {
      return entry.path === store.path;
    });
    if (outside) {
      list.appendChild(textButton('project-history', 'Earlier versions of the open file', function () {
        showHistory(store.path, store.name || 'the open file');
      }));
    }
    if (!store.projects.length) {
      var empty = document.createElement('p');
      empty.className = 'projects-empty';
      empty.textContent = 'No saved projects yet. This one will be saved the first time you change it.';
      list.appendChild(empty);
      return;
    }
    store.projects.forEach(function (entry) {
      var row = document.createElement('button');
      row.type = 'button';
      row.className = 'project-row';
      row.dataset.projectId = entry.id;
      if (entry.id === store.id) row.dataset.current = 'true';

      var mark = document.createElement('span');
      mark.className = 'material-symbols project-row-icon';
      mark.setAttribute('aria-hidden', 'true');
      mark.textContent = entry.id === store.id ? 'folder_open' : 'folder';

      var body = document.createElement('span');
      body.className = 'project-row-body';
      var name = document.createElement('b');
      name.setAttribute('translate', 'no');
      name.textContent = entry.name;
      var detail = document.createElement('small');
      detail.textContent = when(entry) + ' · ' + (entry.bytes / 1024).toFixed(1) + ' KB';
      body.appendChild(name);
      body.appendChild(detail);

      row.appendChild(mark);
      row.appendChild(body);
      row.addEventListener('click', function () {
        openById(entry.id);
      });
      var item = document.createElement('div');
      item.className = 'project-item';
      item.appendChild(row);
      item.appendChild(textButton('project-history', 'History', function () {
        showHistory(entry.path, entry.name);
      }));
      list.appendChild(item);
    });
  }

  function openProjects() {
    var dialog = projectsDialog();
    if (!dialog) return;
    historyFor = null;
    refreshProjects();
    if (!dialog.open) dialog.showModal();
  }

  /* --------------------------------------------------------------- the menu */

  window.northstarFiles = {
    list: refreshProjects,
    open: openById,
    choose: chooseProject,
    save: saveNow,
    saveCopy: saveCopy,
    create: newProject,
    history: showHistory,
    restore: restoreVersion
  };

  /* ---------------------------------------------------------- the about box */

  function aboutDialog() {
    var dialog = document.getElementById('northstarAbout');
    if (dialog) return dialog;
    dialog = document.createElement('dialog');
    dialog.id = 'northstarAbout';
    dialog.setAttribute('aria-labelledby', 'northstarAboutTitle');
    dialog.innerHTML =
      '<div class="dialog-head"><div><span class="eyebrow">ABOUT</span>' +
      '<h2 id="northstarAboutTitle">Northstar Field CAD</h2></div>' +
      '<button class="dialog-close" type="button" data-close-about aria-label="Close">×</button></div>' +
      '<p class="dialog-copy" data-about-version></p>' +
      '<div class="settings-section"><h3>Build</h3>' +
      '<div class="coord-pair"><span>Platform</span><b data-about-platform></b></div>' +
      '<div class="coord-pair"><span>RTKLIB</span><b data-about-rtklib></b></div>' +
      '<div class="coord-pair"><span>Project files</span><b data-about-association></b></div></div>' +
      '<p class="settings-hint" data-about-association-note></p>' +
      '<div class="settings-section"><h3>Logs</h3>' +
      '<p class="settings-hint">Errors and crash reports are written here. The folder opens in your file manager.</p>' +
      '<p class="settings-hint"><code data-about-logs></code></p>' +
      '<p class="settings-hint"><code data-about-crash></code></p>' +
      '<div class="dialog-actions"><button class="secondary-button" id="aboutOpenLogs" type="button">Open log folder</button></div></div>' +
      '<div class="settings-section"><h3>Third-party notices</h3>' +
      '<pre data-about-notices style="max-height:220px;overflow:auto;white-space:pre-wrap;font:10px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace"></pre></div>' +
      '<div class="dialog-actions"><button class="primary-button" type="button" data-close-about>Close</button></div>';
    document.body.appendChild(dialog);
    dialog.addEventListener('click', function (event) {
      if (event.target === dialog) dialog.close();
    });
    dialog.querySelectorAll('[data-close-about]').forEach(function (button) {
      button.addEventListener('click', function () {
        dialog.close();
      });
    });
    return dialog;
  }

  function showAbout() {
    invoke('app_info').then(function (info) {
      var dialog = aboutDialog();
      dialog.querySelector('[data-about-version]').textContent =
        'Version ' + info.version + ' · ' + (info.platform || 'desktop');
      dialog.querySelector('[data-about-platform]').textContent = info.platform || 'desktop';
      dialog.querySelector('[data-about-rtklib]').textContent = info.rtklib || 'not found';
      var mac = String(info.platform || '').indexOf('macos') === 0;
      dialog.querySelector('[data-about-association]').textContent = '.northstar';
      dialog.querySelector('[data-about-association-note]').textContent = mac
        ? 'Finder opens a .northstar file in this app. macOS resolves the compound .northstar.json suffix as public.json, so those files open through File > Open Project.'
        : 'The bundle declares the .northstar and .northstar.json suffixes for direct opening.';
      dialog.querySelector('[data-about-logs]').textContent = info.logFile || info.logDir || '';
      dialog.querySelector('[data-about-crash]').textContent = info.crashFile || '';
      dialog.querySelector('[data-about-notices]').textContent = info.notices || '';
      dialog.querySelector('#aboutOpenLogs').onclick = function () {
        invoke('open_logs').catch(function (error) {
          window.northstarApp &&
            window.northstarApp.message('The log folder did not open: ' + error);
        });
      };
      if (!dialog.open) dialog.showModal();
    }).catch(function (error) {
      window.northstarApp &&
        window.northstarApp.message('The About box could not be read: ' + error);
    });
  }

  /** The native menu calls this. Everything it reaches is the same function
   *  the in-window Project and Tools menus already use. */
  window.northstarMenu = function (action) {
    if (action === 'about') {
      showAbout();
    } else if (action === 'settings') {
      document.getElementById('settingsBtn')?.click();
    } else if (action === 'file.open') {
      chooseProject();
    } else if (action === 'file.recent') {
      openProjects();
    } else if (action === 'file.new') {
      newProject();
    } else if (action === 'file.save') {
      saveNow().then(function (entry) {
        if (entry) window.northstarApp && window.northstarApp.message('Saved ' + entry.path);
      });
    } else if (action === 'file.save-copy') {
      saveCopy();
    } else if (action === 'file.print') {
      if (window.northstarApp && window.northstarApp.printReport) {
        window.northstarApp.printReport();
      } else {
        window.northstarApp && window.northstarApp.message('The report is not ready yet.');
      }
    } else if (action === 'logs') {
      invoke('open_logs').catch(function (error) {
        window.northstarApp && window.northstarApp.message('The log folder did not open: ' + error);
      });
    }
  };

  function ready_() {
    ready = true;
    // An OS open event can arrive before this bridge is parsed. The shell
    // stores it on the window; consume it once the interface is ready.
    if (window.__NORTHSTAR_PENDING_OPEN__) {
      var pendingOpen = window.__NORTHSTAR_PENDING_OPEN__;
      delete window.__NORTHSTAR_PENDING_OPEN__;
      setTimeout(function () {
        window.northstarOpenPath(pendingOpen);
      }, 50);
    }
    var menu = document.getElementById('northStarMenuPanel');
    if (menu) {
      menu.addEventListener('click', function (event) {
        var item = event.target.closest('[data-project-action]');
        if (!item) return;
        var action = item.dataset.projectAction;
        if (action === 'open-project') {
          chooseProject();
        } else if (action === 'open-recent') {
          openProjects();
        } else if (action === 'save-now') {
          saveNow().then(function (entry) {
            if (entry) window.northstarApp && window.northstarApp.message('Saved ' + entry.path);
          });
        } else if (action === 'save-as') {
          saveCopy();
        } else if (action === 'new-project') {
          newProject();
        }
      });
    }

    var dialog = projectsDialog();
    if (dialog) {
      var openButton = document.getElementById('projectsOpen');
      var folderButton = document.getElementById('projectsFolder');
      var newButton = document.getElementById('projectsNew');
      var closeButton = document.getElementById('projectsClose');
      if (openButton) openButton.addEventListener('click', chooseProject);
      if (folderButton) folderButton.addEventListener('click', function () {
        invoke('project_reveal', { path: store.folder }).catch(function () {});
      });
      if (newButton) newButton.addEventListener('click', newProject);
      if (closeButton) closeButton.addEventListener('click', closeProjects);
      dialog.addEventListener('click', function (event) {
        if (event.target === dialog) closeProjects();
      });
    }

    document.getElementById('workspaceSaveLabel') && setStatus(store.path ? 'Saved' : 'Not saved yet');

    if (resume.message) {
      setTimeout(function () {
        window.northstarApp && window.northstarApp.message(resume.message);
      }, 50);
    }
    if (resume.save) saveNow();
    if (reloaded) return;

    // A file association launch passes the project through the boot payload.
    // The window is already showing the last project, so this opens the named
    // file once the interface's importer has finished binding.
    if (boot && boot.openPath) {
      markImported();
      flushSettings();
      setTimeout(function () {
        window.northstarOpenPath(boot.openPath);
      }, 50);
      return;
    }

    if (legacy) {
      var document_ = parse(legacy);
      if (document_ && typeof document_ === 'object') {
        invoke('project_save', { document: document_ }).then(function (saved) {
          adopt(saved.entry);
          setStatus('Saved');
          markImported();
          window.northstarApp && window.northstarApp.message('Saved the project this build kept in the browser');
        }).catch(function () {});
        return;
      }
    }
    // Either there was nothing to carry over or the copy was unusable, and
    // either way the import is spent.
    markImported();
    flushSettings();

    if (!store.projects.length) {
      // First launch with nothing saved: the recent list is the welcome screen.
      setTimeout(openProjects, 300);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', ready_);
  } else {
    ready_();
  }

  /* ------------------------------------------------------- the old endpoints
   *
   * The interface still asks for these paths with fetch, because that is what
   * the web build did. Each one now names the Rust command that answers it, and
   * the query string and the body are read the way serve.py read them. A
   * command that refuses comes back with the status and the sentence the Python
   * proxy used: 409 when RTKLIB is missing, 413 when a file is too large, 415
   * for a closed receiver format, 422 when the engine refused the data, 504 for
   * a timeout.
   */

  var ROUTES = {
    '/api/preflight': function (query) {
      var flag = (query.get('noaa') || '1').toLowerCase();
      return invoke('preflight', { noaa: ['0', 'false', 'no'].indexOf(flag) < 0 });
    },
    '/api/noaa/nearby': function (query) {
      var lat = query.get('lat');
      var lon = query.get('lon');
      var height = query.get('height') || '0';
      if (!lat || !lon || !isFinite(Number(lat)) || !isFinite(Number(lon))) {
        return Promise.reject('Latitude and longitude are required numbers.');
      }
      return invoke('noaa_nearby', {
        lat: Number(lat),
        lon: Number(lon),
        height: Number(height) || 0
      });
    },
    '/api/noaa/station': function (query) {
      return invoke('noaa_station', { id: query.get('id') || '' });
    },
    '/api/noaa/base': function (query) {
      var hours = Number(query.get('hours') || 1);
      var interval = Number(query.get('interval') || 30);
      if (!Number.isInteger(hours) || hours < 1 || hours > 24) {
        return Promise.reject('Hours must be between 1 and 24.');
      }
      if (!Number.isInteger(interval) || [1, 5, 15, 30].indexOf(interval) < 0) {
        return Promise.reject('Interval must be 1, 5, 15 or 30 seconds.');
      }
      return invoke('noaa_base', {
        station: query.get('station') || '',
        date: query.get('date') || '',
        start: query.get('start') || '00:00',
        hours: hours,
        interval: interval
      });
    },
    '/api/rtklib/install/info': function () {
      return invoke('rtklib_install_info');
    },
    '/api/rtklib/install/status': function () {
      return invoke('rtklib_install_status');
    },
    '/api/rtklib/install': function (query, body) {
      var sent = parse(body.text) || {};
      return invoke('rtklib_install', { confirm: sent.confirm === true });
    },
    '/api/rtklib/convert': function (query, body) {
      var name = query.get('name') || 'receiver';
      var format = query.get('format') || '';
      var mtime = Number(query.get('mtime') || 0);
      if (!body.base64) {
        return Promise.reject({ status: 400, message: 'Send the raw receiver file in the request body.' });
      }
      // The bytes travel as base64: an array of forty million numbers would
      // serialize to a string four times the size of the log.
      return invoke('rtklib_convert', {
        name: name.slice(0, 200),
        format: format.slice(0, 20),
        mtime: isFinite(mtime) && mtime > 0 ? mtime : null,
        base64: body.base64
      });
    },
    '/api/rtklib/run': function (query, body) {
      var payload = parse(body.text);
      if (!payload || typeof payload !== 'object') {
        return Promise.reject('The correction request was not readable.');
      }
      return invoke('rtklib_run', { payload: payload });
    }
  };

  function json(status, body) {
    return new Response(JSON.stringify(body), {
      status: status,
      headers: { 'Content-Type': 'application/json; charset=utf-8' }
    });
  }

  /** A command refusal carries the status the web build's proxy used. */
  function refusal(error) {
    var status = error && typeof error === 'object' ? Number(error.status) : 0;
    var message = error && typeof error === 'object' ? error.message : error;
    return json(status >= 400 && status < 600 ? status : 502, {
      ok: false,
      error: String(message === undefined || message === null ? error : message),
      status: status || 502
    });
  }

  /** Read a POST body into either text or base64, whichever it is. */
  function readBody(init) {
    var body = init && init.body;
    if (body === undefined || body === null) return Promise.resolve({ text: '' });
    if (typeof body === 'string') return Promise.resolve({ text: body });
    if (typeof Blob !== 'undefined' && body instanceof Blob) {
      return body.arrayBuffer().then(function (buffer) {
        return { base64: chunkedBase64(new Uint8Array(buffer)) };
      });
    }
    if (typeof ArrayBuffer !== 'undefined' && body instanceof ArrayBuffer) {
      return Promise.resolve({ base64: chunkedBase64(new Uint8Array(body)) });
    }
    if (typeof ArrayBuffer !== 'undefined' && ArrayBuffer.isView(body)) {
      return Promise.resolve({
        base64: chunkedBase64(new Uint8Array(body.buffer, body.byteOffset, body.byteLength))
      });
    }
    return Promise.resolve({ text: String(body) });
  }

  function chunkedBase64(bytes) {
    var chunk = 0x8000;
    var parts = [];
    for (var index = 0; index < bytes.length; index += chunk) {
      parts.push(String.fromCharCode.apply(null, bytes.subarray(index, index + chunk)));
    }
    return btoa(parts.join(''));
  }

  var realFetch = window.fetch.bind(window);

  window.fetch = function (input, init) {
    var url = typeof input === 'string' ? input : input && input.url ? input.url : '';
    if (url.indexOf('/api/') !== 0) {
      return realFetch(input, init);
    }

    var split = url.split('?');
    var path = split[0];
    var query = new URLSearchParams(split[1] || '');
    var route = ROUTES[path];
    if (!route) {
      return Promise.resolve(
        json(404, { ok: false, error: 'Unknown endpoint.', endpoint: path })
      );
    }
    return readBody(init).then(function (body) {
      return route(query, body);
    }).then(
      function (body) {
        return json(200, body);
      },
      refusal
    );
  };

  /* The updater is Rust-side because the interface has no bundler. The window
   * polls `state` for progress instead of listening to a plugin event. */
  window.northstarUpdate = {
    releases: function () { return invoke('update_releases'); },
    installRelease: function (tag) { return flush().then(function () { return invoke('update_install_release', { tag: tag }); }); },
    state: function () {
      return invoke('update_state');
    },
    check: function () {
      return invoke('update_check');
    },
    install: function () {
      return flush().then(function () { return invoke('update_install'); });
    }
  };

  /* Exports are written by the shell. A download from a blob: URL is dropped
   * without a word on macOS, so the shell asks where to save and returns the
   * path, or null when the dialog was cancelled. */
  window.northstarNative = {
    saveExport: function (name, contents, base64) {
      return invoke('export_save', {
        name: String(name),
        contents: String(contents),
        base64: base64 === true
      });
    }
  };
})();
