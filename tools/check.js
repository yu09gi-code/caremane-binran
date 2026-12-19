// ケアマネ便利帳の動作確認（同期のあとに実行）
// 使い方: node tools/check.js [確認したい項目のid ...]
// ページがエラーなく開き、分類と各項目が表示されることを確かめる。失敗したら終了コード1。
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..');
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };
const srv = http.createServer((q, s) => {
  let p = decodeURIComponent(q.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html';
  const f = path.join(root, p);
  if (!f.startsWith(root) || !fs.existsSync(f)) { s.writeHead(404); s.end(); return; }
  s.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s);
});
(async () => {
  await new Promise(r => srv.listen(0, r));
  const base = 'http://localhost:' + srv.address().port + '/';
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 390, height: 844 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.route(/fonts\.(googleapis|gstatic)\.com/, r => r.abort());
  await p.goto(base); await p.waitForTimeout(600);
  const tiles = await p.locator('.tile').count();
  const bad = [];
  for (const id of process.argv.slice(2)) {
    await p.goto(base + '#e-' + id); await p.waitForTimeout(150);
    const h = await p.locator('.ent h1').count();
    if (!h) bad.push(id);
  }
  await p.goto(base + '#c-news'); await p.waitForTimeout(150);
  const news = await p.locator('.rows .row').count();
  const width = await p.evaluate(() => document.documentElement.scrollWidth);
  await b.close(); srv.close();
  console.log(JSON.stringify({ tiles, news, missing: bad, width, errors: errs }));
  process.exit(errs.length || tiles < 12 || bad.length || width > 390 ? 1 : 0);
})();
