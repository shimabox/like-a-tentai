# like-a-tentai

天体観測っぽい何か。

住所を入れると、宇宙からその場所まで一気に降りていきます。

https://shimabox.github.io/like-a-tentai/

https://github.com/user-attachments/assets/2adebe99-016c-484e-9806-6fb196f23dd6

日本国内の住所と地名に対応しています。入力した住所は位置を調べるために国土地理院の住所検索へ送信されます。

## 手元で動かす

ビルドも API キーも不要です。次のコマンドで HTTP サーバーを立て、http://127.0.0.1:8931/ を開いてください。

```sh
python3 -m http.server 8931 --bind 127.0.0.1
```

## 使っているもの

- 宇宙から見た地球: [NASA EOSDIS GIBS](https://earthdata.nasa.gov/gibs)（VIIRS、Blue Marble）を加工
- 地上の写真: [国土地理院 地理院タイル](https://maps.gsi.go.jp/development/ichiran.html)（シームレス空中写真）を加工
- 住所検索: 国土地理院の住所検索
- 地図の表示: [MapLibre GL JS](https://maplibre.org/) 6.23.1（BSD-3-Clause、`vendor/` に同梱）
