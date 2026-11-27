# 实现笔记

写给要改这个项目的人（也可能是三个月后的自己）。
README 讲怎么用，这里讲**为什么这么写**、以及改的时候会在哪些地方踩雷。

---

## 1. 三种形态是怎么组织的

同一套 `BufferGeometry`，每个顶点存了多组目标位置，用三个 uniform 混合：

| 属性 | 含义 |
|---|---|
| `position` | 圣诞树里的位置 |
| `aColor` / `aSize` | 树的颜色 / 点尺寸 |
| `aGal` | 星系里的位置、颜色、尺寸 |
| `aPhase` / `aSeed` | 每颗粒子的随机相位（飘动、闪烁用） |

状态机只有 `mode = tree | galaxy | photo`，实际混合权重是 `morphState = { gal, photo }`，
两个权重都做了缓动（`morphState.gal += (target - gal) * dt * k`），所以切换永远有过渡。

**注意：`photo` 不是"粒子变形"的权重。** 上一版让 6.2 万颗粒子飞到照片的网格上拼图，
结果是放大看一片马赛克、而且拼完树就没了。现在 `photo` 只控制"照片层出现多少"，
粒子始终留在树的位置。

---

## 2. 星系是怎么画出来的

- **位置**：对数螺旋 `θ = 臂基角 + k·ln(r/r0 + 1)`，`k = 5.15` 大约卷 2.2 圈；两条主臂，臂宽随半径略张开
- **配色**：核球暖白 → 旋臂中段白蓝 → 外缘淡蓝，撒 2% 粉色电离氢斑点
- **尘埃暗缝**：加色混合没法减光，画黑等于没画。暗缝只能靠"这里不放光"形成 ——
  底板在暗带相位跳过光斑，粒子也把落在暗带的那部分拉回臂内。
  试过 `destination-out` 挖洞，结果挖出一圈规整勾边，特别假。
- **柔光底板** `buildGalaxyTexture()`：6 万粒子铺在盘上，臂之间必然是一片黑，看着像画上去的两条螺旋线。
  所以额外画一层程序化 canvas 底板（核球暖白、盘面冷蓝雾、沿螺旋几千个柔光斑）。
  **底板和粒子盘必须共用同一个自转角**，否则两套旋臂错位成四臂。
- **平面盘自转的欧拉顺序**：盘先"平放"（`rotation.x = -π/2`）再绕世界 Y 轴转，必须 `order = 'YZX'`；
  写成 `'ZYX'` 时 `rotation.z` 转的是世界 Z 轴，盘会被立起来，俯视看就成了一条窄带。

---

## 3. 照片层

- 树粒子是 `AdditiveBlending`，颜色是"加"上去的。照片很亮时绿粒子叠上去 RGB 一起顶到 1，
  看起来就是一片白。所以照片材质 `color` 整体压暗到 `0.48` —— 这是给粒子留叠加空间，不是审美。
  **把照片调亮，树立刻变白，这两个是一对跷跷板。**
- 三层都设了 `depthWrite: false`，靠 `renderOrder` 定先后：环绕小图 1 < 放大照片 2 < 树粒子 3。
- 照片每帧摆在相机正前方 `cam.dist + 3`（比树更远），所以除了 `renderOrder`，透视上它也在树后面。
- 环绕照片的 billboard 要抵消父级旋转：`mesh.quaternion.copy(camera.quaternion)` 是**局部**旋转，
  父级 `photoRing` 还在自转，叠起来照片会转到侧面被压成一条线。正确写法：
  ```js
  mesh.quaternion.copy(photoRing.quaternion).invert().multiply(camera.quaternion);
  ```

---

## 4. `file://` 下手势是怎么跑起来的

`file://` 页面禁止 `fetch` / `import` 本地文件（origin 是 `null`，CORS 直接拦），
但允许 `<script src>` 加载并执行本地脚本。所以双击打开时走了另一条路：

1. 库用普通脚本 `vendor/vision_bundle.iife.js`（由 `vision_bundle.mjs` 改写成挂 `window.MPVision`）；
2. wasm 胶水脚本 `vendor/wasm/vision_wasm_internal.js` **自己** `<script>` 载进来，
   让 `window.ModuleFactory` 就位 —— MediaPipe 内部载它时会加 `crossOrigin="anonymous"`，
   `file://` 下带这个属性的本地脚本同样被拦；
3. wasm 二进制和 7.8MB 模型用 base64 内联在 `vendor/gesture-assets.js`，解码成 `Blob` / `Uint8Array`
   分别喂给 `wasmBinaryPath` 和 `modelAssetBuffer`，完全绕开 fetch。
   `modelAssetBuffer` 会被消费掉，GPU 失败重试 CPU 时必须重新解码一份新字节。

