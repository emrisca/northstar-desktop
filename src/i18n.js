/*
 * Interface languages. The English text in the markup and scripts is the key:
 * src/i18n/<code>.js maps it to a translation, and anything missing stays English.
 * A "{}" in a key stands for text filled in at run time; "{2}" in a translation
 * picks the second one. Text the app puts on the page is translated as it
 * appears, so only canvas drawing (the plan sheet) needs to call t() itself.
 * Mark user data with translate="no" to leave it alone.
 */
(() => {
  const LANGUAGES = [['en', 'English'], ['es-MX', 'Español (México)'], ['zh-CN', '简体中文'], ['hi', 'हिन्दी'], ['ar', 'العربية'], ['fr', 'Français'], ['pt-BR', 'Português (Brasil)']];
  const KEY = 'northstar-language';
  const data = window.northstarI18nData || (window.northstarI18nData = {});

  const supported = code => LANGUAGES.some(([id]) => id === code);
  const fromSystem = () => {
    const prefs = typeof navigator === 'undefined' ? [] : navigator.languages || [];
    for (const pref of prefs) {
      const base = String(pref).split('-')[0].toLowerCase();
      const hit = LANGUAGES.find(([id]) => id.split('-')[0] === base);
      if (hit) return hit[0];
    }
    return 'en';
  };
  let saved = null;
  try { saved = localStorage.getItem(KEY); } catch {}
  let lang = supported(saved) ? saved : fromSystem();

  const fill = (template, args) => {
    let next = 0;
    return template.replace(/\{(\d*)\}/g, (all, n) => String(args[n ? n - 1 : next++] ?? ''));
  };
  const t = (key, ...args) => {
    const found = lang !== 'en' && data[lang] && data[lang][key];
    return args.length ? fill(found || key, args) : found || key;
  };

  // Keys with placeholders, compiled once per language. The longest literal
  // text goes first, so a specific sentence wins over a generic one.
  const patterns = {};
  const cache = new Map();
  const compile = () => patterns[lang] || (patterns[lang] = Object.keys(data[lang] || {})
    .filter(key => key.includes('{}'))
    .map(key => {
      const parts = key.split('{}');
      return { key, head: parts[0], size: parts.join('').length, regex: new RegExp('^' + parts.map(p => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('([\\s\\S]*?)') + '$') };
    })
    .filter(p => (p.key.match(/[A-Za-z]/g) || []).length >= 3)
    .sort((a, b) => b.size - a.size));

  // Translate a whole run of page text, keeping its surrounding spaces.
  function phrase(source) {
    if (lang === 'en' || !data[lang] || !/[A-Za-z]/.test(source)) return source;
    const body = source.replace(/\s+/g, ' ').trim();
    let out = data[lang][body];
    if (out === undefined) {
      const key = lang + '\n' + body;
      out = cache.get(key);
      if (out === undefined) {
        out = null;
        for (const p of compile()) {
          if (p.head && !body.startsWith(p.head)) continue;
          const match = p.regex.exec(body);
          if (!match) continue;
          out = fill(data[lang][p.key], match.slice(1).map(part => data[lang][part.trim()] ? part.replace(part.trim(), data[lang][part.trim()]) : part));
          break;
        }
        if (cache.size > 4000) cache.clear();
        cache.set(key, out);
      }
      if (out === null) return source;
    }
    return /^\s*/.exec(source)[0] + out + /\s*$/.exec(source)[0];
  }

  const api = window.northstarI18n = {
    t, phrase, languages: LANGUAGES,
    get language() { return lang; },
    get rtl() { return lang === 'ar'; },
    setLanguage(code) {
      if (!supported(code)) return;
      lang = code;
      try { localStorage.setItem(KEY, code); } catch {}
      if (typeof document !== 'undefined' && document.documentElement) apply();
    }
  };
  if (typeof document === 'undefined' || !document.documentElement) return;

  const ATTRIBUTES = ['title', 'placeholder', 'aria-label', 'alt'];
  const SKIP = 'script,style,textarea,code,kbd,.material-symbols,[translate="no"],[contenteditable="true"]';
  const seen = new WeakMap(); // node or element -> { name: { en, out } }

  const record = (node, name, current) => {
    let store = seen.get(node);
    if (!store) seen.set(node, store = {});
    let entry = store[name];
    // Anything other than our own last output is new English from the app.
    if (!entry || current !== entry.out) entry = store[name] = { en: current, out: current };
    entry.out = phrase(entry.en);
    return entry;
  };
  function textNode(node) {
    const parent = node.parentElement;
    if (!parent || parent.closest(SKIP)) return;
    const current = node.nodeValue;
    if (lang === 'en' && !seen.has(node)) return;
    const entry = record(node, 'text', current);
    // An option without a value submits its text, which must stay English.
    if (parent.tagName === 'OPTION' && !parent.hasAttribute('value') && entry.out !== current) parent.setAttribute('value', entry.en);
    if (entry.out !== current) node.nodeValue = entry.out;
  }
  function attribute(element, name) {
    const current = element.getAttribute(name);
    if (current === null || element.closest('[translate="no"]')) return;
    if (lang === 'en' && !seen.has(element)) return;
    const entry = record(element, name, current);
    if (entry.out !== current) element.setAttribute(name, entry.out);
  }
  function walk(node) {
    if (node.nodeType === 3) return textNode(node);
    if (node.nodeType !== 1) return;
    ATTRIBUTES.forEach(name => node.hasAttribute(name) && attribute(node, name));
    for (let child = node.firstChild; child; child = child.nextSibling) walk(child);
  }
  function apply() {
    const root = document.documentElement;
    root.lang = lang;
    // Only text direction flips; the layout stays put so dragging and the map
    // keep working. See i18n.css.
    root.dataset.rtl = String(api.rtl);
    walk(root);
    const note = document.getElementById('settingLanguageNote');
    if (note) note.hidden = lang === 'en';
    const select = document.getElementById('settingLanguage');
    if (select) select.value = lang;
    nativeMenu();
  }

  // The desktop menu is built in Rust; hand it the labels for this language.
  let menuLanguage = 'en';
  function nativeMenu() {
    const invoke = window.__TAURI_INTERNALS__ && window.__TAURI_INTERNALS__.invoke;
    if (!invoke || menuLanguage === lang) return;
    menuLanguage = lang;
    invoke('menu_labels', { labels: data[lang] || {} }).catch(() => {});
  }

  function settingsControl() {
    const select = document.getElementById('settingLanguage');
    if (!select) return;
    select.replaceChildren(...LANGUAGES.map(([id, name]) => new Option(name, id, false, id === lang)));
    select.addEventListener('change', () => api.setLanguage(select.value));
  }

  new MutationObserver(changes => {
    for (const change of changes) {
      if (change.type === 'characterData') textNode(change.target);
      else if (change.type === 'attributes') attribute(change.target, change.attributeName);
      else change.addedNodes.forEach(walk);
    }
  }).observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRIBUTES });

  for (const name of ['alert', 'confirm', 'prompt']) {
    const native = window[name];
    if (typeof native === 'function') window[name] = (message, ...rest) => native.call(window, phrase(String(message ?? '')), ...rest);
  }

  apply();
  document.addEventListener('DOMContentLoaded', () => { settingsControl(); apply(); });
})();
