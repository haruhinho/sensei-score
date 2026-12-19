# Sensei 評価 公開までの手順書

最終更新：2026-12-19（今の仕組みに合わせて全体を見直しました）

秘密のキー（Anthropic の API キー、Supabase の service_role / secret キー、Brevo の API キー・SMTP キー、Google のクライアント シークレットなど）は、**この手順書のとおり各サービスの管理画面に直接入力してください。** チャットやファイルには書かないでください。

今の構成：

| 役割 | 使っているもの |
|---|---|
| 画面 | Vite（素の JavaScript）。`npm run build` で `dist/` を作る |
| 公開・サーバー処理 | Cloudflare Workers（`worker/index.js` が `/api/*` を `functions/api/` に振り分ける） |
| データベース・ログイン | Supabase（メール＋パスワード＋6桁の確認コード、または Google） |
| メール | Brevo（ログイン用は Supabase の SMTP 経由、教員の本人確認は Worker から API で送信） |
| AI（投稿チェック・要約・翻訳） | Anthropic API |

- リポジトリ：GitHub `haruhinho/sensei-score`（main ブランチ）
- 公開URL：https://sensei-score.senseiscore.workers.dev/
- main に push すると、Cloudflare Workers Builds が自動でビルド・公開します。

---

## 1. Supabase：データベースを作る

1. Supabase のプロジェクトを開き、左の **SQL Editor** →「New query」。
2. このリポジトリの `supabase/schema.sql` の中身をすべて貼り付けて **Run**。
   - 何度実行しても壊れないように作ってあります。
3. 左の **Project Settings → API**（または「API Keys」）で次の3つを確認します（Cloudflare に入れるときに使います）。
   - Project URL（`https://xxxx.supabase.co`）
   - anon / publishable キー（公開してよいキー）
   - service_role / secret キー（**秘密**）

## 2. Supabase：ログインの設定

1. **Authentication → URL Configuration**
   - Site URL：公開URL（`https://sensei-score.senseiscore.workers.dev`。独自ドメインを買ったらそちら）
   - Redirect URLs：上と同じURL、テスト用に `http://localhost:5173` も追加
2. **Authentication → Providers → Email**：有効にします。
   - ログインはメールアドレスとパスワードで行います。新規登録とパスワード再設定では、メールに届く**6桁の確認コード**を入力します（メールのリンクでは入りません）。
   - Email OTP Length：**6**
   - Email OTP Expiration：**3600** 秒（1時間）
   - Minimum password length：**10**、Password requirements：**Letters and digits**（サイトの決まりと同じ。サーバーでも確かめる）
   - Secure email change：**オン**（今のメールアドレスと新しいメールアドレスの両方でコードを確認）
3. **Authentication → Emails → SMTP Settings**（カスタム SMTP）：Supabase 標準のメール送信は1時間に数通しか送れないため、Brevo を使います。
   - Host：`smtp-relay.brevo.com`　Port：`587`
   - Username：Brevo の「SMTP & API」画面に出る SMTP のログイン名（`〜@smtp-brevo.com`）
   - Password：Brevo で作った SMTP キー（`xsmtpsib-…`。**秘密**。依頼者本人が入力）
   - Sender email：`senseiscorre@gmail.com`　Sender name：`Sensei 評価`
   - 送信元のアドレスは、Brevo の「Senders」で確認済みにしておきます。
4. **Authentication → Emails → Templates**：「Confirm sign up」「Reset password」「Change email address」「Magic link or OTP」（退会のときの本人確認）の文面に、確認コード `{{ .Token }}` を日本語・英語で入れます（設定済み）。「Password changed」「Email address changed」の通知も、日本語・英語の文面で有効にしてあります。
5. **Google でのログイン**
   1. Google Cloud Console（console.cloud.google.com）でプロジェクトを作成
   2. 「APIとサービス → OAuth 同意画面」を作成（アプリ名 Sensei 評価、外部、公開）
   3. 「認証情報 → OAuth クライアント ID」→ 種類「ウェブアプリケーション」
      - 承認済みの JavaScript 生成元：公開URL（`https://sensei-score.senseiscore.workers.dev`）
      - 承認済みのリダイレクト URI：次の2つ
        - 公開URLの末尾に `/` を付けたもの（`https://sensei-score.senseiscore.workers.dev/`。サイトが Google のアカウント選択画面から直接戻ってくるときに使う）
        - Supabase の Google 設定画面に表示される Callback URL（`https://xxxx.supabase.co/auth/v1/callback`。予備の経路で使う）
   4. 発行されたクライアント ID とシークレットを、Supabase の **Authentication → Providers → Google** に入れて有効にします。
   5. 同じクライアント ID を、Cloudflare のビルド変数 `VITE_GOOGLE_CLIENT_ID` にも入れます（手順3）。入っていないときは、Supabase 経由の予備の経路でログインします。

