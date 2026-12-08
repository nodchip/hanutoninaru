# はぬとになる

[ブラウザで遊ぶ](https://nodchip.github.io/hanutoninaru/)

点を選び、線をつないで、すべての点に光を届けるパズルです。少ない手数でクリアする遊び方もできます。音ありがおすすめです。

PCでは点にマウスを重ねると光が届く範囲が見え、クリックで確定します。スマホでは点に触れて範囲を確認し、指を離して確定します。キーボードでは盤面にフォーカスし、矢印キーと Enter または Space で操作できます。

## ローカル開発

公開用ビルドと同じ Node.js 24 で動かせます。

```sh
npm install
npm run dev
npm test
npm run build
```

GitHub Pages と同じ相対パスでビルドする場合は `npm run build -- --base=./` を使います。

## ライセンス

[MIT License](LICENSE)
