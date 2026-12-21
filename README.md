# Bitwarden desktop (kyanet patched)

公式の [bitwarden/clients](https://github.com/bitwarden/clients) のデスクトップ版（Windows）に、個人用のパッチを当ててビルドするためのブランチです。公式のコードはこのブランチには含めず、ビルドのたびに公式のリリースタグから取得してパッチを当てます。

## パッチの内容

| パッチ | 内容 |
| --- | --- |
| URI の全文表示 | 閲覧画面の「自動入力のオプション」で、ホスト名だけでなく URI 全体を表示します（`/login` と `/register` の区別がつく）。`androidapp://` と `iosapp://` は「ウェブサイト」ではなく「Android アプリ」「iOS アプリ」と表示します。 |
| アイコンの個別指定 | ログインアイテムに `icon` という名前のカスタムフィールド（テキスト型）があれば、自動取得のファビコンの代わりにそれを使います。 |
| アイコンの自動補完 | 公式のアイコンサーバーでアイコンが取れなかったとき、ログインページと同じフォルダから順に上の階層へ `favicon.ico` を探します（例: `https://login.example.com/app/id/login` なら `/app/id/favicon.ico` → `/app/favicon.ico` → `/favicon.ico`）。デスクトップ版では、この画像と `icon` フィールドの画像を、画面からではなくアプリのメインプロセスが取得します。サイトが `Cross-Origin-Resource-Policy: same-origin` で他サイトへの画像埋め込みを禁止していても表示できます（取得するのは 512KB 以下の画像だけ）。 |
| Android / iOS アプリのアイコン | URI が `androidapp://` や `iosapp://` だけのアイテムは、アプリ ID からサイトのドメインを推測してそのアイコンを表示します（`jp.co.example.app` → `example.co.jp`、`com.example.mail` → `example.com`）。推測が外れるときは `icon` フィールドで指定してください。 |
| 自動更新先 | 公式サーバーではなく、このフォークの Releases から更新します。インストーラーは署名なしの NSIS です。 |

### `icon` フィールドの書き方

| 値の例 | 動作 |
| --- | --- |
| `https://login.example.com/app/favicon.ico` | パス付きの URL は画像としてそのまま読み込む |
| `example.com` または `https://www.example.com/` | そのサイトのファビコンを Bitwarden のアイコンサーバーから取得する |
| `data:image/png;base64,...` | 埋め込み画像をそのまま使う |

設定の「ウェブサイトのアイコンを表示」がオフのときは使われません。パッチを当てていないクライアント（スマホなど）では、ただのカスタムフィールドとして表示されるだけです。

## 仕組み

- `kyanet/apply.py`: 公式のコードにパッチを当てます。差分ファイルではなく、コード中の目印を探して書き換えるので、周りのコードが変わっても当たり続けます。目印が見つからないとエラーで止まります。
- `kyanet/files/`: パッチで追加するファイル（新規ファイルなので公式の変更と衝突しません）。
- `kyanet/configure_builder.py`: ビルド時に `electron-builder.json` を書き換えます（更新先をこのフォークに、インストーラーを署名なし NSIS に）。
- `.github/workflows/kyanet-desktop.yml`:
  - 毎日 04:17 (JST) に公式の最新 `desktop-v*` タグを確認し、未ビルドならパッチを当てる → テスト → Windows ビルド → Releases に公開（タグは下記のバージョン）。
  - このブランチの `kyanet/` 以下やワークフローを変更して push すると、最新の公式リリースを新しいビルド番号で再ビルドして公開します。
  - 手動実行（Actions → Run workflow）で、任意のタグのビルドや再ビルドができます。
  - 失敗するとこのフォークに Issue を立てます。

## 初期設定（フォーク側）

1. Settings → General → Default branch を `kyanet` に変更（定期実行はデフォルトブランチのワークフローだけが動くため）
2. Settings → General → Features で Issues を有効化（失敗通知用）
3. Actions タブでワークフローを有効化
4. Actions → Patched desktop (Windows) → Run workflow で初回ビルド

## 注意

- アプリのバージョンは「公式のパッチ番号×100＋ビルド番号」です（公式 2026.11.2 の1回目のビルドは 2026.11.201、2回目は 2026.11.202）。パッチを直して push すると次のビルド番号で再ビルドされ、インストール済みのアプリも自動更新されます。公式の次のリリース（2026.11.3 → 2026.11.301）は、それまでのどのビルドよりも新しい番号になります。
- アンインストール時にアプリのローカルデータは削除されます（公式と同じ設定）。Vault 自体はサーバーにあるので、再ログインすれば戻ります。
