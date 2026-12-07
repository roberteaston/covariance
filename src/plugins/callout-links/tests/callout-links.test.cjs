'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { createRequire } = require('node:module');
const {
  parseAllowedTypes,
  normalizeRoutePath,
  extractNoteAnchors,
  resolveEmbedSource,
  transformCalloutLinksHtml,
} = require('../lib/callout-links.cjs');

// Load node-html-parser from sibling my-digital-garden if present; otherwise skip DOM-parser tests gracefully
let nhp = null;
for (const candidate of [
  path.resolve(__dirname, '../package.json'),
  path.resolve(__dirname, '../../my-digital-garden/package.json'),
]) {
  try {
    nhp = createRequire(candidate)('node-html-parser');
    break;
  } catch (_) {}
}

function makeAdapter() {
  if (!nhp?.parse) return null;
  return {
    parse: html => nhp.parse(html, { comment: true }),
    convertToAnchor(el, href, attrs) {
      el.tagName = 'a';
      el.setAttribute('href', href);
      for (const [k, v] of Object.entries(attrs)) {
        if (k === 'class') continue;
        el.setAttribute(k, v);
      }
      el.classList.add('cl-source-title-link');
      return el;
    },
  };
}

test('parseAllowedTypes returns null for empty and lowercase Set for configured list', () => {
  assert.equal(parseAllowedTypes(''), null);
  assert.equal(parseAllowedTypes('  , \n '), null);
  assert.deepEqual([...parseAllowedTypes('Definition, QUOTE\nTheorem')], ['definition', 'quote', 'theorem']);
});

test('normalizeRoutePath and extractNoteAnchors handle trailing slashes and block IDs', () => {
  assert.equal(normalizeRoutePath('/notes/algebra/index.html'), '/notes/algebra');
  assert.equal(normalizeRoutePath('notes/algebra/'), '/notes/algebra');
  const anchors = extractNoteAnchors('> [!quote] Newton\n> Body\n\n^quote-newton\n', s => s.toLowerCase());
  assert.equal(anchors.has('quote-newton'), true);
});

test('resolveEmbedSource distinguishes published, same-page, and unpublished/private targets', () => {
  const publishedRoutes = new Set(['/notes/algebra', '/notes/current']);
  const routeTitles = new Map([['/notes/algebra', 'Algebra']]);
  const routeAnchors = new Map([['/notes/algebra', new Set(['def-ring'])]]);

  const makeLink = (href, unresolved = false) => ({
    getAttribute: attr => (attr === 'href' ? href : null),
    classList: { contains: cls => unresolved && cls === 'is-unresolved' },
  });

  // Published target with deployed anchor
  assert.deepEqual(
    resolveEmbedSource(makeLink('/notes/algebra/#^def-ring'), '/notes/current/', publishedRoutes, routeTitles, { routeAnchors }),
    { status: 'published', href: '/notes/algebra/#def-ring', noteTitle: 'Algebra' }
  );

  // Private / unpublished note
  assert.deepEqual(
    resolveEmbedSource(makeLink('/notes/private/#^def-secret'), '/notes/current/', publishedRoutes, routeTitles, { routeAnchors }),
    { status: 'unpublished', href: null, noteTitle: '' }
  );

  // Unresolved link
  assert.deepEqual(
    resolveEmbedSource(makeLink('#', true), '/notes/current/', publishedRoutes, routeTitles, { routeAnchors }),
    { status: 'unpublished', href: null, noteTitle: '' }
  );

  // Same-page embed
  assert.deepEqual(
    resolveEmbedSource(makeLink('/notes/current/#^def-local'), '/notes/current/', publishedRoutes, routeTitles, { routeAnchors }),
    { status: 'same-page', href: null, noteTitle: '' }
  );

  // Published note whose specific anchor is not deployed yet
  assert.deepEqual(
    resolveEmbedSource(makeLink('/notes/algebra/#^def-missing'), '/notes/current/', publishedRoutes, routeTitles, { routeAnchors }),
    { status: 'unpublished', href: null, noteTitle: '' }
  );
});

test('transformCalloutLinksHtml generalizes to all callout types, respects calloutTypes filter, and strips private source links', () => {
  const adapter = makeAdapter();
  if (!adapter) return;

  const html = `<!doctype html><html><body><main class="content">
    <div class="transclusion internal-embed">
      <a class="markdown-embed-link" href="/notes/quotes/#^quote-newton"></a>
      <div class="markdown-embed">
        <div class="callout" data-callout="quote">
          <div class="callout-title"><div class="callout-title-inner">Newton</div></div>
          <div class="callout-content"><p>Shoulders of giants.</p></div>
        </div>
      </div>
    </div>
    <div class="transclusion internal-embed">
      <a class="markdown-embed-link" href="/notes/private/#^note-secret"></a>
      <div class="markdown-embed">
        <div class="callout" data-callout="note">
          <div class="callout-title"><div class="callout-title-inner">Private Note</div></div>
          <div class="callout-content"><p>Embedded snippet.</p></div>
        </div>
      </div>
    </div>
  </main></body></html>`;

  const publishedRoutes = new Set(['/notes/quotes', '/notes/current']);
  const routeTitles = new Map([['/notes/quotes', 'Quotes']]);
  const routeAnchors = new Map([['/notes/quotes', new Set(['quote-newton'])]]);

  // Default: ALL callout types (including quote and note)
  const outAll = transformCalloutLinksHtml(html, {
    adapter,
    currentUrl: '/notes/current/',
    publishedRoutes,
    routeTitles,
    routeAnchors,
  });

  // Published quote embed gets unframed class + clickable <a> title
  assert.match(outAll, /class="transclusion internal-embed cl-callout-embed"/);
  assert.match(outAll, /<a[^>]*class="callout-title-inner cl-source-title-link"[^>]*href="\/notes\/quotes\/#quote-newton"[^>]*>Newton<\/a>/);
  // Private note embed stays visible & unframed, marked unpublished, with dead href stripped
  assert.match(outAll, /data-cl-source-status="unpublished"/);
  assert.doesNotMatch(outAll, /href="\/notes\/private\/#note-secret"/);
  assert.match(outAll, /<div class="callout-title-inner">Private Note<\/div>/);
  // No Folio-specific classes injected
  assert.doesNotMatch(outAll, /folio-default-title/);

  // Restricted calloutTypes: only "definition" -> neither quote nor note is touched
  const outRestricted = transformCalloutLinksHtml(html, {
    adapter,
    currentUrl: '/notes/current/',
    publishedRoutes,
    routeTitles,
    routeAnchors,
    calloutTypes: 'definition',
  });
  assert.match(outRestricted, /data-cl-callout-types="definition"/);
  assert.doesNotMatch(outRestricted, /cl-source-title-link/);
  assert.doesNotMatch(outRestricted, /cl-callout-embed/);
});
