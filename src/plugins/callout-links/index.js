'use strict';

const {
  collectPublishedNoteRoutes,
  transformCalloutLinksHtml,
} = require('./lib/callout-links.cjs');

let routeCatalog = {
  routes: new Set(),
  routeTitles: new Map(),
  routeAnchors: new Map(),
};

module.exports = {
  setupEleventy(config, context = {}) {
    const settings = context.settings || {};

    config.on('eleventy.before', () => {
      routeCatalog = collectPublishedNoteRoutes();
    });

    if (typeof config.addTransform === 'function') {
      config.addTransform('callout-links-transform', function (content) {
        if (!content || !(this.page?.outputPath || '').endsWith('.html')) return content;
        return transformCalloutLinksHtml(content, {
          currentUrl: this.page?.url || '',
          publishedRoutes: routeCatalog.routes,
          routeTitles: routeCatalog.routeTitles,
          routeAnchors: routeCatalog.routeAnchors,
          calloutTypes: settings.calloutTypes || '',
          enableTitleLinks: settings.enableTitleLinks !== false,
          enableCalloutPreviews: settings.enableCalloutPreviews !== false,
        });
      });
    }
  },
};
