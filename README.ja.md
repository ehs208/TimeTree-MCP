<p align="center">
  <img src="docs/assets/icon.svg" alt="" width="96" height="96">
</p>

<h1 align="center">TimeTree MCP</h1>

<p align="center">
  Claude、Codex、Cursor などの MCP クライアントから TimeTree カレンダーと会話できます。
</p>

<p align="center">
  <a href="https://github.com/ehs208/TimeTree-MCP/actions/workflows/ci.yml"><img src="https://github.com/ehs208/TimeTree-MCP/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://github.com/ehs208/TimeTree-MCP/releases/latest"><img src="https://img.shields.io/github/v/release/ehs208/TimeTree-MCP?label=release" alt="最新リリース"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT License"></a>
</p>

<p align="center">
  <a href="README.md">English</a> | <a href="README.ko.md">한국어</a> | 日本語
</p>

> [!NOTE]
> 個人利用向けの非公式プロジェクトです。TimeTree, Inc. とは関係ありません。TimeTree Web アプリの非公開エンドポイントを使うため、いつでも動作が変わる可能性があります。詳細は [DISCLAIMER.md](DISCLAIMER.md) を参照してください。

AI アシスタントに次のように聞くだけです。

- 「今週の家族カレンダーをまとめて。予定の重なりはある？」
- 「最後に歯医者に行ったのはいつ？」
- 「土曜の 19 時に家族カレンダーへ夕食の予定を追加して。」
- 「この旅行プランを予定と持ち物メモにして。」
- 「今日カレンダーを変更したのは誰？何を変えた？」

<p align="center">
  <img src="docs/assets/demo-ja.gif" alt="Claude Desktop が TimeTree カレンダーの1週間の予定をまとめて重なりを指摘し、予定の移動と追加を行う例" width="760">
</p>

## できること

- **カレンダーを読む。** 日付、キーワード、ラベルで予定を絞り込み、繰り返し予定は実際の日付に展開します。
- **コメントの画像を読む。** 無料会員が投稿した画像も含め、予定のコメントに添付された画像を AI クライアントに渡せます。
- **頼めば変更する。** 予定、メモ、コメントの作成、更新、コピー、削除と、ラベル名や色の変更ができます。繰り返し予定は1回分だけ、またはその回以降をまとめて変更・削除できます。
- **すぐ使える依頼。** 週のまとめと空き時間探しの2つのプロンプトが、カレンダーを読んで一度に答えます。
- **削除の前に確認する。** 確認フォームに対応したクライアントでは、削除やラベル変更の前に確認を求め、確認するまで実行しません。
- **バーチャルメンバーを管理する。** 子どもやペットなど TimeTree アカウントのないメンバーを追加、変更、削除できます。
- **変更を把握する。** ある時点以降に変わった予定と、最近だれが何を変えたかを確認できます。
- **文脈がわかる。** カレンダーのメンバーと国ごとの祝日を取得します。
- **自分のパソコンで動く。** メールアドレスとパスワードは TimeTree にだけ送信し、セッションはメモリにだけ保持します。

## インストール

### Claude Desktop（macOS、Windows）: ワンクリック拡張機能