摄像头本身没问题：Chrome 把 `file://` 当作安全上下文（`isSecureContext === true`）。
**只有局域网 http 地址才真的不给摄像头。**

代价是 `gesture-assets.js` 有 22MB —— 它只在点「开启手势」时才加载，
打开页面、看树、看星系都不受影响。嫌它大、或者要更快启动，就用 `start.bat` 走 localhost。

部署到 GitHub Pages 时页面走 https，属于安全上下文，手势会自动改走 `vendor/` 下的原始
`.mjs` / wasm / 模型文件，不再需要那份 22MB 的内联副本。

---

## 5. 调参入口（全在 `js/app.js`，按关键字搜）

| 想改什么 | 搜这个 |
|---|---|
| 树高 / 底宽 / 层数 | `TREE_H`、`TREE_R`、`TIERS` |
| 树的配色 | `PALETTE`、`PAL_W` |
| 粒子总数 | `COUNT`（手机自动减半，星系密度靠它） |
| **星系半径 / 臂数 / 缠绕** | `GAL`：`R` 半径、`arms` 臂数、`k` 缠绕（越大越卷）、`Y` 盘心高度、`tilt` 倾斜 |
| 旋臂宽度 | `armWidth(r)`（世界单位，不是角度） |
| 星系俯视角度 / 拉远 | 搜 `tPitch += (1.26`、`tMul += (1.70` |
| 星系各层比例 | 搜 `kind < 0.16` 那一串（核球 / 盘内弥散 / 尘埃 / HII / 外围 / 旋臂） |
| **星系柔光底板** | `buildGalaxyTexture()`：核球、盘雾、旋臂光斑、灰尘缝都在这里用 canvas 画 |
| 形变快慢 | 搜 `morphState.gal +=`（dt 的系数越大越快） |
| 照片尺寸 / 位置 | `layoutPhotoPlane()`：`visH * 0.80` 是占画面高度比例，`cam.dist + 3.0` 是离相机多远 |
| **照片态粒子压多暗** | 搜 `const photoDim`：`1 - phoW * 0.55` → 照片全开时粒子只剩 45% 亮度 |
| 照片压暗 | `buildPhotoPlane()` 里 `color: new THREE.Color(0.48, ...)` |
| 照片能转多少度 | `PHOTO_YAW_MAX`（弧度，0.62 ≈ 35°） |
| 照片圆角 / 描边 | `makeRoundTexture()` |
| 环绕半径 / 照片大小 | `rebuildRing()` 里的 `R`、`base` |
| 雪花数量 / 分布范围 | `SNOW`（颗数）、`SNOW_SPREAD`（铺开半径，越小越密）、`SNOW_RANGE`（下落高度） |
| 雪花大小 | 雪的生成循环里 `sSize[i] = near ? ... : ...`（`near` 是近景大雪花，约 26%） |
| 雪花下落速度 / 飘移 | 雪的 vertexShader 里 `uTime * (0.22 + aSeed * 0.55)`、`sin(uTime * 0.34 ...) * 0.85` |
| 地面粒子毯 | `GCOUNT`、`GROUND_R` |
| 飘带 | `RIBBON_DEF`（树形态）与 `rGalPos` 生成块（星系形态的旋臂亮丝） |
| 镜头远近 | `fitDistance()` 里的 `wantH` / `wantW` |
| 歌词字号 / 宽度 / 位置 | `index.html` 里的 `.lyrics`、`.ly`、`.ly.cur` |
| 歌词滚动速度 | `.lyrics-inner` 的 `transition: transform .55s` |
| 播放条高度 / 进度条粗细 | `.player` 的 `height`、`.pl-bar::before` 的 `height` |

---

## 6. 调试参数（加在网址后面）

| 参数 | 用途 |
|---|---|
| `?static=1` | 只渲染一帧"已经长完"的画面。**无头浏览器截图必须用这个**（无头环境不跑 `requestAnimationFrame`） |
| `?mode=galaxy` / `?mode=photo` | 配合 `static=1` 直接拍星系 / 照片形态 |
| `?m=0.5` | 把形变停在中途（0~1），检查过渡会不会穿模 |
| `?pyaw=0.5` | 配合 `mode=photo` 把照片停在"被右手转过去"的角度 |
| `?swap=0` | 关掉 MediaPipe 的左右手对调（发现左右反了就用这个） |
| `?hide=ground,grass,ribbon` | 临时关掉某一层，定位是哪一层的问题 |
| `?photo=xxx.png` | 预载一张照片 |
| `?ui=1` | 配合 `static=1`：保留整套界面只冻住 3D，用来截"完整布局图" |
| `?lyric=75` | 直接把歌词停在 75 秒那一行，检查滚动后的排版 |
| `?dbg=1` | 把歌词滚动的实测量值挂到 `body` 的 `data-lyr-dbg` 上 |

