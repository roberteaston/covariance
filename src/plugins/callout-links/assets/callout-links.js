(function () {
  "use strict";

  function parseAllowedTypes() {
    var raw = document.body && document.body.getAttribute("data-cl-callout-types");
    if (!raw || !raw.trim()) return null;
    var set = new Set(
      raw
        .split(/[,\n\r]+/)
        .map(function (v) { return v.trim().toLowerCase(); })
        .filter(Boolean)
    );
    return set.size ? set : null;
  }

  function isTitleLinksEnabled() {
    return !(document.body && document.body.getAttribute("data-cl-title-links") === "false");
  }

  function isCalloutPreviewsEnabled() {
    return !(document.body && document.body.getAttribute("data-cl-callout-previews") === "false");
  }

  function normalizeRoutePath(rawPath) {
    if (!rawPath || typeof rawPath !== "string") return "";
    var clean = rawPath.split("#")[0].split("?")[0].trim();
    try {
      clean = decodeURI(clean);
    } catch (_) {}
    if (!clean.startsWith("/")) clean = "/" + clean;
    clean = clean.replace(/\/{2,}/g, "/");
    if (clean.length > 1 && clean.endsWith("/index.html")) {
      clean = clean.slice(0, -"/index.html".length) || "/";
    }
    if (clean.length > 1 && clean.endsWith("/")) {
      clean = clean.slice(0, -1);
    }
    return clean;
  }

  function directChildrenByClass(parent, className) {
    if (!parent || !parent.children) return [];
    var out = [];
    for (var i = 0; i < parent.children.length; i++) {
      var child = parent.children[i];
      if (child.classList && child.classList.contains(className)) out.push(child);
    }
    return out;
  }

  function getOwnedWholeCallout(embedEl, allowedTypes) {
    var markdownEmbed = directChildrenByClass(embedEl, "markdown-embed")[0];
    if (!markdownEmbed) return null;
    var children = markdownEmbed.children;
    var callout = null;
    if (children.length === 1 && children[0].classList.contains("callout")) {
      callout = children[0];
    } else if (
      children.length === 2 &&
      children[0].classList.contains("markdown-embed-title") &&
      children[1].classList.contains("callout")
    ) {
      callout = children[1];
    }
    if (!callout) return null;
    var type = (callout.getAttribute("data-callout") || "").trim().toLowerCase();
    if (!type) return null;
    if (allowedTypes && !allowedTypes.has(type)) return null;
    return { callout: callout, type: type };
  }

  function resolveSourceHref(sourceLink) {
    if (!sourceLink || sourceLink.classList.contains("is-unresolved")) return null;
    var rawHref = (sourceLink.getAttribute("href") || "").trim();
    if (!rawHref || rawHref === "#") return null;
    var url;
    try {
      url = new URL(rawHref, location.href);
    } catch (_) {
      return null;
    }
    if (url.origin !== location.origin) return null;
    var targetPath = normalizeRoutePath(url.pathname);
    if (!targetPath || targetPath === "/404" || targetPath === "/404.html") return null;
    var currentPath = normalizeRoutePath(location.pathname);
    if (currentPath && targetPath === currentPath) return null;
    var hash = url.hash || "";
    if (hash.startsWith("#^")) hash = "#" + hash.slice(2);
    return url.pathname + hash;
  }

  function hasTextSelection(titleEl) {
    var sel = window.getSelection && window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return false;
    return (
      (sel.anchorNode && titleEl.contains(sel.anchorNode)) ||
      (sel.focusNode && titleEl.contains(sel.focusNode))
    );
  }

  function navigateHref(href, newTab) {
    if (!href) return;
    if (newTab) {
      window.open(href, "_blank", "noopener");
    } else {
      window.location.assign(href);
    }
  }

  function wireSourceLinkElement(titleInner, href) {
    if (!titleInner || titleInner._clSourceWired) return;
    titleInner._clSourceWired = true;

    titleInner.addEventListener("click", function (event) {
      if (event.target && event.target.closest("a") && event.target.closest("a") !== titleInner) {
        return;
      }
      if (hasTextSelection(titleInner)) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      event.stopPropagation();
      if (titleInner.tagName !== "A" && event.button === 0) {
        event.preventDefault();
        navigateHref(href, Boolean(event.metaKey || event.ctrlKey));
      }
    });

    titleInner.addEventListener("auxclick", function (event) {
      if (event.button !== 1) return;
      if (event.target && event.target.closest("a") && event.target.closest("a") !== titleInner) {
        return;
      }
      event.stopPropagation();
      if (titleInner.tagName !== "A") {
        event.preventDefault();
        navigateHref(href, true);
      }
    });

    titleInner.addEventListener("keydown", function (event) {
      if (event.key !== "Enter") return;
      if (event.target && event.target.closest("a") && event.target.closest("a") !== titleInner) {
        return;
      }
      event.stopPropagation();
      if (titleInner.tagName !== "A") {
        event.preventDefault();
        navigateHref(href, Boolean(event.metaKey || event.ctrlKey));
      }
    });
  }

  function wireEmbedTitle(embedEl, allowedTypes) {
    var owned = getOwnedWholeCallout(embedEl, allowedTypes);
    if (!owned) return;
    embedEl.classList.add("cl-callout-embed");
    if (!isTitleLinksEnabled()) return;

    var status = embedEl.getAttribute("data-cl-source-status");
    if (status === "unpublished" || status === "same-page") return;

    var titleEl = directChildrenByClass(owned.callout, "callout-title")[0];
    var titleInner = titleEl && directChildrenByClass(titleEl, "callout-title-inner")[0];
    if (!titleInner) return;

    if (titleInner.classList.contains("cl-source-title-link")) {
      var preHref = titleInner.getAttribute("href") || titleInner.getAttribute("data-callout-source");
      if (preHref) wireSourceLinkElement(titleInner, preHref);
      return;
    }

    var sourceLink = directChildrenByClass(embedEl, "markdown-embed-link")[0];
    var href = resolveSourceHref(sourceLink);
    if (!href) return;

    var tooltip = "Open " + owned.type + " in source note";
    if (!titleInner.querySelector("a") && titleInner.tagName !== "A") {
      var anchor = document.createElement("a");
      for (var i = 0; i < titleInner.attributes.length; i++) {
        var attr = titleInner.attributes[i];
        anchor.setAttribute(attr.name, attr.value);
      }
      anchor.classList.add("cl-source-title-link");
      anchor.setAttribute("href", href);
      anchor.setAttribute("data-callout-source", href);
      anchor.setAttribute("title", tooltip);
      while (titleInner.firstChild) anchor.appendChild(titleInner.firstChild);
      titleInner.replaceWith(anchor);
      wireSourceLinkElement(anchor, href);
      return;
    }

    titleInner.classList.add("cl-source-title-link");
    titleInner.setAttribute("role", "link");
    titleInner.tabIndex = 0;
    titleInner.setAttribute("data-callout-source", href);
    titleInner.setAttribute("title", tooltip);
    wireSourceLinkElement(titleInner, href);
  }

  function wireAllEmbeds() {
    var allowedTypes = parseAllowedTypes();
    var embeds = document.querySelectorAll(".transclusion.internal-embed");
    for (var i = 0; i < embeds.length; i++) {
      wireEmbedTitle(embeds[i], allowedTypes);
    }
  }

  // Non-destructive callout hover/focus preview for internal anchor links (#id / #^id).
  var MAX_DOC_CACHE = 50;
  var docCache = new Map();
  var previewReq = 0;
  var hideTimer = null;
  var activeTooltip = null;
  var activeLink = null;
  var suppressedNativeTooltip = null;

  function suppressNativeTooltip() {
    var nativeEl = document.getElementById("tooltip-wrapper");
    if (!nativeEl) return;
    if (suppressedNativeTooltip !== nativeEl) {
      suppressedNativeTooltip = nativeEl;
      nativeEl.setAttribute("data-cl-suppressed", "true");
    }
  }

  function restoreNativeTooltip() {
    if (!suppressedNativeTooltip) return;
    suppressedNativeTooltip.removeAttribute("data-cl-suppressed");
    suppressedNativeTooltip = null;
  }

  function ensureTooltip() {
    if (activeTooltip && activeTooltip.isConnected) return activeTooltip;
    var el = document.createElement("div");
    el.id = "cl-callout-tooltip";
    el.className = "cl-callout-tooltip";
    el.setAttribute("role", "tooltip");
    el.style.display = "none";
    el.addEventListener("mouseenter", function () {
      if (hideTimer) {
        clearTimeout(hideTimer);
        hideTimer = null;
      }
    });
    el.addEventListener("mouseleave", scheduleHideTooltip);
    document.body.appendChild(el);
    activeTooltip = el;
    return el;
  }

  function hideTooltipImmediate() {
    previewReq++;
    if (hideTimer) {
      clearTimeout(hideTimer);
      hideTimer = null;
    }
    if (activeLink) {
      if (activeLink.getAttribute("aria-describedby") === "cl-callout-tooltip") {
        activeLink.removeAttribute("aria-describedby");
      }
      activeLink = null;
    }
    if (activeTooltip) {
      activeTooltip.style.display = "none";
      activeTooltip.innerHTML = "";
    }
    restoreNativeTooltip();
  }

  function scheduleHideTooltip() {
    if (hideTimer) clearTimeout(hideTimer);
    hideTimer = setTimeout(hideTooltipImmediate, 140);
  }

  function positionTooltip(tooltip, anchorEl) {
    var rects = anchorEl.getClientRects();
    if (!rects || !rects.length) return;
    var rect = rects[rects.length - 1];
    var vw = document.documentElement.clientWidth;
    var vh = window.innerHeight;
    var gap = 10;
    var pad = 10;

    var top = vh - rect.bottom >= tooltip.offsetHeight + gap
      ? rect.bottom + gap
      : rect.top - tooltip.offsetHeight - gap;
    var left = rect.left;

    top = Math.max(pad, Math.min(vh - tooltip.offsetHeight - pad, top));
    left = Math.max(pad, Math.min(vw - tooltip.offsetWidth - pad, left));
    tooltip.style.top = top + "px";
    tooltip.style.left = left + "px";
  }

  function extractCalloutPreview(targetEl, allowedTypes) {
    if (!targetEl) return null;
    var callout = targetEl.classList && targetEl.classList.contains("callout")
      ? targetEl
      : targetEl.closest && targetEl.closest(".callout");
    if (!callout) return null;
    var type = (callout.getAttribute("data-callout") || "").trim().toLowerCase();
    if (allowedTypes && !allowedTypes.has(type)) return null;

    var clone = callout.cloneNode(true);
    clone.classList.remove("is-collapsed");
    var fold = clone.querySelector(".callout-fold");
    if (fold) fold.remove();
    var content = clone.querySelector(".callout-content");
    if (content) {
      content.hidden = false;
      content.style.display = "block";
    }
    return clone;
  }

  function getCachedDoc(urlStr) {
    var cached = docCache.get(urlStr);
    if (cached) return cached;
    if (docCache.size >= MAX_DOC_CACHE) {
      var oldest = docCache.keys().next().value;
      if (oldest !== undefined) docCache.delete(oldest);
    }
    var promise = fetch(urlStr, { mode: "same-origin" }).then(function (res) {
      if (!res.ok) throw new Error("Fetch failed");
      return res.text().then(function (html) {
        var doc = new DOMParser().parseFromString(html, "text/html");
        doc.querySelectorAll(".content [href], .content [src]").forEach(function (node) {
          ["href", "src"].forEach(function (attr) {
            var val = node.getAttribute(attr);
            if (!val) return;
            try {
              node.setAttribute(attr, new URL(val, res.url || urlStr).href);
            } catch (_) {}
          });
        });
        return doc;
      });
    });
    docCache.set(urlStr, promise);
    return promise;
  }

  function setupCalloutPreviews() {
    if (!isCalloutPreviewsEnabled()) return;
    if (window.matchMedia && window.matchMedia("(hover: none)").matches) return;
    // Yield if a custom link-preview implementation already handles callout extraction.
    if (document.getElementById("tooltip-wrapper") && typeof window.extractTargetPreview === "function") return;

    var allowedTypes = parseAllowedTypes();

    function activatePreview(link) {
      if (!link || link.classList.contains("is-unresolved") || link.classList.contains("cl-source-title-link")) {
        return;
      }
      if (link === activeLink && activeTooltip && activeTooltip.style.display === "block") {
        if (hideTimer) {
          clearTimeout(hideTimer);
          hideTimer = null;
        }
        return;
      }

      var rawHref = (link.getAttribute("href") || "").trim();
      var parsed;
      try {
        parsed = new URL(rawHref, location.href);
      } catch (_) {
        return;
      }
      if (parsed.origin !== location.origin || !parsed.hash) return;

      var anchorId;
      try {
        anchorId = decodeURIComponent(parsed.hash.slice(1)).replace(/^\^/, "");
      } catch (_) {
        return;
      }
      if (!anchorId) return;

      if (hideTimer) {
        clearTimeout(hideTimer);
        hideTimer = null;
      }

      if (activeLink && activeLink !== link && activeLink.getAttribute("aria-describedby") === "cl-callout-tooltip") {
        activeLink.removeAttribute("aria-describedby");
      }
      activeLink = link;

      var req = ++previewReq;
      var showNode = function (node) {
        if (req !== previewReq || !node) return;
        suppressNativeTooltip();
        var tooltip = ensureTooltip();
        tooltip.innerHTML = "";
        tooltip.appendChild(node);
        tooltip.style.display = "block";
        link.setAttribute("aria-describedby", "cl-callout-tooltip");
        positionTooltip(tooltip, link);
      };

      if (normalizeRoutePath(parsed.pathname) === normalizeRoutePath(location.pathname)) {
        var localTarget = document.getElementById(anchorId);
        var localPreview = extractCalloutPreview(localTarget, allowedTypes);
        if (localPreview) {
          showNode(localPreview);
          return;
        }
        restoreNativeTooltip();
        return;
      }

      suppressNativeTooltip();
      parsed.hash = "";
      var key = parsed.href;
      getCachedDoc(key)
        .then(function (doc) {
          if (req !== previewReq) return;
          var remoteTarget = doc.getElementById(anchorId);
          var remotePreview = extractCalloutPreview(remoteTarget, allowedTypes);
          if (remotePreview) {
            showNode(remotePreview);
          } else {
            restoreNativeTooltip();
          }
        })
        .catch(function () {
          docCache.delete(key);
          if (req === previewReq) restoreNativeTooltip();
        });
    }

    document.addEventListener("mouseover", function (event) {
      var target = event.target;
      if (!target || !(target instanceof Element)) return;
      if (target.closest(".cl-callout-tooltip")) return;
      var link = target.closest("a.internal-link[href*='#']");
      if (!link) return;
      activatePreview(link);
    });

    document.addEventListener("mouseout", function (event) {
      if (!activeLink) return;
      var related = event.relatedTarget;
      if (related && related instanceof Element) {
        if (activeLink.contains(related) || related.closest(".cl-callout-tooltip")) return;
      }
      scheduleHideTooltip();
    });

    document.addEventListener("focusin", function (event) {
      var target = event.target;
      if (!target || !(target instanceof Element)) return;
      var link = target.closest("a.internal-link[href*='#']");
      if (link) activatePreview(link);
    });

    document.addEventListener("focusout", function (event) {
      if (!activeLink) return;
      var related = event.relatedTarget;
      if (related && related instanceof Element && (activeLink.contains(related) || related.closest(".cl-callout-tooltip"))) {
        return;
      }
      scheduleHideTooltip();
    });

    document.addEventListener("click", hideTooltipImmediate);
    window.addEventListener("hashchange", hideTooltipImmediate);
    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape") hideTooltipImmediate();
    });
    window.addEventListener("scroll", hideTooltipImmediate, { passive: true });
  }

  function init() {
    wireAllEmbeds();
    setupCalloutPreviews();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    init();
  }
})();
