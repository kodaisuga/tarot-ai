# タロット占いAI（GitHub公開版）

全21カテゴリ・183スプレッドのタロット占いWebアプリです。
フロントエンドはビルド不要の静的サイト（HTML/CSS/JS）で GitHub Pages に置けます。
AIリーディングは Cloudflare Workers 上のAPIが担当します。

## 機能

- 全21カテゴリ・183スプレッド（カテゴリ絞り込み＋キーワード検索）
- スプレッド本来の配置表示（ケルト十字＝十字＋横向き交差カード＋右縦列、ヘキサグラム＝六芒星、ホースシュー＝アーチ、ダイヤモンド、ピラミッド、クロス、サークル、二者択一など。配置定義のないものはグリッド表示）
- 質問入力、78枚から重複なし抽選、正位置・逆位置、めくる演出、カード拡大と意味表示
- ライダー・ウェイト版（1909年、パブリックドメイン）78枚のカード画像
- AI解説テイスト「ふんわり⇔ズバリ」10段階スライダー。段階を変えて再解説でき、アーカイブにも段階が記録されます
- アーカイブはブラウザごとの `localStorage` 保存（初回は空、自分の結果のみ保存・個別削除・全削除可）
- AIが使えない場合（API未設定・接続失敗）は、カード意味データによる簡易リーディングを自動表示

## 構成

```
.
├── index.html          # トップページ
├── styles.css          # パステル＋金箔＋明朝体のデザイン
├── app.js              # アプリ本体
├── config.js           # AI APIのURL設定（ここだけ書き換えます）
├── data/
│   ├── cards.js        # 78枚のカード意味データ（日本語、正位置・逆位置）
│   └── spreads.js      # 21カテゴリ・183スプレッド定義
└── worker/
    ├── wrangler.toml   # Cloudflare Workers 設定
    ├── package.json
    └── src/index.js    # AIリーディングAPI（Gemini第一候補＋Workers AIフォールバック）
```

## 公開手順

### 1. GitHubリポジトリを作成して push

```bash
cd tarot-ai-app-github
git init
git add .
git commit -m "タロット占いAI 初版"
git branch -M main
git remote add origin https://github.com/<ユーザー名>/<リポジトリ名>.git
git push -u origin main
```

### 2. GitHub Pages を有効化

1. GitHubのリポジトリページで **Settings → Pages** を開く
2. **Build and deployment** の Source を **Deploy from a branch** にする
3. Branch を `main` / `(root)` にして Save
4. 数分後、`https://<ユーザー名>.github.io/<リポジトリ名>/` で公開されます

このアプリは相対パスで書かれているので、サブパス配信（`/<リポジトリ名>/`）でもそのまま動きます。
この時点で占い自体は使えます（AI解説は簡易リーディング表示）。AI解説を有効にするには次のWorker設定を行ってください。

### 3. Cloudflare Worker をデプロイ

