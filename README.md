# Sensei 評価 / Sensei Score

日本の大学の先生と授業を、学生が匿名で評価・共有するサイトです。

- 画面：Vite（素のJavaScript）
- データベース・ログイン：Supabase（メール＋パスワード＋6桁の確認コード／Google アカウント）
- 公開・サーバー処理：Cloudflare Workers（`worker/index.js` が `/api/*` を `functions/api/` に振り分け）
- メール：Brevo
- AI（投稿チェック・要約・翻訳）：Anthropic API

公開までの手順は [docs/SETUP.md](docs/SETUP.md)、これまでの経緯と約束ごとは [docs/HANDOFF.md](docs/HANDOFF.md) を見てください。

## 手元で動かす

```sh
npm install
cp .env.example .env   # Supabase の URL と anon キーを書く
npm run dev
```
`/api/` の機能（投稿・要約・翻訳など）は Cloudflare 上で動きます。