1. [最新リリース](https://github.com/ehs208/TimeTree-MCP/releases/latest)から `timetree-mcp-<バージョン>.mcpb` をダウンロードします。
2. ファイルを開きます。Claude Desktop にインストール画面が表示されます。
3. TimeTree のメールアドレスとパスワードを入力し、拡張機能を有効にします。

Git や Node.js のインストール、設定ファイルの編集は不要です。macOS と Windows の Claude Desktop に含まれる Node.js で動作します。

### Claude Code、Codex、Cursor などのクライアント

Node.js 22 以上と Git が必要です。

**コーディングエージェントに任せる。** Claude Code、Codex などのエージェントに次の内容を貼り付けます。

> Clone `https://github.com/ehs208/TimeTree-MCP`, enter the cloned directory, run `npm ci && npm run build`, then configure my MCP client with a server named `timetree` that runs `node /absolute/path/to/TimeTree-MCP/dist/index.js` (use the real cloned path). Store `TIMETREE_EMAIL` and `TIMETREE_PASSWORD` only in the MCP client environment configuration, and never hardcode or print secrets.

**インストーラーを実行する。** clone とビルドを行い、クライアントごとの設定例を表示します。

```bash
curl -fsSL https://raw.githubusercontent.com/ehs208/TimeTree-MCP/main/TimeTree-MCP-install.sh | bash
```

<details>
<summary>手動インストール</summary>

```bash
git clone https://github.com/ehs208/TimeTree-MCP.git
cd TimeTree-MCP
npm ci
npm run build
```

次に MCP クライアントへサーバーを追加します。macOS の Claude Desktop の例です（`~/Library/Application Support/Claude/claude_desktop_config.json`）。

```json
{
  "mcpServers": {
    "timetree": {
      "command": "node",
      "args": ["/absolute/path/to/TimeTree-MCP/dist/index.js"],
      "env": {
        "TIMETREE_EMAIL": "your-email@example.com",
        "TIMETREE_PASSWORD": "your-password"
      }
    }
  }
}
```

GUI クライアントが `node` を見つけられない場合は、`command -v node` で表示される絶対パスを `command` に指定します。

</details>

クライアントごとの設定（Claude Code、Codex、Cursor、Windsurf、VS Code、Antigravity など）: [docs/MCP_CLIENTS.md](docs/MCP_CLIENTS.md)

このプロジェクトは npm で公開していません。GitHub リリースか、このリポジトリの clone からインストールします。

## 更新

新しいバージョンが出ると、サーバーがツールの応答に一度だけお知らせを追加し、アシスタントから伝えられるようにします。無効にするには MCP の `env` に `TIMETREE_UPDATE_CHECK=false` を設定します。

- **Claude Desktop 拡張機能:** [最新リリース](https://github.com/ehs208/TimeTree-MCP/releases/latest)から新しい `.mcpb` をダウンロードして開きます。
- **Git clone:** インストールフォルダで `git pull origin main && npm ci && npm run build` を実行し、MCP クライアントを再起動します。

詳しい手順: [docs/UPDATING.md](docs/UPDATING.md)。変更履歴: [CHANGELOG.md](CHANGELOG.md)。

## ツール

| 分類 | ツール |
|---|---|
| カレンダー | `list_calendars`, `create_calendar`, `get_current_user` |
| 予定 | `get_events`, `get_updated_events`, `create_event`, `update_event`, `delete_event`, `copy_event` |
| 繰り返し予定 | `update_event_occurrence`, `delete_event_occurrence` |
| メモ | `list_memos`, `create_memo`, `update_memo`, `delete_memo` |
| コメント | `list_event_comments`, `get_event_comment_image`, `add_event_comment`, `update_event_comment`, `delete_event_comment` |
| ラベルとメンバー | `get_calendar_labels`, `update_calendar_labels`, `get_calendar_members`, `get_calendar_virtual_members`, `create_virtual_member`, `update_virtual_member`, `delete_virtual_member` |
| その他 | `get_holidays`, `get_recent_activity` |

メンバーの名前がない場合、`list_calendars` と `get_calendar_members` はそのメンバーの名前を空文字列（`""`）で返します。

`create_calendar` は名前（1〜20文字）と用途の明示を必須とします。メンバー招待は行わず、タイムアウト・サーバーエラーでは再試行しません。
作成後の応答を検証できない場合は、再実行前に既存のカレンダーを確認してください。

`list_event_comments` は添付画像の情報も返します。`get_event_comment_image` で1枚ずつ取得し、stdio 経由で MCP 標準の画像データとして返します。クライアント側がツールの画像応答に対応している必要があります。JPEG・PNG・GIF・WebP、最大 5 MiB に対応し、画像はメモリにだけ保持してディスクには保存しません。予定に直接添付されたプレミアムのファイルと画像のアップロードは対象外です。

パラメータと使用例: [COMMANDS.md](COMMANDS.md)

削除ツールと `update_calendar_labels` は、クライアントが MCP elicitation のフォームに対応していれば、実行前に確認を求めます(例: Claude Code)。拒否、キャンセル、または2分以内に応答がなければ何も変更しません。フォームに対応していないクライアントでは、これまでどおりすぐに実行します。2026年12月時点では、拡張機能にフォームを提供しない Claude Desktop もこれに当たります。無人で動くエージェントなどでフォームを無効にするには、MCP の `env` に `TIMETREE_CONFIRM_DESTRUCTIVE=false` を設定します。

プロンプトを表示するクライアントでは、MCP プロンプトを2つ使えます。たとえば Claude Code では `/mcp__timetree__weekly_briefing` で呼び出します(中央はサーバーを登録した名前)。`weekly_briefing` は今週または来週の予定を日ごとにまとめ、`find_free_time` は指定した長さの空き時間を探します。どちらもカレンダーを読むだけです。

## プライバシーとセキュリティ

- メールアドレスとパスワードは MCP クライアントの設定、または Claude Desktop 拡張機能の設定にだけ保存され、TimeTree にだけ送信されます。
- セッション Cookie と CSRF トークンはメモリにだけ保持し、ディスクには書き込みません。
- ログではパスワード、Cookie、トークンをマスクします。
- 起動時に新しいバージョンを確認するため GitHub に 1 回リクエストを送ります。認証情報やカレンダーデータは送信しません。

## トラブルシューティング

**"Missing required environment variables"**: MCP 設定に `TIMETREE_EMAIL` と `TIMETREE_PASSWORD` を設定します。Claude Desktop 拡張機能の場合は、設定を開いて入力し直します。

**ログインに失敗する**: 同じメールアドレスとパスワードで TimeTree Web アプリにログインできるか確認します。このサーバーはメールアドレスとパスワードでのログインのみ対応しています。

**カレンダーや予定が表示されない**: アカウントにカレンダーがあるか確認し、クライアントの MCP ログを見てください。TimeTree の Web API が変わった可能性があるため、[Issue](https://github.com/ehs208/TimeTree-MCP/issues) で知らせてください。

## 仕組み

サーバーはメールアドレスとパスワードで TimeTree Web アプリにログインし、Web アプリと同じエンドポイントを呼び出します。セッションが切れると再ログインし、リクエストは毎秒 10 回までに制限して HTTP 429 では再試行します。予定の多いカレンダーもすべてのページを読み込みます。

書き込みリクエストには CSRF トークンが必要で、サーバーがログイン後に TimeTree の Web ページから取得します。

## コントリビュート

Issue と Pull Request を歓迎します。[CONTRIBUTING.md](CONTRIBUTING.md) を参照してください。

コントリビュートしてくださった皆さんに感謝します。

<a href="https://github.com/ehs208/TimeTree-MCP/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=ehs208/TimeTree-MCP" alt="コントリビューター">
</a>

## クレジット

[@eoleedi](https://github.com/eoleedi) による [TimeTree-Exporter](https://github.com/eoleedi/TimeTree-Exporter) の API に関する知見を参考にしています。

## ライセンス

MIT。[LICENSE](LICENSE) を参照してください。TimeTree, Inc. とは関係ありません。[DISCLAIMER.md](DISCLAIMER.md) を参照してください。