## 3. Cloudflare：サイトを公開する（Workers）

1. Cloudflare ダッシュボード →「Workers & Pages」→「作成」→「Git リポジトリをインポート」→ `haruhinho/sensei-score`
2. 設定
   - Worker 名（プロジェクト名）：`sensei-score`（`wrangler.jsonc` の `"name"` と同じにする）
   - Build command：`npm run build`
   - Deploy command：`npx wrangler deploy`
   - 出力ディレクトリの欄はありません（`wrangler.jsonc` で `dist` を指定済み）
3. **Build variables**（ビルドの設定の中。画面を作るときに使う、公開してよい値）

   | 名前 | 値 |
   |---|---|
   | `VITE_SUPABASE_URL` | Project URL |
   | `VITE_SUPABASE_ANON_KEY` | anon / publishable キー |
   | `VITE_GOOGLE_CLIENT_ID` | Google の OAuth クライアント ID（シークレットではない方） |
   | `VITE_ADS`（広告を始めるとき） | `on` |
   | `VITE_ADS_WALL`（広告を始めるとき） | `soft` または `hard` |

4. **Variables and Secrets**（Worker の「設定」タブ。サーバー処理で使う値）

   | 名前 | 値 | 種類 |
   |---|---|---|
   | `SUPABASE_URL` | Project URL | テキスト |
   | `SUPABASE_ANON_KEY` | anon / publishable キー | テキスト |
   | `SUPABASE_SERVICE_ROLE_KEY` | service_role / secret キー | **シークレット** |
   | `ANTHROPIC_API_KEY` | Anthropic の API キー | **シークレット** |
   | `AI_MODEL_FAST`（任意） | 投稿チェック・翻訳用。省略時 `claude-haiku-5-5` | テキスト |
   | `AI_MODEL_DEFAULT`（任意） | 要約用。省略時 `claude-sonnet-5-5` | テキスト |
   | `BREVO_API_KEY` | Brevo の API キー（`xkeysib-…`。SMTP キーとは別物） | **シークレット** |
   | `RESEND_API_KEY`（Brevo を使わないとき） | Resend の API キー | **シークレット** |
   | `MAIL_FROM` | `senseiscorre@gmail.com` | テキスト |
   | `MAIL_FROM_NAME`（任意） | `Sensei 評価`（省略時も同じ） | テキスト |
   | `CODE_PEPPER` | 教員の本人確認コードを保存するときに混ぜる、長いランダムな文字列 | **シークレット** |

   - `BREVO_API_KEY` は教員の本人確認のメール送信に使います。ログイン用のメール（手順2-3）とは別です。
   - `wrangler.jsonc` で週に1回（月曜 12:17 日本時間）、`BREVO_API_KEY` で Brevo の送信記録を読みます（メールは送りません）。キーが長く使われずに無効になるのを防ぐためです。
   - `wrangler.jsonc` は `keep_vars: true` なので、ここで入れた値は公開のたびに消えません。

5. 「デプロイ」タブから再デプロイします。`VITE_` の値を変えたときは必ず再デプロイしてください（ビルド時に画面に組み込まれるため）。
6. 公開URLを開いて確認し、このURLを手順2の Site URL / Redirect URLs と Google の設定に入れます。

### 公開できたかの確認

- ブラウザで `https://api.github.com/repos/haruhinho/sensei-score/commits/<コミットのsha>/check-runs` を開き、`Workers Builds: sensei-score` が `completed` / `success` になれば公開済みです。

## 4. 自分を管理者にする

1. 公開したサイトで、自分のメールアドレスか Google で新規登録してログイン
2. Supabase の SQL Editor で次を実行（メールアドレスは自分のものに）
   ```sql
   insert into public.admins(user_id)
   select id from auth.users where email = 'あなたのメールアドレス';
   ```
3. サイトを再読み込みすると、フッターに「管理」が出ます。

## 5. 大学と先生の登録

### 全国の大学を取り込む

1. 文部科学省「学校コード」のページ（https://www.mext.go.jp/b_menu/toukei/mext_01087.html）から、**大学**の学校コード一覧（CSV）をダウンロード
2. サイトの「管理」ページの「大学一覧の取り込み」で、その CSV を選んで実行
   - 短期大学も入れたいときはチェックを入れます
   - 何度取り込んでも重複しません（学校コードで上書き）

### 大学の英語名を登録する

