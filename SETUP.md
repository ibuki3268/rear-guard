# 開発環境構築手順

案1「絶対お触り禁止展」の開発環境セットアップ。
フロントは React + TypeScript + Vite + Three.js、裏側は Perl（コアモジュールのみ、CPAN不要）。

拡張性のため React を採用する。ただし境界を守る：
Three.js の部屋と展示物は React の外（素のTS）に置き、React は放送・プレート・ボタン・画面切り替えだけを持つ。展示物の中に React を混ぜない。

Perl は React の中に入れるのではない。同じプロジェクトのフォルダに並べて置く。
monorepo の道具は不要（画面1つとPerl1つで、共有する依存がないため）。

```
rear-guard/
├─ src/            React + Three.js
├─ api/            Perlサーバー
├─ public/
├─ package.json
└─ vite.config.ts
```

## 0. 全体像

```
ブラウザ ── 開発時: Vite dev server (:5173) ──/api をプロキシ──> Perl API (:3000)
         └─ 本番: Perl が dist/（ビルド済み画面）と /api を同一オリジンで配信 (:3000)
```

- React と Perl は別々に動いて HTTP で話す。画面が `/api/...` へ送り、Perl が JSON で返す
- 開発時はターミナル2つ（フロントとAPI）を使う
- 本番・当日はビルド済み画面を Perl が配るので、サーバー1つで済む

## 1. 必要なもの

| もの | バージョン | 備考 |
|---|---|---|
| Node.js | 22 LTS 推奨（20.19以上でも可） | Vite の要件 |
| npm | Node同梱のもの | |
| Perl | 5.36以上推奨 | コアモジュールのみ使用。CPANモジュールの追加インストール不要 |
| Git | 任意の新しいもの | |
| ブラウザ | Chrome / Edge 最新 | WebGL必須 |

## 2. OS別の入れ方

### Windows

WSL2（Ubuntu）の中で開発するのが一番楽。PerlもLinux前提の当日環境と揃う。

```powershell
# PowerShell（管理者）で WSL2 を入れる。入ってる人は飛ばす
wsl --install -d Ubuntu
```

以降は Ubuntu のターミナルで「Linux」の手順を行う。

### macOS

```sh
brew install node@22 perl git
# Perlは標準でも入っているが、古い場合は brew 版を使う
```

### Linux（Ubuntu/Debian）

```sh
sudo apt update
sudo apt install -y git perl curl
# Node は nvm 経由が確実（apt の nodejs は古いことがある）
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.1/install.sh | bash
# ターミナルを開き直してから
nvm install 22
nvm use 22
```

- `sudo apt install -y git perl curl`：管理者権限で、確認に自動yesで、git・perl・curl を入れる
- `curl -o- <URL> | bash`：nvm のインストールスクリプトを取ってきて、そのまま bash で実行する。中身を見ずに実行する形なので、公式の配布元でだけ使う

### バージョン確認（全OS共通）

```sh
node -v        # v22.x
npm -v
perl -v        # v5.36 以上
git --version
```

## 3. プロジェクトの初期化（最初の1回だけ）

```sh
npm create vite@latest rear-guard -- --template react-ts
cd rear-guard
npm install
npm install three
npm install -D @types/three
mkdir api      # Perl置き場。src/ と並ぶ形にする
```

既にリポジトリがある場合は clone して `npm ci`（package-lock.json 通りに依存を入れる）でよい。

### Perl の準備（コードはチームで書く）

準備として先に揃えるのは、置き場所と確認だけ。

```sh
mkdir -p api/data
# 使う予定のコアモジュールが標準で入っているか確認
perl -MIO::Socket::INET -MJSON::PP -e 'print "ok\n"'
```

- `.gitignore` に `api/data/log.jsonl` を足す（ログはリポジトリに入れない）
- 起動は `perl api/server.pl` の1つに寄せる。ポートは3000、環境変数で変えられる形にする
- 書いたら `perl -c api/server.pl` で構文だけ先に確かめられる
- VS Code を使う人は Perl 拡張を入れておくと文法チェックが効く

フレームワークを使うか、コアモジュールだけで書くかはチームで決める。
Mojolicious 等を入れると書くのは楽になるが、全員の環境と当日の実機に CPAN の段取りが増える。
コアだけなら Perl さえあればどこでも動く。この手順書はコア前提で書いてある。

## 4. 開発時の起動

ターミナルを2つ開く。

```sh
# ターミナル1: Perl API
perl api/server.pl
# → http://127.0.0.1:3000 で待受

# ターミナル2: フロント（ホットリロード付き）
npm run dev
# → http://localhost:5173 をブラウザで開く
```

- フロントのコードを直すと即反映される
- `/api/v1` へのリクエストは Vite が :3000 の Perl へプロキシする（`/api` 全体にすると、同梱用に import している `api/data/*.json` まで Perl へ送られて画面が止まる）。vite.config.ts に次を足す：

```ts
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: { '/api/v1': 'http://127.0.0.1:3000' },
  },
});
```

- APIを止めても画面は同梱JSONにフォールバックして動く作りにする（フォールバック確認にも使える）

## 5. ビルドと本番・当日の起動

```sh
npm run build   # 型チェック＋ dist/ へビルド
perl api/server.pl   # dist/ と /api を同一オリジンで配信
# → http://127.0.0.1:3000 で画面とAPIが両方出る
```

ポートを変えたいときは環境変数で渡す作りにしておく（例：`PORT=8080 perl api/server.pl`）。

## 6. 開発の約束（軽め）

- `main` は「起動して遊べる状態」を保つ。壊れたまま push しない
- 大きめの作業はブランチを切る：`feature/vase-split`、`fix/camera-yaw` みたいな名前で
- push 前に `npm run build` を通す
- 展示物は `src/exhibits/` の1ファイル1点。担当が分かれていれば衝突しにくい
- 3D（部屋・展示物・カメラ）は React の外に置く。React は文字と画面切り替えだけ

## 7. 困ったとき

| 症状 | 対処 |
|---|---|
| `npm ci` / `npm install` が失敗する | Nodeのバージョン確認（22系）。`node_modules` を消して再実行 |
| ポート3000/5173が使用中 | 前のプロセスを止めるか、ポートを変える（プロキシ先も vite.config.ts で合わせる） |
| 画面が真っ暗・展示物が見えない | 露出を上げる。それでも駄目ならブラウザのWebGL有効化を確認 |
| APIが応答しない | Perl側のターミナルでエラーを見る。単体確認は `curl http://127.0.0.1:3000/api/v1/health` |
| Perlが見つからない（Windows） | WSL2の中で実行する |
| 型エラーで build が落ちる | `npx tsc --noEmit` で場所を特定。`any` で逃げず型に合わせる |
