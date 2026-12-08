# Automatic Schedule（自動イベントスケジュール）

[English](README.md) | [繁體中文（廣東話）](README.zh-HK.md) | **日本語**

`@sukiiro_drop` のイベント告知を収集し、指定したユーザーの Google プライマリカレンダーへ同期するテキスト優先の n8n ワークフローです。1 つの実イベントを日本時間の日付の終日予定として 1 件にまとめ、開場・開演・出演・特典会・縁日・チケット販売期間は説明欄に区別して記載します。

[統合メインワークフロー](http://localhost:5678/workflow/<YOUR_WORKFLOW_ID>)は**公開・有効化済み**（33 ノード版 `v1.0-33node`）で、3 日ごとの日本時間 09:00（香港時間 08:00）に自動実行されます。実機検証では、管理対象の 4 件のイベントをプライマリ Google カレンダーへ同期済み（Executions 92–94）であり、さらに Spotify v2（`spotify-unique-title-v2`）と直接画像根拠ポリシー（`image-source-lines-v2`）による SPARK 公演セットリストの自動追記と冪等な再実行を確認済みです（Executions 108–109）。X API の請求サイクル上限は US$1、自動チャージはオフに設定しています。詳細は[本番運用と検証記録](docs/calendar-sync.md)および [SPARK 実機検証レポート](docs/setlist-image-evidence-policy.md)を参照してください。全体スコープは [Architecture Update v1.1](docs/requirements-baseline-v1.1.md) に準拠しており、画像からの自律自動同期（`autoSync: false`）、一般的なタイムテーブル・フライヤー画像の視覚推論、TimeTree 共有カレンダーへの完全自動連携は引き続き保留としています。

[初期ローカル環境](docs/processing-cycle.md)には、無効化された手動プレビューと 4 つのネイティブデータテーブルが保持されています。本番では同じ 4 テーブルを統合メインワークフローから使用します。以下のコマンドは開発・隔離検証用です。手動でのモデル実行やデバッグ時は本番ワークフローを一時停止してください。

## ローカルチェック

Node.js 24 以上が必要です（外部パッケージのインストールは不要）。

```powershell
npm test
npm run build:workflow
node scripts/build-connected-workflow.mjs
npm run preview
```

`preview` は**手動で文字起こししたスクリーンショットフィクスチャとラベル付き抽出結果**を使い、インメモリのアダプタ経由で単一日付のイベントプレビューを表示し、[読みやすいプレビュー](outputs/event-preview.md)と `outputs/event-preview.json` を保存します。Google Calendar API 用の終了日境界は内部処理フレームに留め、イベント表示には含めません。X 取得・モデルベンチマーク・実カレンダー保存は行いません。

生成されるワークフローには、Node の処理サイクルテストと同一の JSON-safe コアコーディネータが埋め込まれています。外部通信と永続化はすべて n8n ネイティブの HTTP / Data Table ノードが担当し、別途解析サーバーは立てません。

## n8n ネイティブプレビュー検証

既存のローカル n8n インストールを使用します（新規ダウンロードは行いません）。本環境で確認済みの CLI パスは以下の通りです。

```powershell
node scripts/verify-native-preview.mjs --n8n '<PATH_TO_LOCAL_N8N_CLI>'
```

検証ハーネスは `.runtime/` 配下に独立した一時ユーザーフォルダを作成し、無効状態のプレビューをインポートして 4 つの実 Data Table を構築・2 回実行し、各テーブルに 1 行ずつ・イベント 1 件のみが保持されることを確認します。元の n8n データベースや実際のカレンダーは一切使用しません。

n8n 2.49.8 の CLI `execute` はサーバーモードの Data Table モジュール初期化を省略するため、ハーネス自身のプロセス内でのみ互換ブートストラップを実行します（インストール済みファイルは変更しません）。標準の JavaScript タスクランナーのみを使用し、Python は不要です。

初回の[ネイティブ検証レポート](docs/processing-cycle.md)に 2 回実行の記録を保存しています。コア実装を変更した場合は再検証してからレポートを更新してください。

[実 n8n + Qwen 検証レポート](docs/model-benchmark.md)では、ネイティブ HTTP と 4 つの実 Data Table を通じたローカル推論サイクルの成功を記録しています（埋め込みのカレンダーペイロードはプレビューであり保存は行いません）。再現するには上記コマンドに以下を追加します。

```powershell
--workflow workflows/automatic-schedule-model-preview.json --runs 1
```

ネイティブ出力では、本環境の Ollama リスナーに合わせて IPv4 ループバック（`127.0.0.1`）を明示し、GET 用とボディ付き HTTP ノードを分離して定数スイッチで body / header を制御しています（動的スイッチではインポート時に JSON ボディが欠落する挙動を確認済み）。

## Qwen ベンチマーク実測

```powershell
node scripts/benchmark-qwen.mjs
```

ローカルモデルへ 2 回の実リクエストを送信するため、他のモデル処理とは同時に実行しないでください。[ベンチマークレポート](docs/model-benchmark.md)に初期プロンプトの失敗例と改善後の成功結果を保持しています。単一スクリーンショットの文字起こしでは、コールド／ウォームで 26.85 秒／19.77 秒、ラベル付き 6 項目とチケット販売期間 2 件がすべて正解でした。カード全体の GPU ピークは 7,401 / 8,151 MiB（一部 CPU オフロードあり）、推論プロセスの常駐 Working Set ピークは約 1.42 GiB です。

`npm run benchmark:compare` はリソース事前チェック付きで Qwen と `gpt-oss` を逐次比較します。[比較手法と実測結果](docs/text-model-comparison.md)では Ollama 0.40.19 上の Qwen が 41.50 秒／26.54 秒を記録する一方、`gpt-oss` は保守的なホスト RAM 基準によりロード前に保留され未計測です。本番モデルは変更していません。

手動で n8n に隔離インポートする場合は、まず対象プロジェクトで `workflows/setup-data-tables.json` をインポート・実行してからプレビューをインポートしてください。`automatic-schedule-model-preview.json` はローカル Ollama を、`automatic-schedule-preview.json` はラベル済みデータを使用します。汎用の X／モデル／カレンダーテンプレートはゲートを閉じた無効状態のまま保持し、本番用統合エクスポートは承認済みの有効化設定を使用します。

## ストレージと根拠データ

n8n Data Tables は厳密に 4 テーブルのみを使用します：**Sync State**、**Raw Posts**、**Processing Queue**、**Events**。生成された[物理スキーマ定義](workflows/data-table-contracts.json)は共通の string カラムとバージョン付き JSON ペイロードを規定し、各フィールドの引用箇所・原文／正規化値・リビジョン・レビュー理由を保持します。保留中の一般イベント画像タスク、セットリスト視覚／レビュータスク、Spotify カタログキャッシュはすべて **Processing Queue** に格納されます。

実装仕様と残課題は[処理サイクル契約](docs/processing-cycle.md)、[承認済み仕様](docs/requirements-baseline-v1.1.md)、[個別タスク](docs/)に記載しています。Data Table の upsert は原子的な一意ロックではないため、全ライターの直列化が有効化の必須条件です。

## デプロイ前チェック

新規環境への展開時は以下を確認してください。本環境での完了済みチェックと公開バージョンは[本番有効化記録](docs/calendar-sync.md)にまとめています。

- X API アクセスを設定し、実際のフィールド仕様と取得上限を検証する。
- n8n の Google OAuth を設定し、指定したプライマリアカウントに解決されることを確認する。
- 実際の告知投稿で抽出精度を検証し、スクリーンショット／合成データの実測と区別する。
- ライターおよびモデル推論の直列実行、ランタイム稼働、リトライ、テーブル容量を確認する。
- 上記すべてに合格してからスケジュールを有効化する。現在の承認済み運用は「3 日ごと日本時間 09:00、請求サイクル上限 US$1、自動チャージオフ、検証済み基準点からの開始と `since_id` による増分取得（過去の長期バックフィルは保留）」です。