图层名：`tree, ribbon, ground, grass, mist, snow, star, starhalo, pool, haze, hearts`

控制台里有 `window.__dbg`，可以直接看 / 改运行时状态
（`__dbg.cam`、`__dbg.treeU`、`__dbg.photoLibrary`、`__dbg.setRing(true)` 等）。

---

## 7. 踩过的坑

**① 加色混合下，"单颗粒子"和"整体亮度"是反的。**
颜色是 `AdditiveBlending` 累加出来的。每颗粒子调得越亮，重叠处越快糊成纯白，整棵树反而失去层次。
正确做法是每颗压暗（颜色 0.04~0.6、alpha 0.2~0.7），靠几百颗叠加自然累出亮度。旋臂的明暗脊线同理。

**② 单靠粒子做不出参考图那种"连成一片"的星盘。**
见上面第 2 节：加一层程序化 canvas 柔光底板，且必须与粒子盘同角度自转。

**③ 尘埃暗缝不能"画黑"。**
见第 2 节：靠"这里不放光"形成，而不是叠加黑色。

**④ 平面盘的自转，欧拉顺序很关键。**
`order = 'YZX'`，写错盘会被立起来。

**⑤ 加色混合的粒子落在亮底上，一定会烧成白色。**
照片压暗到 0.48 就是为这个，见第 3 节。

**⑥ 粒子不要再拿去"拼照片"。**
详情见第 1 节末尾。

**⑦ 变形的观感来自"路径"，不是插值本身。**
单纯 `mix(treePos, galPos, m)` 会让所有粒子同步平移，看着像整体淡入淡出。
这里额外加了 `sin(π·m)` 的外抛 + 绕 Y 轴旋转，粒子才会"炸开再聚拢"。

**⑧ 普通脚本里的动态 `import()`，相对路径是相对「脚本」不是「页面」。**
`app.js` 在 `js/` 下，写 `import('./vendor/x.mjs')` 会被解析成 `js/vendor/x.mjs` → 404。
要么写绝对 URL（现在的做法：`location.href` 去掉文件名再拼），要么别用相对路径。

**⑨ `file://` 下 MediaPipe 的三个"必须自己来"。**
见第 4 节：库不能 `import()`、wasm 胶水脚本不能让它自己载、二进制与模型必须内联。

**⑩ 环绕照片的 billboard 要抵消父级旋转。**
见第 3 节最后一条。

**⑪ 无头浏览器截图的两个坑（调样式时会撞上）。**
`--screenshot` 拿不到 WebGL 画布（three 默认 `preserveDrawingBuffer: false`，合成器拿到空帧），
所以 3D 画面要用 `?static=1&dataurl=1` 从 canvas 直接导出；而歌词 / 进度条这些 DOM 层
又只能用 `--screenshot` 看。两条通道各取所需。
另外 `--window-size=1280,880` 下 `innerHeight` 只有 ~701（窗口装饰占高度），
**核对布局要量 `getBoundingClientRect()`，别量截图像素**，否则会差 1.1 倍。

**⑫ 播放器与音频的"可选"关系。**
仓库不带 mp3，所以 `assets/song.mp3` 可能不存在。这时 `<audio>` 会抛 `error`，
`player.js` 把它转成一行"未加载音乐"的提示并隐藏进度条 ——
**不能让用户看到一个点了没反应的播放键**。
文件不存在时 `error` 事件可能在脚本执行完之前就触发，所以监听器挂上之后还要补一次
`audio.error` 的状态检查（异步，别同步调，否则会碰到后面才初始化的变量）。

---

## 8. 歌词为什么要"提前编译"成 js

双击打开时页面是 `file://`，`fetch()` 读本地文件会被 CORS 直接拒掉（origin 是 `null`），
只有 `<script src>` 能穿过去。所以 `assets/song.lrc` 不做运行时解析，而是用 `tools/lrc2js.html`
预解析成 `js/lyrics.js`（一个 `window.LYRIC_TRACK` 字面量）。

因此 `js/lyrics.js` 是**可选文件**：仓库里不带它，克隆后控制台会出现一条 404，这是正常的。
`index.html` 的启动看门狗原本是 `window.addEventListener('error', …, true)`，
会把这条 404 当成"脚本崩溃"，8 秒后显示"加载失败：脚本加载失败"。
现在按 `e.target.tagName` 区分：**资源加载错误（`SCRIPT` / `LINK` / `IMG`）不当成运行时异常**，
只有真正的 JS 异常才计入 `__bootErr`。改启动逻辑时别把这层判断去掉。
