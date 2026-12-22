// Tiny static server for dev/preview.html: node dev/serve.js -> http://localhost:5179/dev/preview.html
const http = require('http');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' };
http.createServer((req, res) => {
  if (req.method === 'POST' && req.url.startsWith('/__snap')) { // dev: save a canvas snapshot (PNG data URL) to the temp folder
    let b = ''; req.on('data', (d) => (b += d)); req.on('end', () => { const name = (new URL(req.url, 'http://x').searchParams.get('name') || 'snap').replace(/[^a-zA-Z0-9_-]/g, ''); const f = path.join(require('os').tmpdir(), `bob-${name}.png`); fs.writeFileSync(f, Buffer.from(b.split(',')[1] || '', 'base64')); res.end(f); });
    return;
  }
  const p = path.normalize(path.join(root, decodeURIComponent(req.url.split('?')[0])));
  if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': types[path.extname(p)] || 'application/octet-stream' });
  fs.createReadStream(p).pipe(res);
}).listen(5179, () => console.log('preview on http://localhost:5179/dev/preview.html'));
