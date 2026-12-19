// ケアマネ便利帳の「Googleドキュメント用の読みやすい版」（HTML）を作る
// 使い方: node tools/mkdoc.js <出力先.html>
// できたHTMLをGoogleドライブに text/html でアップロードすると、Googleドキュメントに変換される。
// アプリ版の画面（index.html）をそのまま開いて各項目を読み取るので、表示と同じ内容になる。
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..');
const outFile = process.argv[2];
if (!outFile) { console.error('使い方: node tools/mkdoc.js <出力先.html>'); process.exit(2); }
const jst = new Date(Date.now() + 9 * 3600e3), today = jst.getUTCFullYear() + '年' + (jst.getUTCMonth() + 1) + '月' + jst.getUTCDate() + '日';
const srv = http.createServer((q, s) => { let p = q.url.split('?')[0]; if (p.endsWith('/')) p += 'index.html'; const f = path.join(root, p); if (!f.startsWith(root) || !fs.existsSync(f)) { s.writeHead(404); s.end(); return; } s.writeHead(200, { 'Content-Type': p.endsWith('.html') ? 'text/html; charset=utf-8' : 'application/octet-stream' }); fs.createReadStream(f).pipe(s); });
(async () => {
  await new Promise(r => srv.listen(0, r)); const base = 'http://localhost:' + srv.address().port + '/';
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 390, height: 844 } });
  await p.route(/fonts\.(googleapis|gstatic)\.com/, r => r.abort());
  await p.addInitScript(() => { try { localStorage.clear() } catch (e) {} });
  await p.goto(base); await p.waitForTimeout(600);
  // 分類（お知らせを先頭に）
  const cats = await p.$$eval('.tile', ts => ts.map(t => ({ key: t.getAttribute('href').slice(3), name: t.querySelector('b').textContent })));
  cats.unshift({ key: 'news', name: 'お知らせ（制度改正・通知）' });
  const out = [];
  for (const c of cats) {
    await p.goto(base + '#c-' + c.key); await p.waitForTimeout(120);
    const ids = await p.$$eval('.rows .row', rs => rs.map(r => decodeURIComponent(r.getAttribute('href').slice(3))));
    if (!ids.length) continue;
    const ents = [];
    for (const id of ids) {
      await p.goto(base + '#e-' + encodeURIComponent(id)); await p.waitForTimeout(60);
      ents.push(await p.evaluate(() => {
        const a = document.querySelector('.ent'); if (!a) return null;
        const md = a.querySelector('.md').cloneNode(true);
        // 棒グラフ → 表
        md.querySelectorAll('.bars').forEach(bs => {
          const t = document.createElement('table'); const tb = document.createElement('tbody'); t.append(tb);
          bs.querySelectorAll('.br').forEach(r => { const sp = r.querySelectorAll('span'); const tr = document.createElement('tr'); [sp[0], sp[2]].forEach(x => { const td = document.createElement('td'); td.innerHTML = x ? x.innerHTML : ''; tr.append(td) }); tb.append(tr) });
          bs.replaceWith(t);
        });
        // 表の外側の div をはずす
        md.querySelectorAll('.tw').forEach(w => w.replaceWith(...w.childNodes));
        // 下位の箇条書き → 入れ子
        md.querySelectorAll('ul').forEach(ul => {
          let last = null;
          [...ul.children].forEach(li => {
            if (li.classList.contains('sub') && last) { let s = last.querySelector(':scope > ul'); if (!s) { s = document.createElement('ul'); last.append(s) } li.removeAttribute('class'); s.append(li) }
            else last = li;
          });
        });
        // 注意書き → 引用
        md.querySelectorAll('p.note').forEach(n => { const q = document.createElement('blockquote'); q.innerHTML = '<p>' + n.innerHTML + '</p>'; n.replaceWith(q) });
        md.querySelectorAll('[class],[style],[data-l]').forEach(e => { e.removeAttribute('class'); e.removeAttribute('style'); e.removeAttribute('data-l') });
        md.querySelectorAll('mark').forEach(m => m.replaceWith(...m.childNodes));
        const src = a.querySelector('.src div') ? [...a.querySelectorAll('.src div')].map(d => d.innerHTML) : [];
        return { title: a.querySelector('h1').textContent, meta: a.querySelector('.meta').textContent, body: md.innerHTML, src };
      }));
    }
    out.push({ name: c.name, ents: ents.filter(Boolean) });
  }
  await b.close(); srv.close();
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const total = out.reduce((n, c) => n + c.ents.length, 0);
  let h = '<!DOCTYPE html><html lang="ja"><head><meta charset="utf-8"><title>ケアマネ便利帳</title><style>table{border-collapse:collapse}td,th{border:1px solid #999;padding:4px 6px;vertical-align:top}th{background:#e6f0f1}blockquote{background:#fdf0ec;margin:6px 0;padding:4px 10px}h1{color:#0d5c63}h2{color:#0d5c63}.s{color:#555;font-size:9pt}</style></head><body>';
  h += '<p class="title">ケアマネ便利帳</p>';
  h += '<p>ケアマネジャー向けの便利帳を、Googleドキュメントで読めるようにまとめたものです（' + today + '時点の内容、' + total + '項目）。左上のメニューの「ドキュメントの概要」から、分類や項目に移動できます。</p>';
  h += '<p>最新の内容・検索・自分のメモの追加は、アプリ版をお使いください：<a href="https://yu09gi-code.github.io/caremane-binran/">https://yu09gi-code.github.io/caremane-binran/</a>（毎週月曜に制度改正の情報を自動で反映）。このドキュメントは自動では更新されません。</p>';
  h += '<p>内容は制度の概要です。正式な判断は、厚生労働省や保険者（市町村）の通知で確認してください。</p>';
  h += '<h2>目次</h2><ul>' + out.map(c => '<li>' + esc(c.name) + '（' + c.ents.length + '項目）</li>').join('') + '</ul>';
  for (const c of out) {
    h += '<h1>' + esc(c.name) + '</h1>';
    for (const e of c.ents) {
      h += '<h2>' + esc(e.title) + '</h2><p class="s">' + esc(e.meta) + '</p>' + e.body;
      if (e.src.length) h += '<p class="s"><b>出典</b></p>' + e.src.map(s => '<p class="s">' + s + '</p>').join('');
    }
  }
  h += '</body></html>';
  fs.writeFileSync(outFile, h);
  console.log(JSON.stringify({ date: today, total, categories: out.map(c => [c.name, c.ents.length]), bytes: Buffer.byteLength(h) }));
  if (total < 40) { console.error('項目が少なすぎます。ページが正しく開けていない可能性があります'); process.exit(1); }
})();
