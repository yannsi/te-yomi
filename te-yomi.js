// te-yomi.js — カメラで手を読み取る部品（手を読む）
//
// 「手で描く」「空中ギター」「紙のピアノ」「空中ボタン」「手でひらく」で
// 同じように書いていた部分（AIの読み込み・カメラの起動・毎回の読み取り・
// つまむ／グー／長押しの判定・手の描画）を1つにまとめたものです。
//
// 使い方（いちばん短い形）:
//   import { startHands } from "./te-yomi.js";
//   const te = await startHands({
//     video: document.querySelector("video"),
//     onFrame: (hands) => { /* hands[0].p[8] が人差し指の先 */ },
//   });
//
// 映像は端末の中だけで処理し、どこにも送りません。

export const MP_VERSION = "0.10.14";
const BASE  = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}`;
const WASM  = `${BASE}/wasm`;
const MODELS = {
  hand:    "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task",
  gesture: "https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task",
};

// 手の21点の番号（よく使うもの）
export const P = { WRIST: 0, THUMB: 4, INDEX: 8, MIDDLE: 12, RING: 16, PINKY: 20, MIDDLE_BASE: 9 };

// 手の21点をつなぐ線
export const BONES = [[0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],[11,12],
                      [9,13],[13,14],[14,15],[15,16],[13,17],[17,18],[18,19],[19,20],[0,17]];

// 手の形の名前（kind: "gesture" のとき）
export const GESTURE_JP = {
  None: "（形なし）", Closed_Fist: "グー", Open_Palm: "パー", Pointing_Up: "人さし指",
  Thumb_Down: "親指を下", Thumb_Up: "親指を上", Victory: "ピース", ILoveYou: "アイラブユー",
};

// ===== AIの読み込み =====

// モデルを進み具合つきで取得する（%を onStatus に知らせる）
async function fetchWithProgress(url, onStatus) {
  const res = await fetch(url);
  if (!res.ok) throw new Error("AIモデルを取得できません（" + res.status + "）");
  const total = Number(res.headers.get("content-length")) || 0;
  if (!res.body || !total) return new Uint8Array(await res.arrayBuffer());
  const reader = res.body.getReader();
  const chunks = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    got += value.length;
    onStatus(`AIモデルを読み込み中… ${Math.min(99, Math.floor(got / total * 100))}%`);
  }
  const buf = new Uint8Array(got);
  let at = 0;
  for (const c of chunks) { buf.set(c, at); at += c.length; }
  return buf;
}

const loading = {};   // 同じ種類は1回だけ読み込む
const listeners = new Set();   // 読み込みの進み具合を知らせる先
let lastStatus = "";
function report(text) { lastStatus = text; listeners.forEach(f => f(text)); }

// AIを先に読み込んでおく（ページを開いたときに呼ぶと「はじめる」が早くなる）
export function preloadHands({ kind = "hand", hands = 2, onStatus } = {}) {
  if (onStatus) { listeners.add(onStatus); if (lastStatus) onStatus(lastStatus); }
  const key = kind + ":" + hands;
  if (!loading[key]) {
    loading[key] = (async () => {
      report("AIモデルを読み込み中…");
      const mp = await import(`${BASE}/vision_bundle.mjs`);
      const [fileset, model] = await Promise.all([
        mp.FilesetResolver.forVisionTasks(WASM),
        fetchWithProgress(MODELS[kind], report),
      ]);
      report("仕上げ中…");
      const Task = kind === "gesture" ? mp.GestureRecognizer : mp.HandLandmarker;
      for (const delegate of ["GPU", "CPU"]) {
        try {
          const task = await Task.createFromOptions(fileset, {
            baseOptions: { modelAssetBuffer: model, delegate },
            runningMode: "VIDEO",
            numHands: hands,
          });
          report("準備できました");
          return task;
        } catch (e) { console.warn(delegate + " で失敗", e); }
      }
      throw new Error("AIモデルを読み込めませんでした");
    })();
    loading[key].catch(() => { delete loading[key]; report("読み込みに失敗しました"); });   // 失敗したら次はやり直せるように
  }
  return loading[key];
}

// ===== はじめる =====

// AIとカメラを用意して、毎回 onFrame(hands, info) を呼び続ける
//   video    : <video> 要素（画面に見せなくてもよい）
//   kind     : "hand"（点だけ。速い）か "gesture"（手の形の名前もわかる）
//   hands    : 読み取る手の数
//   mirror   : true なら鏡写し（自撮りと同じ向き）にした座標を返す
//   onStatus : 「読み込み中… 40%」などの文字を受け取る
//   onFrame  : hands = [{ p: 21点 {x,y,z}（映像のピクセル座標）, gesture: {name, jp, score}（kind: "gesture" のときだけ） }]
//              info  = { width, height, fresh（新しく読み取った回か）, now }
export async function startHands({
  video, kind = "hand", hands = 2, mirror = true,
  facingMode = "user", width = 640, height = 480,
  onStatus = () => {}, onFrame = () => {},
} = {}) {
  if (!video) throw new Error("video 要素を渡してください");
  let stream = null;
  try {
    // カメラの起動とAIの読み込みを同時に進める
    const cam = navigator.mediaDevices.getUserMedia({
      video: { facingMode, width: { ideal: width }, height: { ideal: height } }, audio: false,
    });
    const ai = preloadHands({ kind, hands, onStatus });
    stream = await cam;
    video.srcObject = stream;
    video.muted = true; video.playsInline = true;
    await video.play();
    let task = await ai;
    listeners.delete(onStatus);

    const te = {
      width: video.videoWidth, height: video.videoHeight,
      fps: 0, running: true, stream, task,
      stop() {
        te.running = false;
        stream.getTracks().forEach(t => t.stop());
      },
    };

    let lastVideoTime = -1, latest = [], frames = 0, fpsT = performance.now();
    let errors = 0, remaking = false, remakes = 0;
    // 読み取りが続けて失敗したら（スマホが画面の処理を打ち切ったときなど）、AIを作り直す。3回まで
    const remake = async () => {
      remaking = true; remakes++;
      delete loading[kind + ":" + hands];
      try { task = te.task = await preloadHands({ kind, hands }); errors = 0; }
      catch (e) { console.error("AIを作り直せませんでした", e); }
      remaking = false;
    };
    const loop = () => {
      if (!te.running) return;
      requestAnimationFrame(loop);   // 先に次の回を予約しておく（途中で失敗しても止まらないように）
      const now = performance.now();
      let fresh = false;
      if (video.readyState >= 2 && video.currentTime !== lastVideoTime) {
        lastVideoTime = video.currentTime;
        if (!remaking) try {
          const res = kind === "gesture" ? task.recognizeForVideo(video, now) : task.detectForVideo(video, now);
          latest = toHands(res, te.width, te.height, mirror);
          fresh = true;
          frames++;
          errors = 0;
        } catch (e) {
          if (errors++ === 0) console.warn("手の読み取りに失敗しました。続けます", e);
          latest = [];
          if (errors >= 10 && remakes < 3) remake();
        }
      }
      if (now - fpsT > 1000) { te.fps = Math.round(frames * 1000 / (now - fpsT)); frames = 0; fpsT = now; }
      onFrame(latest, { width: te.width, height: te.height, fresh, now });
    };
    requestAnimationFrame(loop);
    return te;
  } catch (e) {
    listeners.delete(onStatus);
    if (stream) stream.getTracks().forEach(t => t.stop());   // 始められなかったら、カメラをつけたままにしない
    throw new Error(friendlyError(e));
  }
}

// MediaPipe の結果 → 扱いやすい形（画面のピクセル座標、鏡写し）
export function toHands(res, W, H, mirror = true) {
  const lms = (res && res.landmarks) || [];
  return lms.map((lm, i) => {
    const g = res.gestures && res.gestures[i] && res.gestures[i][0];
    return {
      p: lm.map(q => ({ x: (mirror ? 1 - q.x : q.x) * W, y: q.y * H, z: q.z })),
      gesture: g ? { name: g.categoryName, jp: GESTURE_JP[g.categoryName] || g.categoryName, score: g.score } : null,
    };
  });
}

// 起動できなかった理由を、わかる言葉にする
export function friendlyError(e) {
  const name = e && e.name;
  let text = (e && e.message) || String(e);
  if (name === "NotAllowedError") text = "カメラの使用が許可されていません。ブラウザの設定でカメラを許可してください";
  else if (name === "NotFoundError") text = "カメラが見つかりません";
  else if (name === "NotReadableError") text = "カメラを他のアプリが使っているようです";
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    text += "　いまは電波がないようです。一度ネットにつながる所で始めると、次からは電波がなくても動きます（sw.js がある作品の場合）";
  }
  return "起動できませんでした：" + text;
}

// ===== 手の判定（そのまま使える小さな道具） =====

export const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// 手の大きさ（手首〜中指の付け根）。カメラからの距離が変わっても同じ基準で比べるために使う
export const handSize = p => dist(p[0], p[9]);

// 親指と人差し指の中間（ペン先・指先の丸に使う）
export const pinchPoint = p => ({ x: (p[4].x + p[8].x) / 2, y: (p[4].y + p[8].y) / 2 });

// グー：人差し指〜小指の先が、第2関節より手首に近ければ「曲げている」
export function isFist(p) {
  return [[8,6],[12,10],[16,14],[20,18]].every(([tip, pip]) => dist(p[tip], p[0]) < dist(p[pip], p[0]));
}

// つまむ判定。少し余裕を持たせて、境目でチカチカしないようにする
//   const pinch = new Pinch();  →  毎回 pinch.update(p) で true/false
export class Pinch {
  constructor({ on = 0.30, off = 0.45 } = {}) { this.on = on; this.off = off; this.active = false; }
  update(p) {
    const r = dist(p[4], p[8]) / handSize(p);
    if (!this.active && r < this.on) this.active = true;
    else if (this.active && r > this.off) this.active = false;
    return this.active;
  }
  reset() { this.active = false; }
}

// なめらかに追いかける点（ぶれを減らす）。k が小さいほどゆっくり
export class Follow {
  constructor(k = 0.5) { this.k = k; this.pos = null; }
  update(target, k = this.k) {
    this.pos = this.pos ? { x: this.pos.x + (target.x - this.pos.x) * k, y: this.pos.y + (target.y - this.pos.y) * k } : { ...target };
    return this.pos;
  }
  reset() { this.pos = null; }
}

// 「〜を○秒続けたら」の判定（グー1秒で消す、ボタンに止めて押す、手の形を1秒で開く など）
//   const hold = new Hold(1000);
//   const t = hold.update(isFist(p));   // 0〜1 の進み具合
//   if (hold.fired) { ...1回だけ実行される... }
export class Hold {
  constructor(ms = 1000) { this.ms = ms; this.start = 0; this.done = false; this.fired = false; }
  update(cond, now = performance.now()) {
    this.fired = false;
    if (!cond) { this.start = 0; this.done = false; return 0; }
    if (!this.start) this.start = now;
    const t = Math.min(1, (now - this.start) / this.ms);
    if (t >= 1 && !this.done) { this.done = true; this.fired = true; }
    return t;
  }
  reset() { this.start = 0; this.done = false; this.fired = false; }
}

// ===== 描画 =====

// カメラ映像を鏡写しで描く（dim で少し暗くすると、上に描いた線が見やすい）
export function drawVideo(ctx, video, { dim = 0.35, mirror = true } = {}) {
  const W = ctx.canvas.width, H = ctx.canvas.height;
  ctx.save();
  if (mirror) { ctx.translate(W, 0); ctx.scale(-1, 1); }
  ctx.drawImage(video, 0, 0, W, H);
  ctx.restore();
  if (dim) { ctx.fillStyle = `rgba(0,0,0,${dim})`; ctx.fillRect(0, 0, W, H); }
}

// 手の骨格を描く
//   width / radius で線の太さと点の大きさを決められる（省くと画面の大きさに合わせる）
export function drawHand(ctx, p, { color = "rgba(79,195,247,0.9)", dot = "#fff", width, radius } = {}) {
  const W = ctx.canvas.width;
  ctx.strokeStyle = color;
  ctx.lineWidth = width || Math.max(2, W * 0.004);
  ctx.beginPath();
  BONES.forEach(([a, b]) => { ctx.moveTo(p[a].x, p[a].y); ctx.lineTo(p[b].x, p[b].y); });
  ctx.stroke();
  if (dot) {
    ctx.fillStyle = dot;
    const r = radius || Math.max(2.5, W * 0.005);
    p.forEach(q => { ctx.beginPath(); ctx.arc(q.x, q.y, r, 0, Math.PI * 2); ctx.fill(); });
  }
}

// 進み具合の輪（Hold と組み合わせて使う）
export function drawRing(ctx, center, progress, { color = "#ff6b6b", r } = {}) {
  if (progress <= 0) return;
  const R = r || Math.max(24, ctx.canvas.width * 0.06);
  ctx.beginPath();
  ctx.arc(center.x, center.y, R, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * progress);
  ctx.lineWidth = 6;
  ctx.strokeStyle = color;
  ctx.stroke();
}
