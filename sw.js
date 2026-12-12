// 离线缓存：页面与数据都走“网络优先、失败回退缓存”，保证在线时永远是最新内容。
const CACHE = 'ai-coding-v1';
const PRECACHE = ['./', './index.html', './index.css', './app.js', './blog.json', './data/status.json', './assets/icon.svg'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(PRECACHE)).catch(() => undefined));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

function getScopeBase() {
  return (self.registration && self.registration.scope) || self.location.href;
}

function getRelativePath(reqUrl) {
  const scopeBase = getScopeBase();
  const scopePath = new URL('./', scopeBase).pathname;
  const path = reqUrl.pathname || '/';
  const rel = path.startsWith(scopePath) ? path.slice(scopePath.length) : path.replace(/^\/+/, '');
  return rel.replace(/^\/+/, '');
}

function matchCachedUrl(relTarget, scopeBase) {
  return caches.match(new URL(relTarget, scopeBase).href, { ignoreSearch: true });
}

function matchOfflineShell(relPath, reqUrl) {
  const scopeBase = getScopeBase();
  const search = (reqUrl && reqUrl.search) ? reqUrl.search : '';

  if (relPath === 'llm' || relPath.startsWith('llm/')) {
    return matchCachedUrl('./llm/', scopeBase)
      .then((shell) => shell || matchCachedUrl('./llm/index.html', scopeBase))
      .then((shell) => {
        if (!shell) return null;
        if (relPath === 'llm/' || relPath === 'llm/index.html') {
          return shell;
        }
        return Response.redirect(new URL('./llm/' + search, scopeBase).href, 302);
      });
  }

  if (relPath === 'trending' || relPath.startsWith('trending/')) {
    if (relPath === 'trending/favorites.html') {
      return matchCachedUrl('./trending/favorites.html', scopeBase);
    }
    return matchCachedUrl('./trending/', scopeBase)
      .then((shell) => shell || matchCachedUrl('./trending/index.html', scopeBase))
      .then((shell) => {
        if (!shell) return null;
        if (relPath === 'trending/' || relPath === 'trending/index.html') {
          return shell;
        }
        return Response.redirect(new URL('./trending/' + search, scopeBase).href, 302);
      });
  }

  return matchCachedUrl('./index.html', scopeBase)
    .then((shell) => shell || matchCachedUrl('./', scopeBase));
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const reqUrl = new URL(request.url);
  if (request.method !== 'GET' || reqUrl.origin !== self.location.origin) return;
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response.ok && !(request.mode === 'navigate' && response.redirected)) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => undefined);
        }
        return response;
      })
      .catch(() => caches.match(request).then((cached) => {
        if (cached) return cached;
        if (request.mode !== 'navigate') {
          return Response.error();
        }
        return matchOfflineShell(getRelativePath(reqUrl), reqUrl).then((shell) => shell || Response.error());
      }))
  );
});
