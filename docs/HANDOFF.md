# Sensei 評価（Sensei Score）引き継ぎ書

最終更新：2026-12-19（docs/SETUP.md を今の仕組みに合わせて見直した時点）
このファイルは、別のチャット・別の作業者が、これまでの経緯と約束ごとを正確に引き継ぐためのものです。
新しいチャットでは、最初にこのファイルと `docs/SETUP.md` を読んでから作業してください。

---

## 1. プロジェクトの概要

- サイト名：Sensei 評価（英語名 Sensei Score）。日本の大学の先生（と大学そのもの）を学生が評価・レビューするサイト。
- 公開URL：https://sensei-score.senseiscore.workers.dev/
- リポジトリ：GitHub `haruhinho/sensei-score`（main ブランチ）
- 公開の流れ：main に push すると Cloudflare Workers Builds が自動でビルド・公開する（push 時に git が "moved" と表示するのは正常）。
- データベース・ログイン：Supabase（プロジェクト ID `wmpwlqpyenrccggpszqm`）
- 運営者のメールアドレス（送信元）：senseiscorre@gmail.com（表示名「Sensei 評価」）

## 2. 依頼者（ユーザー）とのやりとりの約束

- 返答は必ず日本語。意見を求められたら率直に答える。
- 作業の結果は、何を直したか・直せなかったか・理由を、正直に短くまとめて報告する。
- UI はどのブラウザでも同じ見た目にする（Chrome/Edge だけの機能は使わない）。
- スマホとPCで表示に相違を作らない（2026-12-19 の依頼。画面幅で切り替える CSS の @media は使わない。狭い画面では clamp() などで文字・余白だけ縮める）。
- 文字の大きさを急に変えない。ページ間で文言・エラーの出し方・表示位置をそろえる。
- 文末の「。」は残す。改行位置にある「、」は消す（brComma）。
- 入力ページに「必須」「任意」の表示は出さない（未入力の警告は出す）。
- ポップアップは必ず右上の×で閉じられる（確認の質問の×は「やめる」と同じ。ユーザー名登録の×はログアウト）。
- 読み込み中は画面を白いまま止めず、必ず短いメッセージ付きの読み込み表示を出す。
- 情報は信頼できる公式の出典だけを使い、推測や作り話を載せない（大学の英語名など）。

### 安全上の約束（必ず守る）

- 秘密の値（API キー、SMTP キー、パスワード、トークン）をチャットで求めない・受け取らない。入力欄にこちらで入れない。依頼者本人に入れてもらう。
- 依頼者のメールアドレスを関係ないサービスに送らない。
- researchmap など利用規約で禁止されているサイトはスクレイピングしない。robots.txt を守る。Cloudflare のチャレンジを回避しない。
- 先生の一覧（ロスター）は、公式の情報源から、現職の教授・准教授・講師・助教だけを入れる。
- 依頼者に SQL を実行してもらうときは、SQL をそのまま返答に書く。
- npm の `budoux` の導入は安全チェックで止められた。依頼者が明示的に頼まない限り再挑戦しない（代わりに自作の `src/linebreak.js` を使っている）。
- コミットメッセージの最後には次の2行を付ける：
  - `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`
  - `Claude-Session: https://claude.ai/code/session_0137eaCbePDmXDLTjn9DYUGr`

## 3. 構成

| 場所 | 中身 |
|---|---|
| `index.html` | 外枠。`<main id="app">` には起動前の「読み込んでいます…」を最初から入れてある |
| `src/main.js` | 画面のほぼすべて（約2900行）。ルーティング、各ページ、ログイン、管理画面、マイページ |
| `src/core.js` | Supabase クライアント、データ読み込み（`L.unis/profs/prof/reviews…`）、共通の型変換 |
| `src/i18n.js` | 日本語・英語の文言。後から足した文言は末尾の `Object.assign(T.ja/T.en, …)` に追記し、`export const TERMS_VERSION` の直前に置く |
| `src/style.css` | すべての見た目。末尾に追記していく方式（後の指定が前を上書き） |
| `src/busy.js` | fetch を包み、書き込みや AI などが 250ms を超えたら全画面の読み込み表示（`.gbusy`）を出す。main.js の最初で import |
| `src/linebreak.js` | 日本語の文節で `<wbr>` を入れる自作の改行処理。`.msg` は「。」ごとに改行 |
| `src/ads.js` | 広告ブロック対応（現在はオフ。`VITE_ADS=on` で有効） |
| `src/dept.js` | 学部名の英訳など |
| `worker/index.js` | Cloudflare Worker。`/api/*` を `functions/api/*.js` に振り分け、CSP を付ける。週1回の cron でメール送信キーを使う |
| `server/lib.js` | `db`、`moderate`（AI による投稿チェック）、`sendMail`（Brevo の API、なければ Resend）、`handler` |
| `functions/api/` | post-review / post-exam / post-school / post-reply / claim-start / claim-verify / summarize / translate / delete-account / delete-exam |
| `supabase/schema.sql` | データベースの全体。`supabase/migrations/` に変更ごとの SQL（すべて実行済み） |
| `supabase/data/` | 大学の英語名データ（出典つき） |
| `docs/SETUP.md` | 公開までの手順書 |

