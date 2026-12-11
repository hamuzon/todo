# 📝 TODOリストアプリ

日付ごとにTODOを管理できるシンプルなウェブアプリです。
トップページから使用するバージョンを選択して起動できます。

- **公開ページ**: [https://hamuzon.github.io/todo/](https://hamuzon.github.io/todo/)

---

## バージョン一覧

| バージョン | 説明 |
| --- | --- |
| **v2.0**（最新） | 予定日なし・期限なし、期限日時（秒）、リスト/グループ、カテゴリ・タグ、検索・並び替え、ダークモード、Discord/標準Markdown対応。 |
| **v1.1** | 編集時の動作やその他コード改善など。 |
| **v1.0** | 初回リリース。日付・時刻付きTODO、ローカル保存、JSON書き出し・読み込み。 |

各バージョンは独立したページです。

- [v2.0 を開く](./v2.0/index.html)
- [v1.1 を開く](./v1.1/index.html)
- [v1.0 を開く](./v1.0/index.html)

---

## 主な特徴

- 日付ごとのTODO管理
- 時刻付きTODO
- ローカルストレージへの自動保存
- JSONファイルの書き出し・読み込み
- ダークモード（OS設定に追従、v2.0では手動切り替えも可能）
- キーボード操作・ARIA属性によるアクセシビリティ対応
- レスポンシブ対応（スマートフォンでも操作しやすいUI）

---

## データについて

- TODOデータは各ブラウザの `localStorage` に保存されます。
- バージョンごとに保存領域が分かれています。
- v1.0 / v1.1 のJSONは、v2.0 の「📂 読込」から自動変換して読み込めます。
- ブラウザ保存（localStorage）の旧バージョンデータを自動で読み込む機能は停止しています。
- v2.0 の書き出しファイル名は `todo-2.0_YYYY-MM-DD_HH-mm-ss.json` です。

### ファイル構成

| ファイル名 | 内容 |
| --- | --- |
| `index.html` | バージョン選択ページ |
| `style.css` | 選択ページのスタイル |
| `script.js` | テーマ切り替え・キーボード操作など |
| `v1.0/` | v1.0 アプリ |
| `v1.1/` | v1.1 アプリ |
| `v2.0/` | v2.0 アプリ |
| `404.html` | 404ページ |

---

## ドキュメント

- [v2.0 README](./v2.0/README.md)
- [v1.1 README](./v1.1/README.md)

---

## ライセンス

MIT License （自由に利用・改変できます）

---

## 📝 TODO List App

A simple web app for managing TODOs by date.
Choose a version from the top page.

| Version | Description |
| --- | --- |
| **v2.0** (latest) | Optional dates/deadlines, deadline time with seconds, lists/groups, categories, tags, search, sorting, dark mode, Discord/standard Markdown. |
| **v1.1** | TODO management by date, appending/editing, date-change merging, v1.0 JSON import. |
| **v1.0** | Initial release. Date/time TODOs, local storage, JSON export/import. |

Each version is an independent page.
TODO data is stored in each browser's `localStorage`.

### License

MIT License (free to use and modify)
