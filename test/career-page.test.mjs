import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Script } from 'node:vm';
import { buildSync } from 'esbuild';
import { DomUtils, parseDocument } from 'htmlparser2';
import { pageChromeText, siteCompany } from '../src/domain.js';
import { careerPages } from './fixtures/career-pages.mjs';

const bundle = new Script(buildSync({
  entryPoints: [fileURLToPath(new URL('../src/content.js', import.meta.url))],
  bundle: true, write: false, format: 'iife',
}).outputFiles[0].text);

// Only the selector forms used by the static job markup are needed here.
// Keep the browser message handler and the complete readJob path under test.
function fixtureDocument(html) {
  const root = parseDocument(html);
  const matches = (node, selector) => {
    const [simple, attribute, value] = /^([\w.*-]*)(?:\[([\w-]+)(?:="?([-\w/:]+)"?)?\])?$/.exec(selector)?.slice(1) ?? [];
    if (simple === undefined || !DomUtils.isTag(node)) return false;
    const [tag, className] = simple.split('.');
    return (!tag || tag === '*' || node.name === tag) &&
      (!className || (node.attribs.class ?? '').split(/\s+/).includes(className)) &&
      (!attribute || (value === undefined ? Object.hasOwn(node.attribs, attribute) : node.attribs[attribute] === value));
  };
  function selects(node, selector) {
    const parts = selector.trim().split(/\s+/);
    if (!matches(node, parts.pop())) return false;
    for (const part of parts.reverse()) {
      do { node = node.parent; } while (node && !matches(node, part));
      if (!node) return false;
    }
    return true;
  }
  const matchesAny = (node, selectors) => selectors.split(',').some(selector => selects(node, selector));
  function wrap(node) {
    if (!node) return null;
    const selectAll = selectors => DomUtils.findAll(child => matchesAny(child, selectors), node.children).map(wrap);
    return {
      querySelectorAll: selectAll,
      querySelector: selectors => selectAll(selectors)[0] ?? null,
      closest(selectors) {
        for (let current = node; current; current = current.parent) {
          if (matchesAny(current, selectors)) return wrap(current);
        }
        return null;
      },
      getAttribute: name => node.attribs?.[name] ?? null,
      get textContent() { return DomUtils.textContent(node); },
      get innerText() { return DomUtils.textContent(node); },
      get content() { return node.attribs?.content; },
      getRootNode: () => root,
      getClientRects: () => [1],
    };
  }
  const document = wrap(root);
  return Object.assign(document, {
    title: document.querySelector('title').textContent,
    documentElement: document.querySelector('html'),
    addEventListener() {},
  });
}

async function readFixture({ html, url }) {
  const window = { addEventListener() {} };
  window.top = window;
  let listener;
  const chrome = { runtime: {
    id: 'meshjob',
    getURL: path => 'chrome-extension://meshjob/' + path,
    onConnect: { addListener() {} },
    onMessage: { addListener(callback) { listener = callback; } },
  } };
  bundle.runInNewContext({
    window, chrome, document: fixtureDocument(html), location: new URL(url), crypto,
    URL, getComputedStyle: () => ({}), clearTimeout() {}, setTimeout() {},
    MutationObserver: class { observe() {} },
  });
  const result = await new Promise(resolve => {
    assert.equal(listener({ type: 'form:inspect' }, { id: chrome.runtime.id, url: chrome.runtime.getURL('panel.html') }, resolve), true);
  });
  assert.equal(result.ok, true, result.error);
  return result.value.job;
}

for (const page of careerPages) {
  test(`career page | ${page.name}`, async () => {
    const { title, company } = await readFixture(page);
    assert.deepEqual({ title, company, siteCompany: siteCompany(page.siteName), titleIsChrome: pageChromeText(page.title) }, {
      title: page.title, company: page.company, siteCompany: page.siteName ? page.company : '', titleIsChrome: false,
    });
  });
}

test('pageChromeText recognizes unambiguous standalone site chrome', () => {
  const labels = ['Skip to main content', 'Company homepage', 'Company Logo', 'Join our team', 'Search for jobs'];
  assert.deepEqual(labels.filter(label => !pageChromeText(label)), []);
});