- 「管理」ページの「大学の英語名の一括登録」で、見出し（大学名 または 学校コード、英語名）のある CSV を読み込みます。
- 英語名は各大学の公式の表記だけを使います。これまでに使ったデータと出典は `supabase/data/` にあります。

### 先生の一括追加

「管理」ページの「先生の一括追加」で、先生の一覧（CSV）をまとめて登録できます。

- 「見本のCSVをダウンロード」で形式を確認できます（列：大学、氏名、ふりがな、英語表記、学部、学部（英語））。英語表記（アルファベットの氏名）は必須です。
- 大学は、一覧と同じ正式名称か学校コードで書きます。
- すでに登録されている先生（日本語名・英語名が同じ人）は追加されません。同じ大学に同姓同名の別の先生がいる場合は、管理画面からではなく通常の「先生を追加」から登録してください。
- 名簿は各大学が公開している教員紹介ページなどの公式の情報源から作り、現職の教授・准教授・講師・助教だけを入れます。researchmap など規約で営利目的の利用や大量取得を禁じているサービスからは取り込まないでください。

## 6. データベースの変更（更新のたびに）

コードの更新でデータベースの変更が必要になったときは、`supabase/migrations/` に SQL ファイルを追加します。Supabase の SQL Editor で、まだ実行していないファイルの中身を貼り付けて Run してください。

- **2026-12-19 時点で、`supabase/migrations/` のファイルはすべて実行済みです（20261219_grade_points_favorites.sql と 20261219b_security.sql を含む）。**
- 基本的に何度実行しても大丈夫なように作ってあります。ただし `20261027b_delete_no_english.sql` は英語名のない先生を**削除する**一度きりの処理なので、もう一度実行しないでください。
- 長い SQL は、リポジトリに push してから raw.githubusercontent.com の該当コミットの URL を開いて中身をコピーすると、打ち直さずに済みます。

## 7. 公開前に必ずやること

- **規約・ポリシーの【 】を埋める**：`src/i18n.js` の利用規約・プライバシーポリシーなどにある【運営者名】【所在地】【代表者氏名】などを、実際の情報に書き換えて GitHub に上げ直してください（日本語・英語の両方）。運営者情報のページは削除済みで、運営者の氏名・住所は請求があれば答える形にしています。
- **Anthropic の利用上限**：console.anthropic.com の「Limits」で月の上限額を設定しておくと、使いすぎを防げます。
- **Supabase のバックアップ**：無料プランには自動バックアップがありません。利用者が増えたら Pro プランを検討してください。

## 8. 独自ドメインと迷惑メール対策

今は gmail.com のアドレスを Brevo から送っているため、SPF / DKIM / DMARC がそろわず、確認メールが迷惑メールに入ることがあります。根本の対策は独自ドメインです。

1. 独自ドメインを購入（Cloudflare Registrar なら原価、.com で年1,500円前後）
2. Cloudflare の Worker の「ドメイン」設定で接続し、手順2の Site URL / Redirect URLs と Google の設定（JavaScript 生成元・リダイレクト URI）を新しいドメインに更新
3. Brevo の送信元の設定（Domains）でドメインを追加し、表示される DNS レコードを Cloudflare の DNS に入れて認証する
4. 送信元を新しいドメインのアドレスに変える（Supabase の SMTP の Sender email と、Worker の `MAIL_FROM`）。Brevo の SMTP キー・API キーはそのまま使えます。

## 9. 広告（AdSense）を入れるとき

1. 独自ドメインを用意する（手順8）
2. ある程度レビューが集まってから AdSense に申請
3. 審査に通ったら、`src/ads.js` の説明に従い、ビルド変数 `VITE_ADS` などを設定し、`worker/index.js` の CSP に広告の配信元を足します（利用者情報の外部送信のページの更新も必要です）。

---

### うまく動かないとき

- 「読み込めませんでした」：`VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` を確認して再デプロイ
- 投稿時に「AIのチェックが使えません」：`ANTHROPIC_API_KEY` を確認
- 投稿時に「投稿できませんでした」：`SUPABASE_SERVICE_ROLE_KEY` と `SUPABASE_URL` を確認
- 確認コードのメールが届かない：迷惑メールフォルダ、手順2-3の SMTP 設定、Brevo の送信記録（ログ）を確認
- 教員の本人確認のメールが届かない：`BREVO_API_KEY`（または `RESEND_API_KEY`）と `MAIL_FROM` を確認
- Google でログインできない：Google のクライアント ID が `VITE_GOOGLE_CLIENT_ID` と Supabase の Google 設定で同じか、JavaScript 生成元とリダイレクト URI に公開URLが入っているかを確認
- 想定外のエラーでは、メッセージの末尾に短い記号（例：（session_not_found））が出ます。原因を調べるときに使います。
