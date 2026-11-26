const CACHE = 'tiny-ava-v4';
const FILES = [
  './', 'index.html', 'app.js', 'worker.js', 'srt.js', 'style.css',
  'manifest.json', 'icon-192.png', 'icon-512.png',
  'ort/ort.wasm.min.js', 'ort/ort-wasm-simd-threaded.mjs', 'ort/ort-wasm-simd-threaded.wasm',
  'assets/tiny-ava-parisa.json', 'assets/tiny-ava-parisa.onnx',
  'assets/g2p/g2p_encoder.onnx', 'assets/g2p/g2p_decoder.onnx'
];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request)));
});
