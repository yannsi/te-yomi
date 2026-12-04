# 手を読む（te-yomi）

カメラに映った手をAIで読み取る部品です。1つのファイル `te-yomi.js` を読み込むだけで、
「AIの読み込み → カメラの起動 → 毎回の読み取り」をまとめて引き受けます。
作品のほうは「手がこう動いたら、こうする」だけを書けば済みます。

映像は端末の中だけで処理し、どこにも送りません（Google の MediaPipe を使用）。

作例（シャボン玉）: https://yannsi.github.io/te-yomi/

## いちばん短い使い方

```html
<video id="video" playsinline muted hidden></video>
<button id="startBtn">はじめる</button>

<script type="module">
import { startHands } from "https://cdn.jsdelivr.net/gh/yannsi/te-yomi@v0.1.0/te-yomi.js";

document.getElementById("startBtn").onclick = async () => {
  await startHands({
    video: document.getElementById("video"),
    onFrame: (hands) => {
      if (hands.length) console.log("人さし指の先", hands[0].p[8]);
    },
  });
};
</script>
```

- `hands[0].p` は手の21点。`p[4]` が親指の先、`p[8]` が人さし指の先、`p[0]` が手首です。
- 座標は映像のピクセル（左上が0）。自撮りと同じ鏡写しの向きです。
- カメラはボタンを押した流れの中で起動してください（スマホで許可を出すため）。

## 使える道具

| 名前 | すること |
|---|---|
| `startHands({ video, hands, kind, onStatus, onFrame })` | AIとカメラを用意して、毎回 `onFrame(hands, info)` を呼ぶ。戻り値の `stop()` で止める |
| `preloadHands({ kind, hands })` | AIを先に読み込んでおく（ページを開いたときに呼ぶと「はじめる」が早くなる） |
| `new Pinch()` → `.update(p)` | つまんでいるか（境目でチカチカしないよう余裕つき） |
| `isFist(p)` | グーか |
| `new Hold(1000)` → `.update(条件)` | 条件を1秒続けたか。進み具合（0〜1）を返し、達した回だけ `.fired` が true |
| `new Follow(0.5)` → `.update(点)` | なめらかに追いかける点（指先の丸のぶれを減らす） |
| `pinchPoint(p)` / `handSize(p)` / `dist(a, b)` | つまむ点・手の大きさ・2点の距離 |
| `drawVideo(ctx, video)` / `drawHand(ctx, p)` / `drawRing(ctx, 中心, 進み具合)` | 映像・手の骨格・進み具合の輪を描く |

手の形の名前（ピース、親指を上 など）が欲しいときは `kind: "gesture"` にすると、
`hands[0].gesture` に `{ name: "Victory", jp: "ピース", score: 0.9 }` が入ります。

## 電波のない所で使う

AIの部品（十数MB）は外のサーバーから読み込みます。作品に `sw.js` を置いて、
`cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@` と `storage.googleapis.com/mediapipe-models/`
を保存するようにしておくと、一度ネットのある所で動かせば次から電波がなくても動きます
（[手で描く の sw.js](https://github.com/yannsi/te-de-egaku/blob/main/sw.js) がそのまま見本になります）。

## この部品のもとになった作品

- 手で描く・空中ギター・紙のピアノ・空中ボタン（yannsi/te-de-egaku）
- 手でひらく（yannsi/te-de-hiraku）

まねして作ったら、ぜひ教えてください。