### 環境変数（値はここに書かない）

- フロント（ビルド時）：`VITE_SUPABASE_URL`、`VITE_SUPABASE_ANON_KEY`、`VITE_GOOGLE_CLIENT_ID`、（広告を始めるとき）`VITE_ADS`、`VITE_ADS_WALL`
- Worker：`SUPABASE_URL`、`SUPABASE_ANON_KEY`、`SUPABASE_SERVICE_ROLE_KEY`、`ANTHROPIC_API_KEY`、`AI_MODEL_DEFAULT`、`AI_MODEL_FAST`、`BREVO_API_KEY`（または `RESEND_API_KEY`）、`MAIL_FROM`、`MAIL_FROM_NAME`、`CODE_PEPPER`
- `wrangler.jsonc` は `keep_vars: true`（管理画面で入れた変数を公開時に消さない）

## 4. 主な仕組み

### ログイン・登録（Supabase Auth）

- メール＋パスワード、または Google。新規登録はユーザー名が必須（`user_metadata.display_name`）。名前がない人には必須の名前登録ポップアップ（×でログアウト）。
- 新規登録は「同意します」のチェックが必須。Google で新規登録するときも先にチェックを確認し、同意は `localStorage kohyo.agreed` 経由で登録後に記録する。ログイン画面から Google で初めて入った人には、ログイン後に同意画面が出る。
- 確認コードは6桁（Supabase の Email OTP length = 6、有効期限 3600 秒）。
  - 6桁を入れても自動では確かめない。「確認する」を押したときに確かめる。
  - 送信は、どの画面・どのメールアドレスでも前の送信から120秒あける（`localStorage kohyo.codeAt`、`codeLeft()/codeMark()/codeWaitMsg()`）。新規登録・パスワード再設定・教員の本人確認で共通。
  - コードの誤りは「確認コードが違います。」、送ってから1時間を過ぎたときだけ「有効期限が切れました」（Supabase は両方に同じ返事をするので時間で分ける：`codeErr()`）。
  - 途中の状態は `sessionStorage`（kohyo.pendingSignup / kohyo.pendingReset、1時間）に残し、タブを切り替えても続きから。
- パスワード再設定：コード → 新しいパスワード（ポップアップ内）→ 保存したらログアウト → ログイン画面（メール入力済み）で新しいパスワードでログイン。正しいコードだけではログインしない（`S.recoveryPending`、sessionStorage kohyo.recovering）。やめた場合は「このブラウザだけ」ログアウト（`signOut({scope:"local"})`）。
- 「ログインに戻る」は、再設定・新しいパスワード・コード入力の各画面でポップアップの一番下。
- エラー文は画面ごとに出し分ける（`authErr(error, su, ctx)`。ctx = "pw" / "code"）。想定外のエラーには末尾に短い記号（例：（session_not_found））を付け、原因を調べられるようにしている。
- メール送信：Supabase のカスタム SMTP に Brevo（smtp-relay.brevo.com:587、送信元 senseiscorre@gmail.com）。キーは依頼者が自分で Supabase に入力済み。メールの文面（確認コード・再設定）は日本語＋英語で設定済み。

### ポップアップ

- `modal()` が共通。どのポップアップにも×を付ける。重ねて開ける（MODALS）。戻るボタンで一番上のポップアップから閉じる。進むで認証ポップアップを開き直す（`_reopen`）。
- 外側のクリックは、押し始めと離した位置がどちらも外側のときだけ閉じる。
- `v.dataset.req` があるポップアップは外側では閉じない（×だけ）。

### 投稿・管理

