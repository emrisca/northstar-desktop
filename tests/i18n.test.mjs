import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = path => readFileSync(new URL('../src/' + path, import.meta.url), 'utf8');
const LANGUAGES = ['es-MX', 'zh-CN', 'hi', 'ar', 'fr', 'pt-BR'];

function load() {
  const context = { window: {} };
  vm.createContext(context);
  for (const code of LANGUAGES) vm.runInContext(read(`i18n/${code}.js`), context);
  vm.runInContext(read('i18n.js'), context);
  return context.window;
}

test('translations only use placeholders their English text has', () => {
  const { northstarI18nData: data } = load();
  for (const code of LANGUAGES) {
    for (const [key, value] of Object.entries(data[code])) {
      const slots = key.split('{}').length - 1;
      let next = 0;
      for (const [, n] of value.matchAll(/\{(\d*)\}/g)) {
        const slot = n ? Number(n) : ++next;
        assert.ok(slot <= slots, `${code}: "${value}" asks for more than "${key}" has`);
      }
    }
  }
});

test('missing strings stay English and run-time values are kept', () => {
  const { northstarI18n: i18n } = load();
  i18n.setLanguage('es-MX');
  assert.equal(i18n.phrase('Undo'), 'Deshacer');
  assert.equal(i18n.phrase('A sentence nobody translated'), 'A sentence nobody translated');
  assert.equal(i18n.t('Sheet {} of {}', 1, 2), 'Hoja 1 de 2');
  assert.equal(i18n.phrase('Export failed: disk full'), 'Falló la exportación: disk full');
  i18n.setLanguage('en');
  assert.equal(i18n.phrase('Undo'), 'Undo');
});
