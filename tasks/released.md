# Foodfolio 反映済み機能

`tasks/unreleased.md` で指定した必要な反映先がすべて反映済みになった項目を、日付とversion情報を保ったまま記録する。
日付は日本時間（JST）の `YYYY-MM-DD`、iOSは `version (build)`、Cloud RunはGit SHAとservice revisionを記載する。

## 2026-12-31

- [x] `REL-20261231-02` Instagram画像の寸法情報がない場合に推奨画像候補を選ぶ
  - 内容: 画像候補の画素数が同点の場合にyt-dlp推奨thumbnailを優先し、150×150の小画像が選ばれる不具合を修正する。既知の最大画素数選択、投稿順、動画処理は維持する
  - PR: [#160](https://github.com/Kay-pht/foodfolio/pull/160)
  - main反映: `3e9e937a980d88eec2ab78e2d859070da4fe3c73`（PR #160）
  - 必要な反映先:
    - [x] Cloud Run（dev API / Worker） — 反映日: `2026-12-31`、SHA: `3e9e937a980d88eec2ab78e2d859070da4fe3c73`、API `foodfolio-dev-api-00067-j6t` / Worker `foodfolio-dev-worker-00066-zgx`、Ready、traffic 100%、配信digest: `sha256:6ecf4a952bf272d8ef8c7340ba5e923cb0004963f3d3134956d869fb53cc208c`、OCI index: `sha256:3d25b1ef1383c903f662517dca4defb0f1326c6b343cb64900bcb0b08ecde320`、[自動デプロイ・照合成功](https://github.com/Kay-pht/foodfolio/actions/runs/52880167303)
  - 備考: API health HTTP 200。実環境の一時テストユーザーから12/19に失敗した画像投稿を新規登録し、同Workerのinstagram_media経路で2回目の解析が完了（初回AI_SCHEMA_INVALIDで既存retry、材料9件・手順4件）。別の過去メタデータ失敗Reelも同Workerのinstagram_media経路で初回完了（材料15件・手順13件）。一時ユーザーを削除し再ログイン拒否を確認。既存利用者の失敗レシピは変更しない

- [x] `REL-20261231-01` Instagram投稿のログイン画面リダイレクトで元投稿URLを保持する
  - 内容: HTTPS直接投稿のHTML取得がInstagramログイン画面へリダイレクトされた場合、ログイン画面のmetadataを除外し、元投稿URLで既存の匿名media取得経路へ進む
  - PR: [#159](https://github.com/Kay-pht/foodfolio/pull/159)
  - main反映: `6d0a8eff111e82e423e26c10061ca9ff5e35672b`（PR #159）
  - 必要な反映先:
    - [x] Cloud Run（dev API / Worker） — 反映日: `2026-12-31`、SHA: `6d0a8eff111e82e423e26c10061ca9ff5e35672b`、API `foodfolio-dev-api-00066-msk` / Worker `foodfolio-dev-worker-00065-96z`、Ready、traffic 100%、配信digest: `sha256:520a804b334a0d7afc73fb8f20ed56c8235289b97030a972412e14312baee18a`、OCI index: `sha256:0cde4c3def0b9ffda06a54caf3412449c308f082070ee5e5422a39e0b7c260aa`、[自動デプロイ・照合成功](https://github.com/Kay-pht/foodfolio/actions/runs/52876794476)
  - 備考: API health HTTP 200。実環境の一時テストユーザーから12/30の通知に一致する失敗Reel2件を新規登録し、同Workerの初回text経路で両方完了（材料8件・手順6件、材料7件・手順3件）。ログイン画面へのリダイレクト経路は本番試行では発生せず、制御再現によるローカル検証の証拠と区別する。元の失敗時の最終URLは未記録。テストユーザーの削除と再ログイン拒否を確認。#160の後続デプロイにも修正を含む

## 2026-10-16

- [x] `REL-20261016-02` 稼働用レシピ解析の出力上限を10000トークンへ統一し、Z.aiの個別timeoutを180秒にする
  - 内容: Z.aiの全媒体・text/ordered media/legacy videoとYouTube用Gemini fallbackで、共通定数`RECIPE_EXTRACTION_MAX_OUTPUT_TOKENS`を参照する。Instagram以外のZ.aiは4000、Geminiは8192から10000へ変更する。Z.aiの個別リクエスト期限は全経路で120秒から180秒へ延長する。reasoning_effort lowはInstagram限定のまま維持し、過去のPoC設定は変更しない
  - PR: [#144](https://github.com/Kay-pht/foodfolio/pull/144)
  - main反映: `8e75ea7c1b2042a50ab7ca9ffd8714d51064fd11`（PR #144まで取り込み済み）
  - 必要な反映先:
    - [x] Cloud Run（dev Worker） — 反映日: `2026-10-16`、SHA: `8e75ea7c1b2042a50ab7ca9ffd8714d51064fd11`、revision: `foodfolio-dev-worker-00060-jss`、Ready、traffic 100%、digest: `sha256:567f8b34a417f9a44935b009127d0568cf9acc805649a0cce152c0170aabd587`、[自動デプロイ・照合成功](https://github.com/Kay-pht/foodfolio/actions/runs/38870286716)
  - 備考: Backend専用変更のためiOS build更新は不要。元の実装PRでは実API試行、Workerデプロイ、既存レシピの再解析は対象外。その後、既存自動デプロイでWorkerへの反映を確認した。上限到達やtimeoutの解消は実環境では未確認。Worker・Cloud Tasksは600秒のままとし、全体の残り時間共有は行わない。本文解析・動画取得・動画解析の合計が600秒を超え得る制約は残る

- [x] `REL-20261016-01` Instagramの明確な閲覧制限をログ・通知で識別し、不要な再試行を止める
  - 内容: 取得ツールが明示する年齢制限・ログイン要求・閲覧対象制限を固定分類で記録し、metadata取得と単一動画downloadの内部再試行・Cloud Tasks再配送を終了する。曖昧な応答・通信障害は既存の再試行を維持する
  - PR: [#145](https://github.com/Kay-pht/foodfolio/pull/145)
  - main反映: `8e75ea7c1b2042a50ab7ca9ffd8714d51064fd11`（PR #144まで取り込み済み）
  - 必要な反映先:
    - [x] Cloud Run（dev Worker） — 反映日: `2026-10-16`、SHA: `8e75ea7c1b2042a50ab7ca9ffd8714d51064fd11`、revision: `foodfolio-dev-worker-00060-jss`、Ready、traffic 100%、digest: `sha256:567f8b34a417f9a44935b009127d0568cf9acc805649a0cce152c0170aabd587`、[自動デプロイ・照合成功](https://github.com/Kay-pht/foodfolio/actions/runs/38870286716)
  - 備考: Backend専用変更。匿名取得の範囲を維持し、ログイン・cookie注入・年齢確認の回避は追加しない。既存summary/nextAction/diagnosticDetailを使うため新しい監視設定は不要

- [x] `REL-20261009-01` Instagram解析の出力打ち切りを緩和する
  - 内容: Instagramのcaption text・ordered media・legacy videoに限り、Z.aiの出力上限を4000から10000へ増やし、reasoning_effortをlowにする。既存ルーティング・最大3回の配送再試行・prompt・schema・120秒timeoutは維持する
  - PR: [#143](https://github.com/Kay-pht/foodfolio/pull/143)
  - main反映: `8e75ea7c1b2042a50ab7ca9ffd8714d51064fd11`（PR #144まで取り込み済み）
  - 必要な反映先:
    - [x] Cloud Run（dev Worker） — 反映日: `2026-10-16`、SHA: `8e75ea7c1b2042a50ab7ca9ffd8714d51064fd11`、revision: `foodfolio-dev-worker-00060-jss`、Ready、traffic 100%、digest: `sha256:567f8b34a417f9a44935b009127d0568cf9acc805649a0cce152c0170aabd587`、[自動デプロイ・照合成功](https://github.com/Kay-pht/foodfolio/actions/runs/38870286716)
  - 備考: 再取得入力5投稿×3ローカルジョブは15/15完了。media timeoutと材料欠落は残る。本番完了率・端末表示は未測定。Backend専用変更のためiOS build更新は不要。詳細は[追加検証](../docs/instagram-caption-retry-validation.md)

## 2026-10-06

- [x] `REL-20261005-01` Foodfolio 1.0.3をAppleへアップデート申請する
  - 内容: 公開中の1.0.2 (15)からパッチ番号を上げ、mainのメモ追加・表示改善・200字上限と作り方編集・ドラッグ並べ替えを1.0.3 (16)へ含める
  - PR: 準備 [#139](https://github.com/Kay-pht/foodfolio/pull/139)、申請・公開記録 [#140](https://github.com/Kay-pht/foodfolio/pull/140)。対象機能は [#133](https://github.com/Kay-pht/foodfolio/pull/133) / [#134](https://github.com/Kay-pht/foodfolio/pull/134) / [#135](https://github.com/Kay-pht/foodfolio/pull/135) / [#137](https://github.com/Kay-pht/foodfolio/pull/137) / [#138](https://github.com/Kay-pht/foodfolio/pull/138)
  - main反映: `1b0e95d01aca9da29796eb414b070a953ad302ae`（準備PR #139）
  - 必要な反映先:
    - [x] TestFlight内部テスト — 反映日: `2026-10-05`、version: `1.0.3 (16)`、Build ID: `04094ec3-5d57-4f0d-88a8-c447acc6d6d5`、group: `Foodfolio Internal`
    - [x] App Store本番 — 反映日: `2026-10-06`、version: `1.0.3 (16)`、Build ID: `04094ec3-5d57-4f0d-88a8-c447acc6d6d5`、version ID: `35229013-f68c-4595-a000-ba8f6a517246`、`READY_FOR_SALE`。2026-10-07にAppleの[日本向け公開lookup](https://itunes.apple.com/lookup?id=6806783378&country=jp)とApp Store Connectで確認
    - [x] Cloud Run（dev API / Worker） — 確認日: `2026-10-05`、source: `493ed7ea9d12e378510d1c2c0a2b2583a61830df`、API `foodfolio-dev-api-00052-2tz` / Worker `foodfolio-dev-worker-00056-jnj`、Ready、traffic 100%。Deploy dev Run `37217030911`でmigration未適用なしを確認。配布前の再取得でも同じrevisionとtrafficを確認。DBで9 migrations適用済み、メモmigration適用済み、未完了・rollbackなし
  - 備考: 2026-10-05 11:35（JST）にApp Review提出済み。Submission ID `f80cf6e3-ad26-4410-aa96-62286a4f4b21`、提出時点ではversion / submissionともに`WAITING_FOR_REVIEW`、`MANUAL`。2026-10-07の再取得でversionは`READY_FOR_SALE`、submissionは`COMPLETE`。公開日時は2026-10-06 06:27:33（JST）。新しい審査用アカウントのログイン・APIアクセス確認とApple登録を完了。申請時のエージェント作業範囲は人間による準備PRマージ後のApp Review提出まで。その後のユーザーによる一般公開を確認した。メモ追加PR #133には`20260930152000_add_recipe_memo`が含まれる。ローカル検証、CI、merge、API / DB反映、Apple upload、processing、内部配布、審査申請を別の証跡として記録する

- [x] `REL-20261004-02` メモ画面と保存ボタンを改善し、上限を200字にする
  - 内容: メモシートを半分程度の高さで開き、必要時に広げられるようにする。入力欄を数行分に縮め、保存中のボタン形状を維持する。iOS・APIの保存上限を200字に揃える
  - PR: [#138](https://github.com/Kay-pht/foodfolio/pull/138)
  - main反映: `493ed7ea`（PR #138）
  - 必要な反映先:
    - [x] TestFlight内部テスト — 反映日: `2026-10-05`、version: `1.0.3 (16)`、Build ID: `04094ec3-5d57-4f0d-88a8-c447acc6d6d5`、group: `Foodfolio Internal`
    - [x] App Store本番 — 反映日: `2026-10-06`、version: `1.0.3 (16)`、Build ID: `04094ec3-5d57-4f0d-88a8-c447acc6d6d5`、version ID: `35229013-f68c-4595-a000-ba8f6a517246`、`READY_FOR_SALE`。2026-10-07にAppleの[日本向け公開lookup](https://itunes.apple.com/lookup?id=6806783378&country=jp)とApp Store Connectで確認
    - [x] Cloud Run（dev API） — 確認日: `2026-10-05`、source: `493ed7ea9d12e378510d1c2c0a2b2583a61830df`、revision: `foodfolio-dev-api-00052-2tz`、Ready、traffic 100%
  - 備考: DB migrationなし。既存データ対応は不要とユーザー確認済み。APIとiOSの文字数判定を前後空白除去後のUnicode scalar数へ揃える。前後空白の除去対象はサーバーと同じ集合を使い、ゼロ幅スペースなど除去対象外の文字も200字制限に含める

- [x] `REL-20261004-01` 手順のドラッグ並べ替えとメモ全文の表示条件を改善する
  - 内容: レシピ編集の各手順に右端の三本線つまみを常時表示し、ドラッグで順序を入れ替える。削除ボタンを残し、上下ボタンを廃止する。メモの「全文を見る」は表示幅・文字サイズに対して本文が実際に3行で省略される場合だけ表示する
  - PR: [#137](https://github.com/Kay-pht/foodfolio/pull/137)
  - main反映: `11c1aee7`（PR #137）
  - 必要な反映先:
    - [x] TestFlight内部テスト — 反映日: `2026-10-05`、version: `1.0.3 (16)`、Build ID: `04094ec3-5d57-4f0d-88a8-c447acc6d6d5`、group: `Foodfolio Internal`
    - [x] App Store本番 — 反映日: `2026-10-06`、version: `1.0.3 (16)`、Build ID: `04094ec3-5d57-4f0d-88a8-c447acc6d6d5`、version ID: `35229013-f68c-4595-a000-ba8f6a517246`、`READY_FOR_SALE`。2026-10-07にAppleの[日本向け公開lookup](https://itunes.apple.com/lookup?id=6806783378&country=jp)とApp Store Connectで確認
  - 備考: iOSのみ。API・DB・同期契約は変更しない。全文表示済みのメモは既存のメニューから編集できる

- [x] `REL-20261003-02` レシピ詳細でメモ本文を見やすく表示する
  - 内容: 保存済みメモがある場合、レシピ詳細のタグと材料の間に「自分のメモ」カードを表示し、本文冒頭を最大3行までその場で読めるようにする。「全文を見る」から既存のメモシートを開けるようにし、従来の小さな「メモ」ショートカット表示は廃止する
  - PR: [#135](https://github.com/Kay-pht/foodfolio/pull/135)
  - main反映: `4455b8f8`（PR #135）
  - 必要な反映先:
    - [x] TestFlight内部テスト — 反映日: `2026-10-05`、version: `1.0.3 (16)`、Build ID: `04094ec3-5d57-4f0d-88a8-c447acc6d6d5`、group: `Foodfolio Internal`
    - [x] App Store本番 — 反映日: `2026-10-06`、version: `1.0.3 (16)`、Build ID: `04094ec3-5d57-4f0d-88a8-c447acc6d6d5`、version ID: `35229013-f68c-4595-a000-ba8f6a517246`、`READY_FOR_SALE`。2026-10-07にAppleの[日本向け公開lookup](https://itunes.apple.com/lookup?id=6806783378&country=jp)とApp Store Connectで確認
  - 備考: メモ未登録のレシピではカードを表示しない。メモ追加・編集・削除、同期、検索対象外など既存のメモ仕様は変更しない

- [x] `REL-20261003-01` レシピ編集で作り方を編集可能にする
  - 内容: 手順番号付き複数行入力欄で本文修正・追加・削除・上下移動を可能にする。空欄の手順を保存時に消去し、0件でも保存できる。更新API・ローカル保存・同期で手順と順序を保持する
  - PR: [#134](https://github.com/Kay-pht/foodfolio/pull/134)
  - main反映: `1e70177a`（PR #134）
  - 必要な反映先:
    - [x] TestFlight内部テスト — 反映日: `2026-10-05`、version: `1.0.3 (16)`、Build ID: `04094ec3-5d57-4f0d-88a8-c447acc6d6d5`、group: `Foodfolio Internal`
    - [x] App Store本番 — 反映日: `2026-10-06`、version: `1.0.3 (16)`、Build ID: `04094ec3-5d57-4f0d-88a8-c447acc6d6d5`、version ID: `35229013-f68c-4595-a000-ba8f6a517246`、`READY_FOR_SALE`。2026-10-07にAppleの[日本向け公開lookup](https://itunes.apple.com/lookup?id=6806783378&country=jp)とApp Store Connectで確認
    - [x] Cloud Run（dev API） — 確認日: `2026-10-05`、source: `493ed7ea9d12e378510d1c2c0a2b2583a61830df`、revision: `foodfolio-dev-api-00052-2tz`、Ready、traffic 100%
  - 備考: DB schema変更なし。APIを先に反映してからiOSを配布する。編集transactionでは親行を先にロックし、材料・手順の置換後に更新時刻を設定することで、保存中の差分同期による取りこぼしを抑止する

## 2026-09-15

- [x] `REL-20260915-01` AI共有レシピの取り込みと生成サムネイル
  - 内容: 公開ChatGPT / Gemini共有会話を1件のレシピとして取り込み、後から加えた変更を反映する。新規レシピで材料と手順が取得でき、元画像がない場合にOpenAI GPT-Image-2.5 Flareで代表サムネイルを生成して表示する。画像生成失敗時もレシピ保存は継続する。
  - PR: [#101](https://github.com/Kay-pht/foodfolio/pull/101)、[#103](https://github.com/Kay-pht/foodfolio/pull/103)、配布準備 [#105](https://github.com/Kay-pht/foodfolio/pull/105)
  - main反映: `f5880904c6af712eb8cd1276f625f4598f2bee19`
  - 必要な反映先:
    - [x] GCP dev infrastructure — 反映日: `2026-09-15`、生成画像bucket `foodfolio-af28aa-dev-generated-recipe-images`、API / Worker objectAdmin、既知objectのpublic read、OpenAI Secret version 1、Cloud Run環境変数をTerraformで反映。適用後planは差分なし。
    - [x] Cloud Run（現在利用中のdev） — 反映日: `2026-09-15`、version: `f5880904c6af712eb8cd1276f625f4598f2bee19`、API `foodfolio-dev-api-00036-6wm` / Worker `foodfolio-dev-worker-00039-m4b`、Ready、traffic 100%、API health成功。
    - [x] Firebase Hosting — 反映日: `2026-09-15`、更新済みプライバシーポリシーを `https://foodfolio-af28aa.web.app/privacy` へ反映し、公開内容のSHA-256がmainの配布物と一致。
    - [x] TestFlight内部テスト — 反映日: `2026-09-15`、version: `1.0 (13)`、Build ID: `8c5ebc62-634c-47f2-b1d8-08bc1c608c1e`、group: `Foodfolio Internal`
    - [x] TestFlight外部テスト — 反映日: `2026-09-15`、version: `1.0 (13)`、Build ID: `8c5ebc62-634c-47f2-b1d8-08bc1c608c1e`、group: `Foodfolio External`、Beta App Review `APPROVED`
  - 配布build source: `b920e03366bad11ef3e1972ff9fa59f87b2283e3`
  - 備考: dev実地検証でChatGPT共有レシピからWebP画像を生成し、Recipeの画像URLからpublic readできること、bucket一覧は403となること、アカウント削除後に生成objectとFirebaseテストアカウントが削除されることを確認済み。既存保存済みAI共有レシピへのバックフィルは行わない。外部グループの公開リンク有効状態と既存テスター2件は維持。実機でのbuild 13更新と動作確認は `tasks/todo.md` で別管理する。

## 2026-09-14

- [x] `REL-20260914-01` 「作りたい」レシピと同期・操作競合対策を提供する
  - 内容: レシピ詳細から「作りたい」を追加・解除し、対象レシピをホーム上部へ新しい順で表示する。BackendとSwiftDataで状態を同期し、旧storeを移行する。古い同期・mutation応答が新しい編集・タグ・削除・「作りたい」操作を上書きしたり、削除済みレシピを復活させたりしないようにする。
  - PR: [#97](https://github.com/Kay-pht/foodfolio/pull/97)、配布準備 [#99](https://github.com/Kay-pht/foodfolio/pull/99)
  - main反映: 機能 `340a7c4cc772b790477dcb006a95f502579885f5`、build番号 `8833bc2ac6fb9ec0f1af7a51ba3a0993397994f5`
  - 必要な反映先:
    - [x] Cloud Run（現在利用中のdev） — 反映日: `2026-09-14`、version: `340a7c4cc772b790477dcb006a95f502579885f5`、image `sha256:0c214db23861c991b35c08f9e870da3a4eae0da5fe97c690f7592ae16c864513`、API `foodfolio-dev-api-00033-jvb` / Worker `foodfolio-dev-worker-00036-hvr`、Ready、traffic 100%、API health成功
    - [x] TestFlight内部テスト — 反映日: `2026-09-14`、version: `1.0 (12)`、Build ID: `366c4a95-5fc5-449b-962f-a124b577bb47`、group: `Foodfolio Internal`
    - [x] TestFlight外部テスト — 反映日: `2026-09-14`、version: `1.0 (12)`、Build ID: `366c4a95-5fc5-449b-962f-a124b577bb47`、group: `Foodfolio External`、Beta App Review `APPROVED`
  - 配布build source: `8833bc2ac6fb9ec0f1af7a51ba3a0993397994f5`
  - 備考: 外部グループの公開リンク有効状態と既存テスター2件は維持。実機でのbuild 12更新と動作確認は `tasks/todo.md` で別管理する。

## 2026-09-12

- [x] `REL-20260912-01` iOSの共有タグ永続化と旧store移行を修正する
  - 内容: 複数レシピが同じタグを共有できるSwiftData関係へ修正し、既存storeのタグ関係を一度だけfull syncで復旧する。重複upsert、同期、検索、legacy-store migrationを検証する。
  - PR: [#94](https://github.com/Kay-pht/foodfolio/pull/94)
  - main反映: `ae743c872f3417924f6f97374657b077cfbe4ff3`
  - 必要な反映先:
    - [x] TestFlight内部テスト — 反映日: `2026-09-12`、version: `1.0 (11)`、Build ID: `00863d38-fc2a-4ae8-a331-f64959c54fca`、group: `Foodfolio Internal`
    - [x] TestFlight外部テスト — 反映日: `2026-09-12`、version: `1.0 (11)`、Build ID: `00863d38-fc2a-4ae8-a331-f64959c54fca`、group: `Foodfolio External`、Beta App Review `APPROVED`
  - 配布build source: `a49703f26b6f2ebb5c6a297596d613dbc11f1122`
  - 備考: 外部グループの公開リンク有効状態と既存テスター2件はユーザー指示により維持。実機でのbuild 11更新と動作確認は `tasks/todo.md` で別管理する。

## 2026-09-11

- [x] `REL-20260910-01` Share Extensionの標準Postと送信結果表示を修正する
  - 内容: 共有URLの非同期取得後に `SLComposeServiceViewController` のcontent validationを更新し、標準Postを有効化する。Post / Cancelはシステム標準へ統一する。Backendが追加を受理した場合は成功ダイアログを表示し、利用者が確認してから閉じる。重複・受付上限・認証・不正URL・通信・その他の失敗理由を区別し、一時的な通信・サーバー失敗だけ再試行を表示する。Share ExtensionはFoodfolio本体と同じLight外観に統一する。
  - PR: [#88](https://github.com/Kay-pht/foodfolio/pull/88)
  - main反映: `937de361ebed5c1ec21c1b4c208e17bf3696ae44`
  - 必要な反映先:
    - [x] TestFlight内部テスト — 反映日: `2026-09-11`、version: `1.0 (10)`、Build ID: `32d303fd-1280-4f75-ad38-16d061d79654`、group: `Foodfolio Internal`
  - 配布build source: `80c6bc5b361f018ee24aea666403a5f45b5be074`
  - 備考: build 10の実機ではShare Extensionの全面blank/black画面が発生していた。2026-09-18にiOS更新後の実機で再確認し、Share ExtensionからURL送信してレシピ追加まで正常に完了することを確認した。

- [x] `REL-20260911-01` TikTok写真投稿を画像優先で解析する
  - 内容: TikTokの写真投稿URLを正式な対応URLとして扱い、Embed Playerの画像一覧とキャプションを取得して、投稿順を維持した画像優先のAI解析へ渡す。取得先URLは既存のSSRF防御を通し、解析後の一時オブジェクトを削除する。
  - PR: [#89](https://github.com/Kay-pht/foodfolio/pull/89)
  - main反映: `b160924cc5c4f4477112b3836dadbd0bec959c08`
  - 必要な反映先:
    - [x] Cloud Run（現在利用中のdev） — 反映日: `2026-09-11`、version: `b160924cc5c4f4477112b3836dadbd0bec959c08`、API `foodfolio-dev-api-00031-mxm` / Worker `foodfolio-dev-worker-00034-v8p`、traffic 100%
  - 備考: API / Workerの両方で `TIKTOK_MEDIA_ANALYSIS_ENABLED=true`、旧 `TIKTOK_VIDEO_FALLBACK_ENABLED` 未設定、API `/health` 成功を確認済み。

## 2026-09-09

- [x] `REL-20260909-03` 画像再取得で初回解析と同じ代表画像解決を使用する
  - 内容: 端末内の保存画像と保存済み画像URLの両方から画像を復旧できない場合に、Backendが初回解析と同じ媒体別ロジックで代表画像URLを再解決する。LinkPresentationのプレビュー画像は使用せず、再取得画像にも通常の中央拡大・トリミングを適用する。
  - PR: [#84](https://github.com/Kay-pht/foodfolio/pull/84)
  - main反映: `26732f4ec5554f2891e1916c9afa80150709d723`
  - 必要な反映先:
    - [x] TestFlight内部テスト — 反映日: `2026-09-09`、version: `1.0 (9)`、Build ID: `1d7c06fc-fc52-43ea-b1c8-7ad9567bd8ef`、group: `Foodfolio Internal`
    - [x] Cloud Run（現在利用中のdev） — 反映日: `2026-09-09`、version: `87e9ffb6621ef758b5f85d26b614205f7a8917a4`、API `foodfolio-dev-api-00029-x8x` / Worker `foodfolio-dev-worker-00031-c5x`、traffic 100%
  - 配布build source: `f40b20736a64575b66dfcb5069ef8d894d231be6`
  - 備考: Cloud Run APIが既存の `foodfolio-dev-youtube-api-key` Secretを参照することを確認済み。

- [x] `REL-20260909-02` 欠損したレシピ画像を元URLから復旧する
  - 内容: 保存済みの画像URLから表示できない場合に、元レシピURLの代表画像を取得して端末内へキャッシュする。端末内キャッシュ、保存済み画像URL、元URL、既定プレースホルダーの順で表示を試み、同期時のキャッシュ削除と再読込の競合も防ぐ。
  - PR: [#79](https://github.com/Kay-pht/foodfolio/pull/79)
  - main反映: `a9c0291ebe848c4d6c9ff33934a9f902ba9dd560`
  - 必要な反映先:
    - [x] TestFlight内部テスト — 反映日: `2026-09-09`、version: `1.0 (8)`、Build ID: `4d337a07-fd2d-46c4-80c6-73bc2bf8d61c`、group: `Foodfolio Internal`
  - 配布build source: `052fea7fe05d0128e1901dc8716363fc283d2b6c`

- [x] `REL-20260909-01` AI解析で根拠に基づく料理名を原則必須にする
  - 内容: AIへ提供された投稿文、ページ本文、画像、動画、音声、画面内テキスト、材料、調理手順などを根拠に、簡潔な料理名を必ず生成するよう解析指示を強化する。AIが有効な料理名を返さない場合の「タイトル未取得のレシピ」は安全策として維持する
  - PR: [#80](https://github.com/Kay-pht/foodfolio/pull/80)
  - main反映: `bf933657bcdb87bccaae4c36df4331600a74430a`
  - 必要な反映先:
    - [x] Cloud Run（現在利用中のdev） — 反映日: `2026-09-09`、version: `bf933657bcdb87bccaae4c36df4331600a74430a`、API `foodfolio-dev-api-00026-tq9` / Worker `foodfolio-dev-worker-00029-xrz`、traffic 100%

- [x] `REL-20260908-01` 月次AI解析受付上限
  - 内容: JSTの月単位で、全体500件・1利用者100件を上限として新規解析を受付時に制限する。実行中枠は解析の終端状態で解放し、iOSでは上限到達理由を表示する。
  - PR: [#72](https://github.com/Kay-pht/foodfolio/pull/72)
  - main反映: `6af7a3916abe734851dba7467e55b1a5ef9ac737`
  - 必要な反映先:
    - [x] TestFlight内部テスト — 反映日: `2026-09-09`、version: `1.0 (7)`、Build ID: `063c15a7-b6fb-4034-8860-203185b377f7`、group: `Foodfolio Internal`
    - [x] Cloud Run（現在利用中のdev） — 反映日: `2026-09-08`、version: `a439f7cb3d04e5868a11923f6f4d7cbac1b59b5d`、API `foodfolio-dev-api-00025-dm7` / Worker `foodfolio-dev-worker-00028-f4r`、traffic 100%
  - 配布build source: `0085d1b9a525dc35b69346ac8d85153bdf9b2a04`

- [x] `REL-20260908-02` レシピ追加をクリップボード優先の導線に変更する
  - 内容: レシピ追加画面でクリップボード内のWeb URLを候補として案内し、貼り付けて作成できるようにする。候補がない場合や権限を許可しない場合も、従来どおり手入力できる。
  - PR: [#74](https://github.com/Kay-pht/foodfolio/pull/74)
  - main反映: `a3d159e7ecd2cacecb997a5df7a5280e158213fb`
  - 必要な反映先:
    - [x] TestFlight内部テスト — 反映日: `2026-09-09`、version: `1.0 (7)`、Build ID: `063c15a7-b6fb-4034-8860-203185b377f7`、group: `Foodfolio Internal`
  - 配布build source: `0085d1b9a525dc35b69346ac8d85153bdf9b2a04`

## 2026-09-08

- [x] `REL-20260908-03` IPv6リテラルによるSSRF制限迂回を防止する
  - 内容: URL検証で角括弧付きIPv6リテラルを正規化し、loopback、private、link-local等の禁止アドレスへのBackend通信を拒否する。
  - PR: [#75](https://github.com/Kay-pht/foodfolio/pull/75)
  - main反映: `a439f7cb3d04e5868a11923f6f4d7cbac1b59b5d`
  - 必要な反映先:
    - [x] Cloud Run（現在利用中のdev） — 反映日: `2026-09-08`、version: `a439f7cb3d04e5868a11923f6f4d7cbac1b59b5d`、API `foodfolio-dev-api-00025-dm7` / Worker `foodfolio-dev-worker-00028-f4r`、traffic 100%

- [x] `REL-20260907-01` Instagramメディアフォールバック
  - 内容: 公開InstagramのReel、単一動画、単一画像、画像carousel、画像と動画のmixed carousel、pure video carouselで、metadata解析だけでは材料・手順が揃わない場合に限り、投稿順を維持した全メディアを一時取得してAI解析へフォールバックする。一部entryだけを解析成功として扱わない。
  - PR: [#68](https://github.com/Kay-pht/foodfolio/pull/68)、[#70](https://github.com/Kay-pht/foodfolio/pull/70)
  - main反映: `e0395db540a95364493943ecbf8f1e7eb7c92c0c`
  - 必要な反映先:
    - [x] Cloud Run（現在利用中のdev） — 反映日: `2026-09-08`、version: `a439f7cb3d04e5868a11923f6f4d7cbac1b59b5d`、API `foodfolio-dev-api-00025-dm7` / Worker `foodfolio-dev-worker-00028-f4r`、traffic 100%
  - 備考: 一時メディアは既存のprivate GCS bucketを共用する。carouselは各entryをdownload、GCS publish、local削除の順で逐次処理し、解析後または失敗時にGCS objectを削除する。bucket lifecycleの1日削除も既存の安全網として維持する。

## 2026-09-06

- [x] `REL-20260906-01` 共有シートでURL確認後に作成し、二重送信を防止する
  - 内容: Foodfolioを共有先に選んだだけでは保存せず、URL表示後の「作成」で送信する。成功表示は「閉じる」まで維持し、送信中の連打も拒否する
  - PR: [#53](https://github.com/Kay-pht/foodfolio/pull/53)
  - main反映: `b3377032ce9cc59fc0f0a602d209e09802fb58e9`
  - 必要な反映先:
    - [x] TestFlight内部テスト — 反映日: `2026-09-06`、version: `1.0 (6)`、Build ID: `0edb524b-20d2-4589-9fa5-320e26d62165`、group: `Foodfolio Internal`
  - 配布build source: `197253683d13ec8e2ce017f62a63cfbcb3c19999`

- [x] `REL-20260906-03` AI解析専用の同意機能を廃止する
  - 内容: Z.ai / Geminiの解析requestへFoodfolio利用者のUser ID、Firebase UID、メール、認証Token、端末Token等を送らない現行境界に合わせ、認証前同意画面、同意store、同意API、Recipe作成gate、Share Extension判定、DBの同意日時、撤回UIを削除する。AI Providerの利用と送信対象はプライバシーポリシーで開示する
  - PR: [#60](https://github.com/Kay-pht/foodfolio/pull/60)、[#61](https://github.com/Kay-pht/foodfolio/pull/61)、[#62](https://github.com/Kay-pht/foodfolio/pull/62)
  - main反映: `254c08791a2f11692b3d41bd2a5a6f2d3756b785`
  - 必要な反映先:
    - [x] TestFlight内部テスト — 反映日: `2026-09-06`、version: `1.0 (6)`、Build ID: `0edb524b-20d2-4589-9fa5-320e26d62165`、group: `Foodfolio Internal`
    - [x] Cloud Run（現在利用中のdev） — 反映日: `2026-09-06`、version: `254c08791a2f11692b3d41bd2a5a6f2d3756b785`、API `foodfolio-dev-api-00017-ntq` / Worker `foodfolio-dev-worker-00020-qgs`、traffic 100%
    - [x] Firebase Hosting — 反映日: `2026-09-06`、URL: `https://foodfolio-af28aa.web.app/privacy`
  - 配布build source: `197253683d13ec8e2ce017f62a63cfbcb3c19999`
  - 備考: `aiConsentedAt` columnは旧Backend revisionへのrollback可能性がなくなった後、独立したmigrationで削除する

- [x] `REL-20260906-02` YouTube解析で元タイトルと未取得分量を保持する
  - 内容: YouTube Data APIで取得したタイトルを保存し、取得できなかった材料の分量を `null` のまま保持する。元データにある「適量」は維持する
  - PR: [#55](https://github.com/Kay-pht/foodfolio/pull/55)
  - main反映: `352fd442f6ef4ee86b44805352495315406b2efb`
  - 必要な反映先:
    - [x] Cloud Run（現在利用中のdev） — 反映日: `2026-09-06`、version: `352fd442f6ef4ee86b44805352495315406b2efb`、初回反映revision: API `foodfolio-dev-api-00015-7sb` / Worker `foodfolio-dev-worker-00018-6w6`
  - 現在の稼働確認: `2026-09-06`、main `1ce0bbb5083ee29520e2daa0ebdd8d560e340e6c`、API `foodfolio-dev-api-00016-xzl` / Worker `foodfolio-dev-worker-00019-nxp`、traffic 100%

## 2026-09-05

- [x] `REL-20260905-01` YouTube説明不足時のGemini動画解析を現在利用中のdev環境で有効化する
  - 内容: WorkerへGemini API keyをSecret Managerから注入し、`YOUTUBE_GEMINI_FALLBACK_ENABLED=true` で動画解析fallbackを有効化する
  - PR: [#54](https://github.com/Kay-pht/foodfolio/pull/54)
  - main反映: `f00aec3d38506f6648a81928699915ef59c41928`
  - 必要な反映先:
    - [x] Cloud Run（現在利用中のdev） — 反映日: `2026-09-05`、version: `f00aec3d38506f6648a81928699915ef59c41928`、初回反映revision: Worker `foodfolio-dev-worker-00017-lkj`
  - 現在の稼働確認: `2026-09-06`、Worker `foodfolio-dev-worker-00019-nxp`、traffic 100%、`YOUTUBE_GEMINI_FALLBACK_ENABLED=true`

- [x] `REL-20260905-02` Foodfolio `1.0 (5)` をTestFlight内部テストへ配布する
  - 内容:
    - Apple / Google / メール認証
    - URL保存、AI解析、解析後の自動更新、レシピ一覧・詳細・編集
    - 検索、タグの追加・編集、同期
    - 解析成功・失敗のPush通知設定
    - 設定、ログアウト、アカウント削除
    - 認証前のAI解析同意、サーバー同期、設定からの同意撤回
    - iOS共有シートからのレシピURL保存
    - YouTube説明不足時のGemini動画解析対応
  - 関連PR: [#46](https://github.com/Kay-pht/foodfolio/pull/46)、[#45](https://github.com/Kay-pht/foodfolio/pull/45)、[#48](https://github.com/Kay-pht/foodfolio/pull/48)、[#51](https://github.com/Kay-pht/foodfolio/pull/51)、[#52](https://github.com/Kay-pht/foodfolio/pull/52)
  - source基準: `f89c4e5e3e20a8d7fbbc149ed5fa719a08daca53`
  - 必要な反映先:
    - [x] TestFlight内部テスト — 反映日: `2026-09-05`、version: `1.0 (5)`、Build ID: `aaf7a5b6-645c-4cc1-aa39-c9c5f9cffef5`、group: `Foodfolio Internal`
  - App Store Connect再確認: `2026-09-06`、processing `VALID`、build有効、内部グループ割り当て済み
  - 備考: App Store本番公開はこの項目の必要な反映先に含めておらず、未実施
