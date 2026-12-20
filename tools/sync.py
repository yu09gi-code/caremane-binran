#!/usr/bin/env python3
"""ケアマネ便利帳の同期スクリプト

Claude アーティファクトのデータベース（自動リサーチが書いたお知らせ・項目の更新）を、
index.html の配列 N（お知らせ）と配列 B（基本項目）に書き込む。
ログインしていない人やアプリ版の利用者は、index.html の中身だけを見るため。

使い方:
  python3 -I tools/sync.py index.html <db_list の出力ファイル（1行に1文書のJSON）>

反映するのは by が "claude" の文書だけ。持ち主が自分で書いた・編集した内容
（id が u で始まる項目、by が claude でない上書き）は公開ページに入れない。
"""
import json
import re
import sys

MARK = "/* 自動リサーチが足す新しい項目は、この行の直前に足す */"
SAFE_ID = re.compile(r"[A-Za-z0-9-]{1,40}")


def tl(s):
    """テンプレートリテラル（`…`）の中に入れる文字列"""
    return str(s).replace("\\", "\\\\").replace("`", "\\`").replace("${", "\\${").replace("</", "<\\/")


def sq(s):
    """シングルクォート（'…'）の中に入れる1行の文字列"""
    return str(s).replace("\\", "\\\\").replace("'", "\\'").replace("\r", " ").replace("\n", " ").replace("</", "<\\/")


def num(v):
    try:
        return int(v)
    except (TypeError, ValueError):
        return 0


def load_db(path):
    """db_list の出力（1行に1文書）を読む。行の形が変わっても読めるように、
    行全体の JSON、または行の途中から始まる JSON のどちらでも受け付ける。"""
    docs, lines = {}, 0
    with open(path, encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            lines += 1
            o = None
            for start in [0] + [m.start() for m in re.finditer(r"\{", line)][:5]:
                try:
                    o = json.loads(line[start:])
                    break
                except ValueError:
                    continue
            if isinstance(o, dict) and isinstance(o.get("id"), str) and isinstance(o.get("data"), dict):
                docs[o["id"]] = o["data"]
    if lines and not docs:
        print("DB_PARSE_FAILED: データベースの書き出しファイルを読めませんでした（%d行）" % lines)
        sys.exit(3)
    return docs


def close_tick(s, k):
    """位置 k から始まるテンプレートリテラルの閉じ ` の位置"""
    i = k
    while i < len(s):
        c = s[i]
        if c == "\\":
            i += 2
            continue
        if c == "`":
            return i
        i += 1
    raise ValueError("閉じる ` が見つかりません")


def region(html, start, end_pat):
    a = html.index(start) + len(start)
    return a, html.index(end_pat, a)


def ids_in(text):
    return set(re.findall(r"^\{id:'([^']+)'", text, re.M))


def main():
    page, dbfile = sys.argv[1], sys.argv[2]
    html = open(page, encoding="utf-8").read()
    if "function localDb(" not in html or 'rel="manifest"' not in html:
        print("APP_PARTS_MISSING: index.html にアプリ版の部分（localDb・manifest）がありません")
        sys.exit(2)
    docs = load_db(dbfile)
    log = []

    def ok(d, *keys):
        return all(isinstance(d.get(k), str) and d.get(k) for k in keys)

    # 1) 基本項目の上書き（自動リサーチが直したもの）→ 配列 B の本文を置き換える
    for id_, d in sorted(docs.items()):
        if not (id_.startswith("b-") and SAFE_ID.fullmatch(id_)):
            continue
        if d.get("edited") is not True or d.get("by") != "claude" or d.get("hidden") is True or not isinstance(d.get("body"), str):
            continue
        key = "\n{id:'%s'," % id_
        b0, bm = region(html, "const B=[\n", MARK)
        s = html.find(key, b0 - 1, bm)
        if s < 0:
            continue
        s += 1
        k = html.index("body:`", s) + len("body:`")
        e = close_tick(html, k)
        head = html[s:k]
        newhead = head
        for f in ("title", "tags"):
            if ok(d, f):
                newhead = re.sub(r"(%s:')((?:[^'\\]|\\.)*)(')" % f, lambda m: m.group(1) + sq(d[f]) + m.group(3), newhead, count=1)
        newbody = tl(d["body"])
        if newhead != head or html[k:e] != newbody:
            html = html[:s] + newhead + newbody + html[e:]
            log.append("項目を更新: %s %s" % (id_, d.get("title", "")))

    # 2) 新しい項目（c〜）→ 目印の行の直前に足す
    b0, bm = region(html, "const B=[\n", MARK)
    have = ids_in(html[b0:bm])
    add = ""
    for id_, d in sorted(docs.items()):
        if not (re.fullmatch(r"c\d{8,12}", id_) and d.get("by") == "claude" and id_ not in have and ok(d, "cat", "title", "body")):
            continue
        add += "{id:'%s',cat:'%s',title:'%s',tags:'%s',body:`%s`},\n" % (id_, sq(d["cat"]), sq(d["title"]), sq(d.get("tags", "")), tl(d["body"]))
        log.append("項目を追加: %s %s" % (id_, d["title"]))
    if add:
        html = html[:bm] + add + html[bm:]

    # 3) 新しいお知らせ → 配列 N の先頭に足す（新しい順）
    n0, n1 = region(html, "const N=[\n", "\n];")
    have = ids_in(html[n0:n1])
    news = [(i, d) for i, d in docs.items()
            if re.fullmatch(r"n\d{8}[a-z]{1,3}", i) and d.get("cat") == "news" and d.get("by") == "claude" and i not in have and ok(d, "title", "body")]
    news.sort(key=lambda x: (num(x[1].get("created") or x[1].get("updated")), x[0]), reverse=True)
    add = ""
    for id_, d in news:
        c = num(d.get("created") or d.get("updated"))
        add += "{id:'%s',title:'%s',tags:'%s',created:%d,updated:%d,body:`%s`,src:`%s`},\n" % (
            id_, sq(d["title"]), sq(d.get("tags", "")), c, num(d.get("updated")) or c, tl(d["body"]), tl(d.get("src", "")))
        log.append("お知らせを追加: %s %s" % (id_, d["title"]))
    if add:
        html = html[:n0] + add + html[n0:]

    if not log:
        print("NO_CHANGE: データベースの内容はすべてページ本体に入っています")
        return
    with open(page, "w", encoding="utf-8") as f:
        f.write(html)
    print("CHANGED %d" % len(log))
    print("\n".join(log))


if __name__ == "__main__":
    main()
