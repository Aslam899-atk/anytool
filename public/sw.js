const CACHE_NAME = 'anytool-master-offline-v10';

// Every single tool and asset across the entire website
const ALL_SITE_ASSETS = [
  '/',
  '/index.html',
  '/manifest.json',
  '/css/theme.css',
  '/js/core.js',
  '/favicon-32x32.png',
  '/favicon-16x16.png',
  '/favicon.ico',
  '/apple-touch-icon.png',
  '/images/app-icon-192.png',
  '/images/app-icon-512.png',
  '/images/anytool-brand.jpg',
  '/images/anytool-banner.png',
  '/rto-test.html',

  // Smart Remote Studio & Standalone
  '/remote.html',
  '/smart-remote.html',
  '/remote-manifest.json',
  '/api/remote-version.json',

  // PDF Suite
  '/pdf-tools.html',
  '/merge-pdf.html',
  '/split-pdf.html',
  '/compress-pdf.html',
  '/image-to-pdf.html',
  '/pdf-to-image.html',
  '/protect-pdf.html',
  '/unlock-pdf.html',

  // Media & AI
  '/bg-remover.html',
  '/image-converter.html',
  '/image-tools.html',
  '/video-downloader.html',
  '/video-tools.html',

  // Developer & Coding
  '/dev-tools.html',
  '/developer-tools.html',
  '/python-runner.html',
  '/turtle-runner.html',
  '/cs-tools.html',
  '/text-tools.html',
  '/cyrillic-tools.html',
  '/typing-master.html',
  '/scientific-calculator.html',
  '/photo-resizer.html',
  '/pc-controller.html',
  '/joystick.html',

  // Cyber Security & Networking
  '/cyber-tools.html',
  '/hash-generator.html',
  '/ip-tools.html',
  '/ipv4-calculator.html',
  '/ipv6-calculator.html',

  // Calculators & Converters
  '/calc-tools.html',
  '/binary-tools.html',
  '/hex-tools.html',
  '/number-converter.html',
  '/base64-tools.html',

  // QR & 2D/1D Barcode Suite
  '/qr-tools.html',
  '/qr-code.html',
  '/qr-code-generator.html',
  '/qr-generator.html',
  '/qr-scanner.html',
  '/barcode-tools.html',
  '/code-128.html',
  '/code-39.html',
  '/code-93.html',
  '/ean-13.html',
  '/upc-barcode.html',
  '/itf-barcode.html',
  '/codabar.html',
  '/databar.html',
  '/data-matrix.html',
  '/pdf417.html',
  '/aztec-code.html',
  '/msi-plessey.html',

  // Legal
  '/privacy.html',
  '/terms.html'
];

// Install Event: Pre-cache the entire website for 100% offline access
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;

  const url = new URL(event.request.url);

  // Never cache /api/ requests — always fetch live from server
  if (url.pathname.startsWith('/api/')) {
    event.respondWith(fetch(event.request));
    return;
  }

  // HTML, JS, CSS: Network-First so updates apply immediately
  if (event.request.mode === 'navigate' || url.pathname.endsWith('.js') || url.pathname.endsWith('.css')) {
    event.respondWith(
      fetch(event.request).then(networkResponse => {
        if (networkResponse && networkResponse.status === 200) {
          const responseToCache = networkResponse.clone();
          caches.open(CACHE_NAME).then(cache => {
            cache.put(event.request, responseToCache);
          });
        }
        return networkResponse;
      }).catch(() => {
        return caches.match(event.request).then(res => res || caches.match('/'));
      })
    );
    return;
  }

  // Static images/icons: Cache-First
  event.respondWith(
    caches.match(event.request).then(cachedResponse => {
      if (cachedResponse) return cachedResponse;

      return fetch(event.request).then(networkResponse => {
        if (networkResponse && networkResponse.status === 200) {
          const responseToCache = networkResponse.clone();
          caches.open(CACHE_NAME).then(cache => {
            cache.put(event.request, responseToCache);
          });
        }
        return networkResponse;
      });
    })
  );
});