前提: [Cloudflare](https://dash.cloudflare.com/) アカウント（無料プラン可）と Node.js。

```bash
cd worker
npm install
npx wrangler login
```

`wrangler.toml` の `ALLOWED_ORIGINS` に、自分の GitHub Pages のオリジンを設定します（CORS制限）。

```toml
ALLOWED_ORIGINS = "https://<ユーザー名>.github.io"
```

（複数許可する場合はカンマ区切り。空のままだと全オリジン許可になるので、本番では必ず設定してください。）

#### AIプロバイダの設定（2択・両対応）

日本語リーディングの品質を優先し、**Gemini API を第一候補、Workers AI をフォールバック**として両対応しています。
Gemini が失敗した場合（キー未設定・無料枠超過・障害など）は自動で Workers AI に切り替わります。

**A. Gemini API（推奨）**

1. [Google AI Studio](https://aistudio.google.com/apikey) でAPIキーを取得
2. Worker Secret として登録（コードやリポジトリには絶対に書かない）:

```bash
npx wrangler secret put GEMINI_API_KEY
# プロンプトにAPIキーを貼り付け
```

3. モデルは `wrangler.toml` の `GEMINI_MODEL`（既定 `gemini-2.5-flash`）で変更できます。

**B. Workers AI（フォールバック／キー不要）**

- `wrangler.toml` の `[ai]` バインディングが設定済みなので、追加作業なしで使えます。
- モデルは `WORKERS_AI_MODEL`（既定 `@cf/meta/llama-3.3-70b-instruct-fp8-fast`）で変更できます。
- Geminiキー未設定の場合はこちらだけでも動作します。

#### デプロイ

```bash
npx wrangler deploy
```

デプロイ後に表示されるURL（例: `https://tarot-ai-api.<サブドメイン>.workers.dev`）を控えます。
動作確認: ブラウザで `<WorkerのURL>/health` を開くと `{"ok":true,...}` が返ります。

### 4. フロントエンドにAPI URLを設定

リポジトリ直下の `config.js` を書き換えて push します。

```js
window.TAROT_CONFIG = {
  API_BASE_URL: "https://tarot-ai-api.<サブドメイン>.workers.dev"
};
```

GitHub Pages に反映されれば、AIリーディングが有効になります。

## 無料枠・制限の注意

- **Gemini API**: 無料枠にはモデルごとのレート制限（1分あたり／1日あたりのリクエスト数）があります。上限は時期やモデルで変わるため、[公式ドキュメント](https://ai.google.dev/gemini-api/docs/rate-limits)で確認してください。無料枠では入力データが製品改善に利用される場合がある点にも注意してください（質問文が送信されます）。
- **Workers AI**: Cloudflare無料プランには1日あたりの無料利用枠（Neurons）があり、超過分は従量課金またはエラーになります。詳細は[公式ドキュメント](https://developers.cloudflare.com/workers-ai/platform/pricing/)を確認してください。
- **Worker自体**: 無料プランには1日あたりのリクエスト数上限があります。
- このAPIには簡易対策として、入力長制限（質問300文字・カード21枚まで）、モデル出力上限、IPごとの簡易レート制限（1分10回、同一アイソレート内のみ有効）を入れています。アクセスが増えた場合は、Cloudflareの Rate Limiting ルールや Turnstile の併用を検討してください。
- APIキーは Worker Secret にのみ保存され、ブラウザ側には一切露出しません。

## ローカルでの動作確認

```bash
cd tarot-ai-app-github
python3 -m http.server 8000
# ブラウザで http://localhost:8000 を開く
```

Workerのローカル確認は `cd worker && npx wrangler dev` です（Geminiを使う場合は `worker/.dev.vars` に `GEMINI_API_KEY=...` を書きます。`.dev.vars` は `.gitignore` 済みです）。

## カード画像について

ライダー・ウェイト版（1909年発行、Pamela Colman Smith画）はパブリックドメインです。
画像は Wikimedia Commons の「RWS Tarot 1910」シリーズを `Special:FilePath` 経由で参照しています（幅360pxのサムネイル）。
出典: https://commons.wikimedia.org/wiki/Category:Rider-Waite_tarot_deck
画像が読み込めない場合は、カード名を表示するフォールバックに切り替わります。
なお「Rider-Waite」等の名称は商標の場合があるため、商用利用時はご確認ください。

## スプレッド再構成についての注意

21カテゴリ・183スプレッドという構成は、作者が以前Claudeで作った参考サイト
（https://tarot-app-aiversion.vercel.app ）の公開情報と利用時の記憶をもとに再構成したものです。
構築時点では参考サイトの本文を機械的に取得できなかったため、**カテゴリ名・スプレッド名・配置の細部は参考サイトと完全一致していません**。
基本スプレッド（ケルト十字、ヘキサグラム、ホースシュー等）は一般的な定義に沿って実装し、
テーマ別スプレッドはカテゴリごとに代表的なテーマと配置パターンを組み合わせて183件に整えています。
参考サイトの正確な一覧が手元にある場合は、`data/spreads.js` を差し替えるだけで反映できます
（形式は `{id, category, name, layout, positions[]}`）。

## ライセンス

コードは自由に改変・再配布して構いません。カード画像はパブリックドメイン（上記出典参照）。
占いの結果は娯楽・内省のためのものです。
