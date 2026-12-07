'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');

function resolveHostDependency(name) {
  const candidates = [process.cwd(), __dirname, path.resolve(__dirname, '..')];
  for (const base of candidates) {
    try {
      const req = createRequire(path.join(base, 'package.json'));
      return req(name);
    } catch (_) {}
  }
  return null;
}

function parseAllowedTypes(raw) {
  if (!raw) return null;
  if (raw instanceof Set) return raw.size ? raw : null;
  const list = Array.isArray(raw) ? raw : String(raw).split(/[,\n\r]+/);
  const set = new Set(list.map(v => String(v || '').trim().toLowerCase()).filter(Boolean));
  return set.size ? set : null;
}

function createHtmlAdapter() {
  const nhp = resolveHostDependency('node-html-parser');
  if (nhp?.parse) {
    return {
      parse(html) {
        return nhp.parse(html, { comment: true });
      },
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
  const linkedom = resolveHostDependency('linkedom');
  if (linkedom?.parseHTML) {
    return {
      parse(html) {
        const { document } = linkedom.parseHTML(html);
        return {
          querySelectorAll(sel) {
            return [...document.querySelectorAll(sel)];
          },
          querySelector(sel) {
            return document.querySelector(sel);
          },
          toString() {
            return document.toString();
          },
        };
      },
      convertToAnchor(el, href, attrs) {
        const doc = el.ownerDocument;
        const anchor = doc.createElement('a');
        for (const attr of [...el.attributes]) {
          anchor.setAttribute(attr.name, attr.value);
        }
        anchor.setAttribute('href', href);
        for (const [k, v] of Object.entries(attrs)) {
          if (k === 'class') continue;
          anchor.setAttribute(k, v);
        }
        anchor.classList.add('cl-source-title-link');
        while (el.firstChild) anchor.appendChild(el.firstChild);
        el.replaceWith(anchor);
        return anchor;
      },
    };
  }
  return null;
}

function elementChildren(el) {
  if (!el) return [];
  if (Array.isArray(el.children) && el.children.length >= 0) {
    return el.children.filter(c => c && c.nodeType === 1);
  }
  return [...(el.childNodes || [])].filter(c => c && c.nodeType === 1);
}

function normalizeRoutePath(rawPath) {
  if (!rawPath || typeof rawPath !== 'string') return '';
  let decoded = rawPath.split('#')[0].split('?')[0].trim();
  try {
    decoded = decodeURI(decoded);
  } catch (_) {}
  if (!decoded.startsWith('/')) decoded = `/${decoded}`;
  decoded = decoded.replace(/\/{2,}/g, '/');
  if (decoded.length > 1 && decoded.endsWith('/index.html')) {
    decoded = decoded.slice(0, -'/index.html'.length) || '/';
  }
  if (decoded.length > 1 && decoded.endsWith('/')) {
    decoded = decoded.slice(0, -1);
  }
  return decoded;
}

function fallbackSlugify(value) {
  return String(value)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function parseFrontmatterFallback(text) {
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!match) return {};
  const raw = match[1].trim();
  if (raw.startsWith('{') && raw.endsWith('}')) {
    try {
      return JSON.parse(raw);
    } catch (_) {}
  }
  const data = {};
  for (const line of raw.split(/\r?\n/)) {
    const idx = line.indexOf(':');
    if (idx <= 0) continue;
    const key = line.slice(0, idx).trim();
    let val = line.slice(idx + 1).trim();
    if (val === 'true') val = true;
    else if (val === 'false') val = false;
    else if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    data[key] = val;
  }
  return data;
}

function walkMarkdownFiles(dir) {
  if (!dir || !fs.existsSync(dir)) return [];
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkMarkdownFiles(full));
    } else if (/\.md$/i.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

function extractNoteAnchors(content, slugify) {
  const anchors = new Set();
  if (!content || typeof content !== 'string') return anchors;

  const add = id => {
    if (!id) return;
    anchors.add(id);
    anchors.add(id.toLowerCase());
  };

  let match;
  const braceIdRegex = /\{[ \t]*#([a-zA-Z0-9-]+)[ \t]*\}/g;
  while ((match = braceIdRegex.exec(content)) !== null) {
    add(match[1]);
  }

  const caretIdRegex = /(?:^|[\s>])\^([a-zA-Z0-9-]+)(?=[ \t]*\r?$|\s)/gm;
  while ((match = caretIdRegex.exec(content)) !== null) {
    add(match[1]);
  }

  const htmlIdRegex = /\bid=["']([a-zA-Z0-9_-]+)["']/gi;
  while ((match = htmlIdRegex.exec(content)) !== null) {
    add(match[1]);
  }

  const headingRegex = /^[ \t]*#{1,6}[ \t]+(.+?)[ \t]*#*[ \t]*$/gm;
  while ((match = headingRegex.exec(content)) !== null) {
    const slug = slugify(match[1]);
    if (slug) add(slug);
  }

  return anchors;
}

function collectPublishedNoteRoutes(options = {}) {
  const notesDir = path.resolve(options.notesDir || 'src/site/notes');
  const routes = new Set();
  const routeTitles = new Map();
  const routeAnchors = new Map();

  const matter = resolveHostDependency('gray-matter');
  const slugifyDep = resolveHostDependency('@sindresorhus/slugify');
  const slugify = typeof slugifyDep === 'function' ? slugifyDep : fallbackSlugify;

  for (const file of walkMarkdownFiles(notesDir)) {
    let data = {};
    let content = '';
    try {
      content = fs.readFileSync(file, 'utf8');
      if (matter) {
        try {
          let matterOptions;
          const matterOptsPath = path.resolve('src/helpers/matterOptions.js');
          if (fs.existsSync(matterOptsPath)) matterOptions = require(matterOptsPath);
          data = matter(content, matterOptions).data || {};
        } catch (_) {
          data = parseFrontmatterFallback(content);
        }
      } else {
        data = parseFrontmatterFallback(content);
      }
    } catch (_) {
      continue;
    }

    if (data['dg-publish'] === false) continue;

    const baseName = path.basename(file, path.extname(file));
    const relPath = path.relative(notesDir, file).replace(/\\/g, '/').replace(/\.md$/i, '');
    const tags = Array.isArray(data.tags)
      ? data.tags
      : typeof data.tags === 'string'
        ? data.tags.split(/[,\s]+/).map(t => t.replace(/^#/, '').trim()).filter(Boolean)
        : [];
    const fallbackRoute = '/' + relPath.split('/').filter(Boolean).map(seg => slugify(seg)).join('/') + '/';
    const permalink = data['dg-home'] === true || tags.includes('gardenEntry')
      ? '/'
      : (typeof data['dg-permalink'] === 'string' && data['dg-permalink'].trim()
        ? data['dg-permalink'].trim()
        : typeof data.permalink === 'string' && data.permalink.trim()
          ? data.permalink.trim()
          : fallbackRoute);

    const normalized = normalizeRoutePath(permalink);
    if (!normalized) continue;
    routes.add(normalized);
    routeTitles.set(normalized, (typeof data.title === 'string' && data.title.trim()) || baseName);
    routeAnchors.set(normalized, extractNoteAnchors(content, slugify));
  }

  return { routes, routeTitles, routeAnchors };
}

function getOwnedWholeCallout(embedEl, allowedTypes = null) {
  const children = elementChildren(embedEl);
  const embedContent = children.find(c => c.classList?.contains('markdown-embed'));
  if (!embedContent) return null;

  const contentChildren = elementChildren(embedContent);
  let callout = null;
  if (contentChildren.length === 1 && contentChildren[0].classList?.contains('callout')) {
    callout = contentChildren[0];
  } else if (
    contentChildren.length === 2 &&
    contentChildren[0].classList?.contains('markdown-embed-title') &&
    contentChildren[1].classList?.contains('callout')
  ) {
    callout = contentChildren[1];
  }
  if (!callout) return null;

  const type = (callout.getAttribute('data-callout') || '').trim().toLowerCase();
  if (!type) return null;
  if (allowedTypes && !allowedTypes.has(type)) return null;
  return { callout, type };
}

function normalizeFragment(rawHash) {
  if (!rawHash || typeof rawHash !== 'string') return '';
  let hash = rawHash.startsWith('#') ? rawHash.slice(1) : rawHash;
  if (hash.startsWith('^')) hash = hash.slice(1);
  return hash ? `#${hash}` : '';
}

function resolveEmbedSource(sourceLink, currentPageUrl, publishedRoutes, routeTitles, options = {}) {
  const { routeAnchors = null } = options;

  if (!sourceLink || sourceLink.classList?.contains('is-unresolved')) {
    return { status: 'unpublished', href: null, noteTitle: '' };
  }
  const rawHref = (sourceLink.getAttribute('href') || '').trim();
  if (!rawHref || rawHref === '#') {
    return { status: 'unpublished', href: null, noteTitle: '' };
  }

  let parsed;
  try {
    const base = `https://garden.local${currentPageUrl && currentPageUrl.startsWith('/') ? currentPageUrl : `/${currentPageUrl || ''}`}`;
    parsed = new URL(rawHref, base);
  } catch (_) {
    return { status: 'unpublished', href: null, noteTitle: '' };
  }

  if (parsed.origin !== 'https://garden.local') {
    return { status: 'unpublished', href: null, noteTitle: '' };
  }

  const targetPath = normalizeRoutePath(parsed.pathname);
  if (!targetPath || targetPath === '/404' || targetPath === '/404.html') {
    return { status: 'unpublished', href: null, noteTitle: '' };
  }

  if (currentPageUrl) {
    const currentPath = normalizeRoutePath(currentPageUrl);
    if (currentPath && targetPath === currentPath) {
      return { status: 'same-page', href: null, noteTitle: '' };
    }
  }

  if (publishedRoutes && publishedRoutes.size > 0 && !publishedRoutes.has(targetPath)) {
    return { status: 'unpublished', href: null, noteTitle: '' };
  }

  const hash = normalizeFragment(parsed.hash);
  const fragmentId = hash ? hash.slice(1) : '';
  if (fragmentId && routeAnchors?.has?.(targetPath)) {
    const anchors = routeAnchors.get(targetPath);
    if (anchors && !anchors.has(fragmentId) && !anchors.has(fragmentId.toLowerCase())) {
      return { status: 'unpublished', href: null, noteTitle: '' };
    }
  }

  const pathPart = parsed.pathname || '/';
  const href = `${pathPart}${hash}`;
  const noteTitle = routeTitles?.get?.(targetPath) || '';
  return { status: 'published', href, noteTitle };
}

function transformCalloutLinksHtml(html, options = {}) {
  if (!html || typeof html !== 'string') return html;

  const adapter = options.adapter || createHtmlAdapter();
  if (!adapter) return html;

  const {
    currentUrl = '',
    publishedRoutes = null,
    routeTitles = null,
    routeAnchors = null,
    calloutTypes = '',
    enableTitleLinks = true,
    enableCalloutPreviews = true,
  } = options;

  const allowedTypes = parseAllowedTypes(calloutTypes);
  const hasCalloutMarkup = html.includes('data-callout');
  const needsBodyConfig = html.includes('<body');
  if (!hasCalloutMarkup && !needsBodyConfig) return html;

  const root = adapter.parse(html);
  let changed = false;

  const body = root.querySelector('body');
  if (body) {
    if (allowedTypes) {
      body.setAttribute('data-cl-callout-types', [...allowedTypes].join(','));
      changed = true;
    }
    if (enableTitleLinks === false) {
      body.setAttribute('data-cl-title-links', 'false');
      changed = true;
    }
    if (enableCalloutPreviews === false) {
      body.setAttribute('data-cl-callout-previews', 'false');
      changed = true;
    }
  }

  if (hasCalloutMarkup) {
    for (const embedEl of root.querySelectorAll('.transclusion.internal-embed')) {
      const owned = getOwnedWholeCallout(embedEl, allowedTypes);
      if (!owned) continue;

      if (!embedEl.classList.contains('cl-callout-embed')) {
        embedEl.classList.add('cl-callout-embed');
        changed = true;
      }

      if (enableTitleLinks === false) continue;

      const { callout, type } = owned;
      const titleEl = elementChildren(callout).find(c => c.classList?.contains('callout-title'));
      const titleInner = titleEl && elementChildren(titleEl).find(c => c.classList?.contains('callout-title-inner'));
      if (!titleInner) continue;

      const sourceLink = elementChildren(embedEl).find(c => c.classList?.contains('markdown-embed-link'));
      const resolved = resolveEmbedSource(sourceLink, currentUrl, publishedRoutes, routeTitles, {
        routeAnchors,
      });

      if (resolved.status !== 'published') {
        embedEl.setAttribute('data-cl-source-status', resolved.status);
        if (resolved.status === 'unpublished' && sourceLink) {
          sourceLink.removeAttribute('href');
          sourceLink.setAttribute('aria-hidden', 'true');
        }
        changed = true;
        continue;
      }

      if (titleInner.classList.contains('cl-source-title-link')) {
        continue;
      }

      const tooltip = resolved.noteTitle
        ? `Open ${type} in ${resolved.noteTitle}`
        : `Open ${type} in source note`;

      const hasNestedAnchor = Boolean(titleInner.querySelector?.('a'));
      if (hasNestedAnchor || (titleInner.tagName || '').toLowerCase() === 'a') {
        titleInner.classList.add('cl-source-title-link');
        titleInner.setAttribute('role', 'link');
        titleInner.setAttribute('tabindex', '0');
        titleInner.setAttribute('data-callout-source', resolved.href);
        titleInner.setAttribute('title', tooltip);
      } else {
        adapter.convertToAnchor(titleInner, resolved.href, {
          'data-callout-source': resolved.href,
          'title': tooltip,
        });
      }
      changed = true;
    }
  }

  return changed ? root.toString() : html;
}

module.exports = {
  parseAllowedTypes,
  normalizeRoutePath,
  extractNoteAnchors,
  collectPublishedNoteRoutes,
  getOwnedWholeCallout,
  resolveEmbedSource,
  transformCalloutLinksHtml,
};