- 投稿（レビュー・過去問／資料・大学の評価・先生の返信）は AI でチェック（`moderate`）。過去問は授業名との照合をしない（不適切・スパムだけ止める）。
- 投稿は編集でき、「編集済み」と表示。編集前は `post_edits` に残る。
- 自動要約（`summarize`）はレビューの内容が変わったときだけ作り直し、レビューが2件未満なら出さない。
- 教員の本人確認：大学のメールアドレスに確認コード → 管理者が承認。本人確認済みの表示は出さず、先生の返信にだけ「本人」と表示する。
- 管理画面：
  - 通報・削除依頼・本人確認の申請・非表示の一覧。すべて同じカードの形（`admCard`）、日時は `fmtDT`、絞り込みと並べ替え（`admFilter/admTools`）。
  - 状態は「未対応／対応済み」を手動で切り替える。切り替えも経歴に残る（admin_log の action：hidden/deleted/kept/restored/done/reopened）。
  - 通報のカード：投稿の本文は出さない。「通報された投稿」（投稿日と「この投稿を開く」＝ページを開いてその投稿へ移り、オレンジの枠で数秒目立たせる）と「投稿した人」（ユーザー名とメールアドレス、RPC `admin_user_info`）を出す。通報した人のコメントは出す。
  - 削除依頼のカードも、通報と同じ形で管理者の操作の経歴をたどれる。
- マイページ：
  - 追加した先生・大学は、20件までは「もっと見る」で全部。20件を超えたときだけ、管理画面と同じ下線の形の名前検索。
  - 自分の通報・削除依頼：対象・結果（確認中／非表示になりました／削除されました／確認しました（変更なし））・種類と日付・選んだ理由（または依頼した内容）。結果は RPC `my_request_outcomes`。
  - メール登録の人はパスワード変更ができる。退会は「退会する」と入力してから。退会すると投稿も消え、完了画面（#bye）が出る。

### 表示

- スマホとPCで同じルール（2026-12-19）。ヘッダーはどの画面でも上に固定。フッターは3列。先生の一覧は6列（狭い画面は横にずらす・右端に影）。2列の部分は、幅が足りないときだけ自然に縦に並ぶ（PCでも同じ）。
- 日本語の文は両端そろえにしない（字の間隔が広がって大きさが違って見えるため）。
- 付箋風の表示（`p.note`、`.letter`）。
- 形の使い分け（2026-12-19）：丸（ピル形）＝押すもの（ボタン・言語・プルダウンを開くボタン・選択肢）、四角＝まとまり・入れ物（ポップアップ・枠の入力欄・評価の数字・状態の印・付箋）、下線＝1行の入力欄・タブ・見出し・リンク（下線のものは変えない）。黒の塗りは決定ボタンだけで、選んだ状態は「黒い枠＋薄い塗り」。
- 並列の要素の大きさ（2026-12-19）：ページの見出し 36px、区切りの見出し 18px（タブと同じ）、本文 16px、フォームの説明 15px・灰色、日付・補足 14px、小さな列名・欄名 13px・太字・灰色。ボタンは大きさに関係なく太字。文字だけの操作（編集・通報・変更する）は灰色、削除だけ赤。状態の印（`.mark`／`.mk2`）は四角・13px・太字・黒字で、緑＝済み・表示中、橙＝確認中・未対応・非表示中。

## 5. データベース（Supabase）で最近足したもの

- `admin_log`：kind に `removal`、action に `done/reopened` を追加。`author_id`（投稿した人）と `professor_id`（どの先生の投稿か）を追加。
- RPC `admin_user_info(ids uuid[])`：管理者だけ、ユーザー名とメールアドレスを返す。
- RPC `my_request_outcomes()`：本人の通報・削除依頼の結果だけを返す。
- `universities.name_en`：添付 CSV の211校（全部登録済みだった）、NIC-Japan（大学改革支援・学位授与機構。英語名は文部科学省「全国大学一覧」による）の英語名で869校、公式サイト等で個別確認した6校を登録。出典は `supabase/data/`。

### Supabase の SQL の実行方法（作業者がブラウザから行う場合）

SQL Editor で `window.monaco.editor.getModels()[0].setValue(sql)` → `.monaco-editor textarea` にフォーカス → Ctrl+Enter。
「Potential issue detected」が出たら Run query。結果は `[role=gridcell]` から読む。
長い SQL は、リポジトリに push してから raw.githubusercontent.com の該当コミットの URL から fetch して入れると、打ち直さずに済む。

### 公開の確認

ブラウザで `https://api.github.com/repos/haruhinho/sensei-score/commits/<sha>/check-runs` を開き、`Workers Builds: sensei-score` が completed / success になるのを待つ。
（または公開中のサイトの CSS に新しい指定が入っているかを確かめる。）

### ローカルでの確認

`VITE_SUPABASE_URL=https://abcd.supabase.co VITE_SUPABASE_ANON_KEY=sb_publishable_test npx vite build --outDir /tmp/dist-test` でビルドし、`python3 -m http.server` で配信、Playwright（Chromium のみ）で Supabase をモックして画面を撮って確認してきた。
モックの注意：単一行の取得（Accept に vnd.pgrst.object）には配列ではなく1件を返す。先生のページは `professor_stats` を読む。

## 6. 残っていること・依頼者の判断待ち

1. **パスワード再設定で「保存できない」件 → 解決済み（2026-12-19）**
   2026-12-14 に新しいパスワードを保存できなかった件。中断時のログアウトをこのブラウザだけにするなどの対策の後、依頼者が再度試して再設定できたことを確認した。

2. **確認メールが迷惑メールに入る件**
   gmail.com の送信元を Brevo から送ると、SPF/DKIM/DMARC がそろわないのが原因。根本の対策は独自ドメインを買い、Brevo でドメイン認証（DNS 設定）をすること。
   → 依頼者がドメインを買うかどうか判断待ち。ドメインを替えても Brevo の SMTP キーはそのまま使える。

3. **英語名がまだない大学（31校）**
   2025年以降に新設・改称した大学・短大で、英語では日本語名がそのまま表示される。次の31校：
   日本赤十字東北看護大学、ぐんま未来大学、日本栄養大学、教育テック大学院大学、東京経営大学、開志創造大学、清泉大学、コー・イノベーション大学、岡崎大学、京都光華大学、大阪常磐会大学、和泉大学、大阪医療大学、福岡国際音楽大学、西日本看護医療大学、武雄アジア大学、光塩学園短期大学、日本赤十字東北看護大学介護福祉短期大学部、作新学院大学短期大学部、那須短期大学、ぐんま未来大学短期大学部、日本栄養大学短期大学部、上田短期大学、清泉大学短期大学部、愛知学泉大学短期大学部、岡崎短期大学、京都光華大学短期大学部、大阪総合保育大学短期大学部、大阪常磐会大学短期大学部、和歌山信愛短期大学、福岡短期大学
   注意：「Seisen University」は東京の清泉女子大学の公式英語名なので、長野の清泉大学に使ってはいけない。
   → 各大学の公式サイトで1校ずつ確認して入れる予定。

4. **SMTP の値の扱い**
   依頼者には「SMTP のログイン名（〜@smtp-brevo.com）は Brevo でいつでも見られるので控えなくてよい。SMTP キー（xsmtpsib-…）は Supabase に保存済みで、失くしても Brevo で作り直して入れ直せばよい。残すならパスワード管理アプリに」と案内済み。

5. **広告（AdSense）**：まだ入れていない。入れるときは `docs/SETUP.md` の「7. 広告」と `src/ads.js` の説明に従い、CSP に配信元を足す。

## 7. これまでの主な依頼の流れ（要約）

- 2026-10〜12-11：サイトの基本機能、先生・大学の評価、過去問共有、管理画面、削除依頼、教員の本人確認、多言語、付箋風の表示などを作成・調整。
- 12-11〜12-13：管理画面の統一（カード・日時・絞り込み・手動の対応済み）、通報と削除依頼の扱い、PDF の表示、投稿の編集、ユーザー名必須、確認コードを自分たちの送信元から（Brevo）、迷惑メール対策の相談、パスワード変更、退会の流れ、ポップアップの戻る・進む。
- 12-14：「。」「、」の扱い、必須／任意の削除、読み込み表示の統一、パスワード再設定の流れの簡素化、大学英語名の修正、×の統一、白い画面の解消、管理画面の通報・削除依頼の経歴と投稿者表示、本人表示、確認コードの120秒共通・自動送信なし・エラー文の統一、項目名の縦位置、マイページの検索と通報・削除依頼の結果表示、Google 新規登録の同意、管理画面で投稿へ移動。
- 12-19：スマホとPCの表示の相違をなくす（ヘッダー固定、フッター3列、ポップアップの形、一覧の列など）。引き継ぎ書を作成。SETUP.md と README.md を今の仕組み（Workers・Brevo・6桁コード・Google の直接ログイン）に合わせて書き直し。パスワード再設定の件は解決を確認。
