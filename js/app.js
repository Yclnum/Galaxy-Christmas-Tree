/* ==================================================================
   绿色粒子圣诞树 · 场景脚本
   ------------------------------------------------------------------
   这是唯一需要改的文件：所有粒子、shader、交互都在这里。
   three.js 由 vendor/three.iife.js 提供（挂在 window.THREE 上），
   所以本文件是普通脚本，不需要 importmap，双击 index.html 也能跑。
   ================================================================== */
(function(){
'use strict';

const THREE = window.THREE;

/* ==================================================================
   0. 舞台：渲染器 / 场景 / 相机
   ================================================================== */
const canvas   = document.getElementById('scene');
const loaderEl = document.getElementById('loader');
const hudEl    = document.getElementById('hud');

/* 移动端：粒子数、像素比、草丛数量全部减半，保证 60fps */
const IS_MOBILE = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || innerWidth < 720;

/* 静态帧模式 ?static=1：只渲染一帧、不跑动画循环。
   用途是无头浏览器截图 / 排错（无头环境不推进 requestAnimationFrame）。
   它需要 preserveDrawingBuffer，否则缓存在合成后会被清掉，截出来是空的。 */
const STATIC = /(^|[?&])static=1/.test(location.search);

/* 图层开关：?hide=haze,pool,ground,grass,snow,mist,ribbon,star,hearts
   排错时能一层层剥开，定位是哪一层的参数不对 */
const HIDE = new Set((new URLSearchParams(location.search).get('hide') || '').split(',').filter(Boolean));

let renderer;
try {
  renderer = new THREE.WebGLRenderer({
    canvas, antialias:true, alpha:true, powerPreference:'high-performance',
    preserveDrawingBuffer: STATIC
  });
} catch (err) {
  const tip = document.getElementById('loaderTip');
  if (tip) { tip.style.color = '#ff9aae'; tip.textContent = '当前浏览器不支持 WebGL：' + err.message; }
  throw err;
}
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, IS_MOBILE ? 1.75 : 2));
renderer.setSize(innerWidth, innerHeight, false);
if ('outputColorSpace' in renderer) renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene  = new THREE.Scene();
const FOV    = 44;
const camera = new THREE.PerspectiveCamera(FOV, innerWidth / innerHeight, 0.1, 260);

/* ---- 世界尺度 ----
   树高 7.4、底半径 2.6，相机拉远到 14 左右：竖屏手机上树大概占屏幕高度的 65%，
   下方正好留出粒子地面 —— 这就是第一张图（抖音截图）的构图比例。 */
const TREE_H = 7.4;
const TREE_R = 2.28;
const TIERS  = 5;          // 树的层数（第二张图那种一层层叠下来的裙摆）

/* 两个分组：树在 treeGroup 里（随视角转），地面/草在 groundGroup 里（保持静止） */
const treeGroup   = new THREE.Group();
const groundGroup = new THREE.Group();
scene.add(treeGroup, groundGroup);

/* ==================================================================
   1. 贴图工厂：全部程序化生成，不依赖任何外部图片
   ================================================================== */
function makeCanvas(size){
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return c;
}
function toTex(cv){
  const t = new THREE.CanvasTexture(cv);
  if ('colorSpace' in t) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}
/** 径向渐变贴图：用来做光池、雾、星晕这类"软光斑" */
function radialTex(size, stops){
  const cv = makeCanvas(size), ctx = cv.getContext('2d');
  const g = ctx.createRadialGradient(size/2, size/2, 0, size/2, size/2, size/2);
  stops.forEach(s => g.addColorStop(s[0], s[1]));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return toTex(cv);
}
/** 顶上的五角星：金色星体 + 放射光晕 */
function starTex(size = 512){
  const cv = makeCanvas(size), ctx = cv.getContext('2d');
  const h = size / 2;

  // ① 外发光
  const g = ctx.createRadialGradient(h, h, 0, h, h, h);
  g.addColorStop(0.00, 'rgba(255,250,215,0.85)');
  g.addColorStop(0.10, 'rgba(255,228,128,0.62)');
  g.addColorStop(0.26, 'rgba(255,190,58,0.22)');
  g.addColorStop(0.55, 'rgba(255,178,40,0.10)');
  g.addColorStop(1.00, 'rgba(255,170,30,0.00)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);

  // ② 四道长芒（先画细长的椭圆光条，再压上星体）
  ctx.save();
  ctx.translate(h, h);
  ctx.globalCompositeOperation = 'lighter';
  for (let k = 0; k < 4; k++){
    ctx.save();
    ctx.rotate(k * Math.PI / 4 + Math.PI / 8);
    const lg = ctx.createLinearGradient(-h, 0, h, 0);
    lg.addColorStop(0.00, 'rgba(255,210,90,0)');
    lg.addColorStop(0.46, 'rgba(255,236,170,0.55)');
    lg.addColorStop(0.50, 'rgba(255,250,225,0.95)');
    lg.addColorStop(0.54, 'rgba(255,236,170,0.55)');
    lg.addColorStop(1.00, 'rgba(255,210,90,0)');
    ctx.fillStyle = lg;
    ctx.beginPath();
    ctx.ellipse(0, 0, h * 0.98, k % 2 ? size * 0.006 : size * 0.028, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();

  // ③ 五角星本体
  ctx.save();
  ctx.translate(h, h);
  const R = size * 0.26, r = R * 0.44;
  ctx.beginPath();
  for (let i = 0; i < 10; i++){
    const rad = (i % 2 === 0) ? R : r;
    const a = -Math.PI / 2 + i * Math.PI / 5;
    const x = Math.cos(a) * rad, y = Math.sin(a) * rad;
    i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
  }
  ctx.closePath();
  const sg = ctx.createRadialGradient(0, 0, 0, 0, 0, R);
  sg.addColorStop(0.00, '#fffdf2');
  sg.addColorStop(0.42, '#ffe98a');
  sg.addColorStop(1.00, '#ffb52e');
  ctx.fillStyle = sg;
  ctx.shadowColor = 'rgba(255,214,90,.95)';
  ctx.shadowBlur = size * 0.09;
  ctx.fill();
  ctx.restore();

  return toTex(cv);
}
/** 小爱心：第一张图里飘的那些 */
function heartTex(size = 128){
  const cv = makeCanvas(size), ctx = cv.getContext('2d');
  const h = size / 2;
  const g = ctx.createRadialGradient(h, h * 0.9, 0, h, h, h);
  g.addColorStop(0, 'rgba(255,255,255,.95)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);

  ctx.save();
  ctx.translate(h, h * 1.02);
  const s = size * 0.30;
  ctx.beginPath();
  ctx.moveTo(0, s * 0.85);
  ctx.bezierCurveTo(-s * 1.55, -s * 0.30, -s * 0.72, -s * 1.30, 0, -s * 0.42);
  ctx.bezierCurveTo(s * 0.72, -s * 1.30, s * 1.55, -s * 0.30, 0, s * 0.85);
  ctx.closePath();
  ctx.fillStyle = 'rgba(255,255,255,.92)';
  ctx.filter = 'blur(1.2px)';
  ctx.fill();
  ctx.restore();

  return toTex(cv);
}

const TEX_GLOW  = radialTex(256, [
  [0.00,'rgba(255,255,255,1)'],
  [0.22,'rgba(255,255,255,.55)'],
  [0.55,'rgba(255,255,255,.12)'],
  [1.00,'rgba(255,255,255,0)']
]);
const TEX_POOL  = radialTex(512, [        // 地面光池：树根那团往上打的光
  [0.00,'rgba(120,255,178,.85)'],
  [0.30,'rgba(60,220,132,.34)'],
  [0.62,'rgba(24,140,80,.10)'],
  [1.00,'rgba(10,80,44,0)']
]);
const TEX_STAR  = starTex(512);
const TEX_HEART = heartTex(128);

/* ==================================================================
   2. 树体粒子
   ------------------------------------------------------------------
   采样方式沿用上一版（锥面按面积加权，底部更密），
   但半径上叠了一层"裙摆"调制，让树变成 5 层叠下来的形状 —— 
   这是第二张图的辨识度来源：每层边缘外扩、层与层之间内收，
   再在层底垂几根细丝，看起来就像雪/流苏一层层挂下来。
   ================================================================== */
/* 粒子总数：银河形态需要"密度"，2.6 万铺不满一个盘面。
   6.2 万在桌面端依然轻松（全是 Points，一次 draw call），
   换来的是一眼能看出旋臂结构；移动端砍到 3 万保帧率。 */
const COUNT = IS_MOBILE ? 30000 : 62000;

/* 调色板：6 个颜色按权重抽，绿占绝对主导，只留 4% 暖金做点缀。
   注意这里是"加色混合"的场景：颜色本身要压低红/蓝，绿色才不会在
   多层粒子叠加后被冲成白 —— 饱和度是靠每颗粒子本身的低亮度保住的。 */
const PALETTE = [
  [0.09, 0.95, 0.33],   // 翠绿（主体）
  [0.04, 0.76, 0.26],   // 深翠（压暗处）
  [0.30, 1.00, 0.52],   // 嫩绿
  [0.55, 1.00, 0.72],   // 薄荷（提亮）
  [0.82, 1.00, 0.88],   // 近白绿（只留一点做高光）
  [1.00, 0.88, 0.50]    // 暖金（点缀）
];
const PAL_W = [0.36, 0.24, 0.20, 0.11, 0.05, 0.04];

function pickPalette(){
  let r = Math.random(), acc = 0;
  for (let i = 0; i < PAL_W.length; i++){ acc += PAL_W[i]; if (r <= acc) return PALETTE[i]; }
  return PALETTE[0];
}

const tPos     = new Float32Array(COUNT * 3);   // 静止位置
const tScatter = new Float32Array(COUNT * 3);   // 爆散目标
const tColor   = new Float32Array(COUNT * 3);
const tSize    = new Float32Array(COUNT);
const tPhase   = new Float32Array(COUNT);
const tSeed    = new Float32Array(COUNT);

for (let i = 0; i < COUNT; i++){
  /* 高度：1-sqrt(1-u) 是圆锥侧面按面积积分的逆 CDF，底部自然更密 */
  let h = 1 - Math.sqrt(1 - Math.random());
  h = Math.pow(h, 0.92);            // >1 往上堆，<1 往下压；0.92 让中下部略饱满

  /* ---- 裙摆调制 ---- */
  const tt = h * TIERS;
  const ti = Math.min(TIERS - 1, Math.floor(tt));
  const frac = Math.min(1, tt - ti);        // 0 = 本层底缘，1 = 本层顶端
  const rCone = TREE_R * (1 - h * 0.96);    // 整体锥形轮廓
  // 层底最外扩(×1.14)、层顶内收(×0.74) → 出现一圈圈叠层的台阶
  const skirt = 0.68 + 0.50 * Math.pow(1 - frac, 0.50);
  const rMax  = rCone * skirt;

  const th = Math.random() * Math.PI * 2;
  // 72% 贴壳（轮廓清晰）+ 28% 填内部（有体积，不是空壳）
  const shell = Math.random() < 0.72;
  const rr = shell ? rMax * (0.88 + Math.random() * 0.14)
                   : rMax * Math.pow(Math.random(), 0.55);

  let x = Math.cos(th) * rr;
  let z = Math.sin(th) * rr;
  let y = h * TREE_H;

  /* 层底垂丝：在每层最外沿往下拖一小段，模拟积雪/流苏垂下来 */
  if (frac < 0.20 && Math.random() < 0.62){
    const k = 1 - frac / 0.17;
    y -= Math.random() * 0.50 * k * k;
    x *= 1.015; z *= 1.015;
  }
  y += (Math.random() - 0.5) * 0.055;

  tPos[i * 3]     = x;
  tPos[i * 3 + 1] = y;
  tPos[i * 3 + 2] = z;

  /* 爆散目标：球状炸开，横向更散，半径控制在镜头能看全的范围 */
  const v = new THREE.Vector3().randomDirection();
  const rad = 2.8 + Math.random() * 5.4;
  tScatter[i * 3]     = x + v.x * rad * 1.3;
  tScatter[i * 3 + 1] = y + v.y * rad * 0.9 + 0.4;
  tScatter[i * 3 + 2] = z + v.z * rad * 0.85;

  const c = pickPalette();
  const b = 0.72 + Math.random() * 0.42;
  tColor[i * 3]     = c[0] * b;
  tColor[i * 3 + 1] = c[1] * b;
  tColor[i * 3 + 2] = c[2] * b;

  // 2% 大颗粒做"光点"，其余是细碎粒子（太多大颗粒会让树糊成白团）
  const big = Math.random() < 0.02;
  tSize[i]  = big ? 0.075 + Math.random() * 0.065 : 0.022 + Math.random() * 0.038;
  tPhase[i] = Math.random();
  tSeed[i]  = Math.random();
}

/* ==================================================================
   2b. 银河系形态（粒子变换目标之一）
   ------------------------------------------------------------------
   和树共用同一批粒子：每颗粒子额外记一份"我在银河系里的位置/颜色"，
   shader 里用 uMorph 在两者之间插值 —— 于是"变形"是每颗粒子各自飞过去，
   而不是整棵树缩小淡出。这是唯一能做出"重组"观感的做法。

   银河的构造（对数螺旋 + 核球 + 银晕）：
     · 旋臂：theta = 臂基角 + k·ln(r)  → 越往外越甩开，形成旋臂
     · 银盘：竖直方向极薄，且越往外越薄 —— 侧看才有"盘"的辨识度
     · 核球：中心一小团球状分布，偏暖黄（老恒星的颜色）
     · 银晕：极稀疏远景星，负责把轮廓晕开
   ================================================================== */
/* 银河形态的参数（对齐参考图：正面看一个完整的螺旋盘）
   · 两条主旋臂卷 2 圈多，臂宽从内到外略张开
   · 中心是暖白核球，旋臂中段偏白蓝，外缘淡蓝
   · 旋臂上叠一条"不发光"的尘埃带 → 加色混合下自然变成黑缝
   · 旋臂上撒粉色电离氢区（参考图里那些红色小亮点） */
const GAL = {
  R: 9.6,         // 银盘半径
  Y: 2.55,        // 盘心离地高度（视线中心对齐）
  arms: 2,        // 主旋臂数（参考图就是双臂）
  k: 5.15,        // 缠绕强度：θ = 臂基角 + k·ln(r/r0 + 1)，5.15 ≈ 2.2 圈
  tilt: 0.13      // 盘面轻微倾斜（完全正对会显得像贴图）
};

const tGal     = new Float32Array(COUNT * 3);  // 银河系里的位置
const tGalCol  = new Float32Array(COUNT * 3);  // 银河系里的颜色
const tGalSize = new Float32Array(COUNT);      // 银河系里的点尺寸（树和银河要分开）
const tPhoto  = new Float32Array(COUNT * 3);   // 照片形态：(u, v, 深度抖动)
const tPhotoCol = new Float32Array(COUNT * 3); // 照片形态的采样色

{
  /* 标准正态（4 次均匀相加再归一化，std≈1）：
     旋臂的横截面要"中间密、两侧稀"，均匀分布只会得到一条硬边糊线 */
  const gauss = () => (Math.random() + Math.random() + Math.random() + Math.random() - 2) * 1.732;
  const cosT = Math.cos(GAL.tilt), sinT = Math.sin(GAL.tilt);
  const R0 = GAL.R * 0.075;                    // 螺旋起始半径（越小内圈越卷）

  /** 某条臂在半径 r 处的脊线角度 */
  const armAngle = (arm, r) => arm * Math.PI + GAL.k * Math.log(r / R0 + 1);
  /** 旋臂的横向宽度（世界单位，不是角度）：内圈窄、外圈宽 */
  const armWidth = (r) => 1.10 + 1.05 * Math.pow(r / GAL.R, 0.85);
  /** 换成角宽度。宽度除以半径 —— 同样物理宽度，越靠内角度越大 */
  const armSigma = (r) => armWidth(r) / Math.max(r, 0.9);

  /* 粉色电离氢区（HII）：不是随机撒，而是先定几十个"团块中心"，
     粒子从团块里长出来 —— 参考图上那些红点是成团的，散点不像 */
  const HII = [];
  for (let n = 0; n < 30; n++){
    const rr = GAL.R * (0.28 + Math.random() * 0.64);
    const arm = n % GAL.arms;
    HII.push({
      r: rr,
      ang: armAngle(arm, rr) + (Math.random() - 0.5) * 0.16,
      s: 0.10 + Math.random() * 0.26
    });
  }

  /* 暗带所在的相位区间（相对旋臂脊线，单位是 σ）。
     盘内弥散必须避开这里，否则本来该"黑"的缝会被填亮。 */
  const inDustZone = (dphi, sig) => {
    const k = Math.abs(dphi) / sig;
    return k > 0.62 && k < 1.55;
  };

  for (let i = 0; i < COUNT; i++){
    const kind = Math.random();
    let x = 0, y = 0, z = 0;
    let cr = 1, cg = 1, cb = 1;
    let gain = 0.5;       // 亮度增益（加色混合下每颗粒子都要压暗，靠密度叠亮）
    let szMul = 1;        // 尺寸倍率

    if (kind < 0.16){
      /* ---------- 核球：暖白偏米黄，中心极亮 ----------
         半径给到 0.235R：参考图里核球是认得出的一个"亮团"，
         给太小会缩成一个点，整张图就没有"星系"的感觉了。 */
      const rb = GAL.R * 0.235;
      const rr = rb * Math.pow(Math.random(), 1.35);   // 中心密
      const u  = Math.random() * 2 - 1;
      const ph = Math.random() * Math.PI * 2;
      const sq = Math.sqrt(Math.max(0, 1 - u * u));
      x = rr * sq * Math.cos(ph);
      z = rr * sq * Math.sin(ph);
      y = rr * u * 0.58;                               // 压扁成球核

      const kk = Math.pow(1 - rr / rb, 0.80);          // 1=正中心
      cr = 1.00; cg = 0.90 + 0.08 * kk; cb = 0.68 + 0.22 * kk;
      gain = 0.22 + 0.60 * kk;
      szMul = 0.95 + 0.65 * kk;
      if (Math.random() < 0.02){ gain *= 1.6; szMul *= 1.5; }   // 几颗"超亮核星"

    } else if (kind < 0.30){
      /* ---------- 盘内弥散：把旋臂之间填成"暗"，而不是纯黑 ----------
         参考图离了这层就只剩两条线，看着像画上去的螺旋，不是星系。 */
      const r = GAL.R * (0.10 + Math.pow(Math.random(), 0.55) * 0.90);
      const ang = Math.random() * Math.PI * 2;

      x = Math.cos(ang) * r;
      z = Math.sin(ang) * r;
      y = gauss() * (0.16 * Math.exp(-r / (GAL.R * 0.4)) + 0.05);

      cr = 0.62; cg = 0.74; cb = 0.98;
      gain = 0.100 + Math.random() * 0.090;

      /* 落在暗带里就几乎不发光 —— 暗带是靠"这里没光"形成的 */
      const sig = armSigma(r);
      const d1 = Math.abs(ang - armAngle(0, r));
      const d2 = Math.abs(ang - armAngle(1, r));
      const dmin = Math.min(
        Math.min(d1, Math.PI * 2 - d1),
        Math.min(d2, Math.PI * 2 - d2)
      );
      if (inDustZone(dmin, sig)) gain *= 0.10;

      szMul = 0.85;

    } else if (kind < 0.37){
      /* ---------- 尘埃带：故意"不发光" ----------
         加色混合没法减光，所以暗带只能靠"这里没有贡献"来表现。
         亮度压到 0.004~0.014，等于在盘面上挖出一条黑缝。 */
      const r = GAL.R * (0.14 + Math.pow(Math.random(), 0.70) * 0.86);
      const arm = Math.random() < 0.5 ? 0 : 1;
      const sig = armSigma(r);
      const side = Math.random() < 0.5 ? -1 : 1;
      const ang = armAngle(arm, r) + side * sig * (0.78 + Math.random() * 0.72);

      x = Math.cos(ang) * r;
      z = Math.sin(ang) * r;
      y = gauss() * 0.05;
      cr = 0.42; cg = 0.34; cb = 0.30;
      gain = 0.004 + Math.random() * 0.010;
      szMul = 0.5;

    } else if (kind < 0.405){
      /* ---------- 粉色 HII 团块 ---------- */
      const c = HII[Math.floor(Math.random() * HII.length)];
      const rr = Math.max(0.7, c.r + gauss() * c.s);
      const ang = c.ang + gauss() * 0.040;

      x = Math.cos(ang) * rr;
      z = Math.sin(ang) * rr;
      y = gauss() * 0.07;
      cr = 1.00; cg = 0.30 + Math.random() * 0.20; cb = 0.46 + Math.random() * 0.22;
      gain = 0.70 + Math.random() * 0.55;
      szMul = 1.6 + Math.random() * 1.2;

    } else if (kind < 0.44){
      /* ---------- 外围弥散：把盘的轮廓晕开，很暗 ---------- */
      const rr = GAL.R * (1.00 + Math.pow(Math.random(), 0.8) * 0.75);
      const ang = Math.random() * Math.PI * 2;

      x = Math.cos(ang) * rr;
      z = Math.sin(ang) * rr;
      y = gauss() * 0.12;
      cr = 0.55; cg = 0.70; cb = 0.98;
      gain = 0.030 + Math.random() * 0.055;
      szMul = 0.75;

    } else {
      /* ---------- 主旋臂 ---------- */
      const r = GAL.R * Math.pow(Math.random(), 0.58);
      const arm = Math.random() < 0.5 ? 0 : 1;
      const sig = armSigma(r);
      let   dphi = gauss() * sig;             // 相对脊线的角偏移

      /* 暗带区间里把一半粒子拉回臂内：暗缝是"缺粒子"形成的，
         光靠把粒子染黑做不到（黑色粒子在加色混合下就是不存在） */
      if (inDustZone(dphi, sig) && Math.random() < 0.82) dphi *= 0.36;

      const ang = armAngle(arm, r) + dphi;
      x = Math.cos(ang) * r;
      z = Math.sin(ang) * r;
      /* 盘厚：中心厚、外缘极薄（参考图是薄盘，厚了就成球状星团） */
      y = gauss() * (0.30 * Math.exp(-r / (GAL.R * 0.34)) + 0.045);

      /* 颜色按半径分层：暖白核 → 白 → 蓝白 → 冷蓝外缘 */
      const q = r / GAL.R;
      if (q < 0.22){
        const t2 = q / 0.22;
        cr = 0.92; cg = 0.93 - 0.02 * t2; cb = 0.82 + 0.10 * t2;
      } else if (q < 0.55){
        const t2 = (q - 0.22) / 0.33;
        cr = 0.90 - 0.16 * t2; cg = 0.91 - 0.04 * t2; cb = 0.94 + 0.06 * t2;
      } else if (q < 0.82){
        const t2 = (q - 0.55) / 0.27;
        cr = 0.70 - 0.14 * t2; cg = 0.86 - 0.04 * t2; cb = 1.00;
      } else {
        const t2 = (q - 0.82) / 0.18;
        cr = 0.56 - 0.08 * t2; cg = 0.82 - 0.08 * t2; cb = 1.00;
      }

      /* 臂上亮、臂间暗 —— 这是"能看出两条旋臂"的关键。
         只靠位置分布不够，横截面上必须有亮度梯度。 */
      const armK = Math.exp(-Math.abs(dphi) / sig * 0.50);
      gain = (0.30 + 0.56 * armK) * (0.78 + 0.22 * (1 - q));
      szMul = 0.85 + 0.5 * armK;

      /* 3% 亮星：盘面要有几颗"扎眼"的点，不然全是均匀的雾 */
      if (Math.random() < 0.03){ gain *= 1.7; szMul *= 1.7; }
    }

    /* 盘面绕 Z 轴轻微倾斜，再整体抬到 GAL.Y */
    tGal[i * 3]     = x * cosT - y * sinT;
    tGal[i * 3 + 1] = x * sinT + y * cosT + GAL.Y;
    tGal[i * 3 + 2] = z;

    tGalCol[i * 3]     = cr * gain;
    tGalCol[i * 3 + 1] = cg * gain;
    tGalCol[i * 3 + 2] = cb * gain;

    /* 银河里的粒子比树上的略小：盘面靠"数量"铺满，靠单点变大会糊成白团 */
    tGalSize[i] = tSize[i] * szMul * 1.45;
  }
}

const treeGeo = new THREE.BufferGeometry();
treeGeo.setAttribute('position', new THREE.BufferAttribute(tPos, 3));
treeGeo.setAttribute('aScatter', new THREE.BufferAttribute(tScatter, 3));
treeGeo.setAttribute('aColor',   new THREE.BufferAttribute(tColor, 3));
treeGeo.setAttribute('aSize',    new THREE.BufferAttribute(tSize, 1));
treeGeo.setAttribute('aPhase',   new THREE.BufferAttribute(tPhase, 1));
treeGeo.setAttribute('aSeed',    new THREE.BufferAttribute(tSeed, 1));
/* 形变目标：银河系位置/颜色/尺寸 + 照片 UV/颜色 */
treeGeo.setAttribute('aGal',      new THREE.BufferAttribute(tGal, 3));
treeGeo.setAttribute('aGalCol',   new THREE.BufferAttribute(tGalCol, 3));
treeGeo.setAttribute('aGalSize',  new THREE.BufferAttribute(tGalSize, 1));
treeGeo.setAttribute('aPhoto',    new THREE.BufferAttribute(tPhoto, 3));
treeGeo.setAttribute('aPhotoCol', new THREE.BufferAttribute(tPhotoCol, 3));

const treeU = {
  uTime:   { value: 0 },
  uSpread: { value: 0 },      // 0=聚成树 1=爆散成星云
  uGrow:   { value: 0 },      // 生长进度 0→1（从根部往上长）
  uTreeH:  { value: TREE_H },
  uPixel:  { value: 1000 },
  uFade:   { value: 1 },

  /* ---- 形变 ---- */
  uMorph:    { value: 0 },     // 0=圣诞树 1=银河系
  uGalRot:   { value: 0 },     // 银河整体自转角度（rad）
  uPhotoMix: { value: 0 },     // 0=不显示照片 1=完全变成照片

  /* 照片是一张"永远正对镜头"的粒子画布，靠相机基向量铺开，
     所以这几个值每帧从 camera.matrixWorld 里取 */
  uPhotoCenter: { value: new THREE.Vector3(0, 3.15, 0) },
  uPhotoSize:   { value: new THREE.Vector2(9, 7) },
  uCamRight:    { value: new THREE.Vector3(1, 0, 0) },
  uCamUp:       { value: new THREE.Vector3(0, 1, 0) },
  uCamFwd:      { value: new THREE.Vector3(0, 0, 1) }
};

const treeMat = new THREE.ShaderMaterial({
  uniforms: treeU,
  transparent: true,
  depthWrite: false,
  depthTest: true,
  blending: THREE.AdditiveBlending,
  vertexShader: /* glsl */`
    attribute vec3  aScatter;
    attribute vec3  aColor;
    attribute float aSize;
    attribute float aPhase;
    attribute float aSeed;
    attribute vec3  aGal;        // 银河系里的目标位置
    attribute vec3  aGalCol;
    attribute float aGalSize;    // 银河系里的点尺寸
    attribute vec3  aPhoto;      // (u, v, 深度抖动)，uv 在 -0.5..0.5
    attribute vec3  aPhotoCol;

    uniform float uTime, uSpread, uGrow, uTreeH, uPixel, uFade;
    uniform float uMorph, uGalRot, uPhotoMix;
    uniform vec3  uPhotoCenter;
    uniform vec2  uPhotoSize;
    uniform vec3  uCamRight, uCamUp, uCamFwd;

    varying vec3  vColor;
    varying float vAlpha;

    void main(){
      float sp = uSpread;
      float m  = clamp(uMorph, 0.0, 1.0);
      float ph = clamp(uPhotoMix, 0.0, 1.0);

      /* ================= 三种形态 ================= */

      /* ① 圣诞树：原始位置 */
      vec3 pTree = position;

      /* ② 银河系：目标位置 + 整盘绕 Y 轴自转
            （自转角度乘 m，回到树形态时角度自然归零，不会累积偏移） */
      vec3 pGal = aGal;
      float ga = uGalRot * m;
      float gc = cos(ga), gs = sin(ga);
      pGal.xz = mat2(gc, -gs, gs, gc) * pGal.xz;

      /* 形变路径：直线插值 + 中途向外鼓一圈（sin 曲线）。
         只做直线插值的话，所有粒子同步平移，看着像整体淡入淡出；
         加这道"外抛"才有拆散后重新聚拢的观感。 */
      vec3  dir = pGal - pTree;
      float arc = sin(m * 3.14159265);
      vec3  p   = pTree + dir * m + normalize(dir + vec3(0.001)) * arc * 0.85;

      /* ③ 照片：一张永远正对镜头的粒子画布。
            用相机的 right/up 基向量铺开 uv，所以怎么转视角照片都是正的，
            不会转到侧面变成一条线。 */
      vec3 pPhoto = uPhotoCenter
                  + uCamRight * (aPhoto.x * uPhotoSize.x)
                  + uCamUp    * (aPhoto.y * uPhotoSize.y)
                  + uCamFwd   * aPhoto.z;
      vec3  dir2 = pPhoto - p;
      p += dir2 * ph + normalize(dir2 + vec3(0.001)) * sin(ph * 3.14159265) * 0.55;

      /* ④ 爆散（双击触发）：在最终位置基础上再往外推，
            这样在银河/照片形态下双击也能散开，效果一致 */
      float ang = sp * (0.75 + aSeed * 1.0);
      float cs = cos(ang), sn = sin(ang);
      p.xz = mat2(cs, -sn, sn, cs) * p.xz;
      p += (aScatter - p) * sp;

      /* 呼吸漂移：静止时极轻（像烛火），爆散时幅度放大 */
      float amp = 0.016 + sp * 0.55;
      p.x += sin(uTime * 0.74 + aPhase * 6.2831 + p.y * 0.5) * amp;
      p.y += cos(uTime * 0.57 + aPhase * 4.2210) * amp * 0.85;
      p.z += sin(uTime * 0.66 + aPhase * 9.1300) * amp;

      /* 闪烁：每颗粒子有独立频率和相位。
         照片形态要压掉闪烁，否则整张图画质像雪花噪点；
         银河形态也要压掉大半 —— 盘面靠密度叠亮，闪烁一起来就成噪点了 */
      float tw = pow(0.5 + 0.5 * sin(uTime * (1.15 + aSeed * 3.7) + aPhase * 6.2831), 2.2);
      float twc = mix(tw, 0.72, ph);
      twc = mix(twc, 0.82 + 0.18 * tw, m);

      /* ---- 生长 ----
         用粒子自身的高度决定出现顺序，所以树是"从根一寸寸长上去"。
         用 position.y 而不是形变后的 p：否则爆散/变形时高度会变，判断就乱了。 */
      float ny    = clamp(position.y / uTreeH, 0.0, 1.0);
      float front = uGrow * 1.45 - 0.22;
      float appear = smoothstep(0.0, 1.0, clamp((front - ny) / 0.20, 0.0, 1.0));
      // 生长前沿的一道亮痕，只在还没长完时存在
      float edge = exp(-abs(front - ny) * 10.0) * (1.0 - smoothstep(0.985, 1.0, uGrow));

      /* ---- 颜色：树色 → 银河色 → 照片采样色 ---- */
      vec3 c = mix(aColor, aGalCol, m);
      c = mix(c, aPhotoCol, ph);

      vColor = c * (0.55 + twc * 0.95)
             + vec3(0.35, 1.0, 0.50) * edge * 0.45 * (1.0 - m) * (1.0 - ph);

      /* alpha：加色混合下必须压得很低，靠密度叠出亮度。
         银河和照片都是"高密度铺开"，权重越大 alpha 收得越多，
         否则中心会直接烧成一团白。 */
      float aMul = mix(1.0, 0.52, m);
      float baseA = (0.26 + 0.52 * twc) * aMul * uFade * appear;
      vAlpha = mix(baseA, 0.96 * uFade * appear, ph);

      vec4 mv = modelViewMatrix * vec4(p, 1.0);
      gl_Position = projectionMatrix * mv;

      /* 点尺寸按透视缩放：远处的粒子自动变小，天然形成纵深。
         照片形态下粒子要更小更密，才看得出画面细节。 */
      float baseSize = mix(aSize, aGalSize, m);
      float sizeMul = mix(1.0, 1.10, m) * mix(1.0, 1.0, ph);
      float ps = baseSize * sizeMul * uPixel * (0.70 + twc * 1.30) / max(-mv.z, 0.001);
      gl_PointSize = clamp(ps * (0.35 + 0.65 * appear), 0.6, 30.0);
    }
  `,
  fragmentShader: /* glsl */`
    varying vec3  vColor;
    varying float vAlpha;
    uniform float uPhotoMix;

    void main(){
      vec2 uv = gl_PointCoord - 0.5;
      float d = length(uv);
      if (d > 0.5) discard;

      float glow = pow(1.0 - d * 2.0, 2.4);    // 外圈柔光（树/银河的"发光感"来源）
      float core = smoothstep(0.26, 0.0, d);   // 内芯高亮

      /* 树/银河：中心亮、边缘暗，才有"光点"的感觉
         照片：颜色必须原样输出，否则整张图会暗掉近一半 */
      vec3 col = vColor * mix(0.55 + 1.45 * core, 1.0, uPhotoMix);

      /* 照片形态必须换成"实心圆点"：
         柔光衰减会让每个点只贡献约 40% 亮度，整张照片会暗得看不清；
         实心点才能让"颜色值 ≈ 最终亮度"，图片才还原得出来。 */
      float solid = smoothstep(0.5, 0.34, d);
      float a = mix(glow * vAlpha, solid * vAlpha, uPhotoMix);

      gl_FragColor = vec4(col, a);
    }
  `
});

const treePoints = new THREE.Points(treeGeo, treeMat);
treePoints.frustumCulled = false;
treePoints.renderOrder = 3;      // 树永远在最上层：照片在它后面才有纵深
treeGroup.add(treePoints);

/* ==================================================================
   3. 缠绕光带（第二张图里那几圈绕着树转的流光）
   ------------------------------------------------------------------
   不是"一个宽带随机撒点"——那样会糊成一片划痕。
   做法是每条光带由 STRANDS 根平行细丝组成，每根丝是一条平滑螺旋，
   只给极小的抖动。远看成一条飘带，近看是一缕缕丝线，这就是图二那种质感。
   ================================================================== */
const RIBBON_DEF = [
  { turns: 2.7, phase: 0.00, rScale: 1.24, hShift:  0.02, strands: 6, spread: 0.40, count: IS_MOBILE ? 6000 : 13500 },
  { turns: 3.0, phase: 2.10, rScale: 1.12, hShift: -0.04, strands: 3, spread: 0.20, count: IS_MOBILE ? 3000 : 6800 },
  { turns: 2.1, phase: 4.25, rScale: 1.42, hShift:  0.05, strands: 4, spread: 0.26, count: IS_MOBILE ? 2600 : 5800 }
];

const RIB_TOTAL = RIBBON_DEF.reduce((a, b) => a + b.count, 0);
const rPos  = new Float32Array(RIB_TOTAL * 3);
const rCol  = new Float32Array(RIB_TOTAL * 3);
const rSize = new Float32Array(RIB_TOTAL);
const rPh   = new Float32Array(RIB_TOTAL);
const rSeed = new Float32Array(RIB_TOTAL);
const rT    = new Float32Array(RIB_TOTAL);

/* 光带的"第二形态"：变成银河旋臂上的流动亮丝。
   参考图里旋臂不是均匀的雾，而是有一道道丝状的亮筋 ——
   正好复用这几万颗本就在做流光的光带粒子，不用另开一层。 */
const rGalPos = new Float32Array(RIB_TOTAL * 3);
const rGalCol = new Float32Array(RIB_TOTAL * 3);
const rGalT   = new Float32Array(RIB_TOTAL);

{
  let o = 0;
  RIBBON_DEF.forEach(def => {
    for (let k = 0; k < def.count; k++, o++){
      const t   = Math.random();
      const h   = Math.pow(t, 0.90);

      /* 归到某一根丝上：同一根丝的粒子共用偏移量，
         于是它们连成一条连续丝线，而不是散成一团雾 */
      const si  = Math.floor(Math.random() * def.strands);
      const off = ((si + 0.5) / def.strands - 0.5) * def.spread;

      const ang = t * Math.PI * 2 * def.turns + def.phase + off * 1.6;
      /* 外扩量随高度渐入：树根那一段要贴着树干收起来。
         否则最下面一圈会在离地很近的地方铺成一个大圆环，
         看起来像地上围了一圈栅栏，而不是缠绕在树上的飘带。 */
      const flare = 1.0 + (def.rScale - 1.0) * Math.min(1, Math.pow(t * 3.2, 1.4));
      const rBase = TREE_R * (1 - h) * flare;
      // 起伏：幅度随高度收敛，保证顶点处半径严格趋 0（所有丝带在树尖汇成一点）
      const wob = (0.10 + 0.15 * Math.sin(t * Math.PI * 2 * 2.2 + def.phase)) * Math.pow(1 - t, 0.72);
      const r   = Math.max(0, rBase + wob + off);

      // 只给极小的抖动，保住"丝线"的连续性
      const jn = (Math.random() - 0.5) * 0.035;
      const jy = (Math.random() - 0.5) * 0.035;

      rPos[o * 3]     = Math.cos(ang) * (r + jn);
      rPos[o * 3 + 1] = (h + def.hShift) * TREE_H + jy;
      rPos[o * 3 + 2] = Math.sin(ang) * (r + jn);

      // 底部偏绿、越往上越白：视觉上像能量被吸到树尖
      const kk = Math.pow(h, 1.4);
      rCol[o * 3]     = 0.42 + 0.48 * kk;
      rCol[o * 3 + 1] = 0.96 + 0.04 * kk;
      rCol[o * 3 + 2] = 0.62 + 0.32 * kk;

      rSize[o] = 0.014 + Math.random() * 0.024;
      rPh[o]   = Math.random();
      rSeed[o] = Math.random();
      rT[o]    = t;
    }
  });
}

/* ---- 光带在银河里的位置：贴着旋臂脊线，每臂再分几根细丝 ---- */
{
  const R0 = GAL.R * 0.075;
  const GR = GAL.R * 1.02;
  const cosT = Math.cos(GAL.tilt), sinT = Math.sin(GAL.tilt);

  for (let i = 0; i < RIB_TOTAL; i++){
    const t   = Math.pow(Math.random(), 0.85);            // 0=内圈 1=外缘
    const r   = GR * (0.055 + t * 0.95);
    const arm = Math.random() < 0.5 ? 0 : 1;
    /* 每臂 5 根丝微微错开相位：远看是一条亮带，近看是几缕丝 */
    const off = (Math.floor(Math.random() * 5) / 4 - 0.5) * 0.13;
    const ang = arm * Math.PI + GAL.k * Math.log(r / R0 + 1) + off;

    const x = Math.cos(ang) * r;
    const z = Math.sin(ang) * r;
    const y = (Math.random() - 0.5) * 0.07;               // 贴在盘面上

    rGalPos[i * 3]     = x * cosT - y * sinT;
    rGalPos[i * 3 + 1] = x * sinT + y * cosT + GAL.Y;
    rGalPos[i * 3 + 2] = z;

    /* 内圈暖白、外缘冷蓝，和粒子盘的分层对上 */
    const q = r / GR;
    rGalCol[i * 3]     = 1.00 - 0.26 * q;
    rGalCol[i * 3 + 1] = 0.96 - 0.12 * q;
    rGalCol[i * 3 + 2] = 0.80 + 0.20 * q;

    rGalT[i] = t;
  }
}

const ribGeo = new THREE.BufferGeometry();
ribGeo.setAttribute('position', new THREE.BufferAttribute(rPos, 3));
ribGeo.setAttribute('aColor',   new THREE.BufferAttribute(rCol, 3));
ribGeo.setAttribute('aSize',    new THREE.BufferAttribute(rSize, 1));
ribGeo.setAttribute('aPhase',   new THREE.BufferAttribute(rPh, 1));
ribGeo.setAttribute('aSeed',    new THREE.BufferAttribute(rSeed, 1));
ribGeo.setAttribute('aT',       new THREE.BufferAttribute(rT, 1));
ribGeo.setAttribute('aGalPos',  new THREE.BufferAttribute(rGalPos, 3));
ribGeo.setAttribute('aGalRibCol', new THREE.BufferAttribute(rGalCol, 3));
ribGeo.setAttribute('aGalT',    new THREE.BufferAttribute(rGalT, 1));

const ribU = {
  uTime:  { value: 0 },
  uSpread:{ value: 0 },
  uTreeH: { value: TREE_H },
  uPixel: { value: 1000 },
  uFade:  { value: 0 },      // 由引入时间轴控制淡入
  uOpacity:{ value: 1 },
  uGalW:  { value: 0 },      // 0=树上的缠绕光带 1=银河旋臂上的亮丝
  uGalRot:{ value: 0 }       // 和银盘同一个自转角度
};

const ribMat = new THREE.ShaderMaterial({
  uniforms: ribU,
  transparent: true,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
  vertexShader: /* glsl */`
    attribute vec3  aColor;
    attribute float aSize;
    attribute float aPhase;
    attribute float aSeed;
    attribute float aT;
    attribute vec3  aGalPos;      // 银河旋臂上的位置
    attribute vec3  aGalRibCol;
    attribute float aGalT;        // 沿旋臂的参数 0..1（驱动流动）

    uniform float uTime, uSpread, uTreeH, uPixel, uFade, uOpacity;
    uniform float uGalW, uGalRot;

    varying vec3  vColor;
    varying float vAlpha;

    void main(){
      /* ---------- 形态 A：绕在圣诞树上的飘带 ---------- */
      vec3 pTree = position;

      /* 爆散时飘带跟着一起被吹开：方向朝"远离树轴"，
         用同一个 uSpread，和树体粒子节奏一致 */
      vec3 axis = vec3(0.0, pTree.y, 0.0);
      vec3 dirT = normalize(pTree - axis + vec3(0.0001, 0.02, 0.0001));
      pTree += dirT * uSpread * 3.0;

      pTree.x += sin(uTime * 0.85 + aPhase * 6.2831) * (0.02 + uSpread * 0.3);
      pTree.z += cos(uTime * 0.78 + aPhase * 5.1170) * (0.02 + uSpread * 0.3);

      /* ---------- 形态 B：银河旋臂上的亮丝 ---------- */
      vec3 pGal = aGalPos;
      float ga = uGalRot * uGalW;
      float gc = cos(ga), gs = sin(ga);
      pGal.xz = mat2(gc, -gs, gs, gc) * pGal.xz;

      vec3 p = mix(pTree, pGal, uGalW);

      /* 闪烁 + 树形态下沿带流动的流光 */
      float tw   = pow(0.5 + 0.5 * sin(uTime * (1.6 + aSeed * 3.0) + aPhase * 6.2831), 2.0);
      float flow = pow(0.5 + 0.5 * sin((aT * 3.0 - uTime * 0.45) * 6.2831), 2.0);

      /* 银河形态：沿旋臂跑的一串亮脉冲。
         指数 14 让脉冲之间真的暗下去，才看得出"在流动"而不是整体闪烁 */
      float pulse = pow(0.5 + 0.5 * sin((aGalT * 9.0 - uTime * 0.28) * 6.2831), 14.0);

      vec3  cTree = aColor * (1.05 + tw * 0.8 + flow * 1.9);
      vec3  cGal  = aGalRibCol * (0.72 + pulse * 1.7);
      vColor = mix(cTree, cGal, uGalW);

      float aTree = (0.30 + 0.42 * tw) * uFade * uOpacity * (0.60 + 0.80 * flow);
      float aGal  = (0.05 + 0.10 * tw + pulse * 0.34) * uGalW * uOpacity;
      vAlpha = mix(aTree, aGal, uGalW);

      vec4 mv = modelViewMatrix * vec4(p, 1.0);
      gl_Position = projectionMatrix * mv;

      /* 银河里这些点是"丝"，要比树上的飘带更细 */
      float sz = aSize * mix(1.0, 0.82, uGalW);
      gl_PointSize = clamp(sz * uPixel * (0.8 + tw * 1.1 + pulse * 0.6) / max(-mv.z, 0.001), 0.5, 20.0);
    }
  `,
  fragmentShader: /* glsl */`
    varying vec3  vColor;
    varying float vAlpha;
    void main(){
      vec2 uv = gl_PointCoord - 0.5;
      float d = length(uv);
      if (d > 0.5) discard;
      float glow = pow(1.0 - d * 2.0, 2.0);
      float core = smoothstep(0.22, 0.0, d);
      gl_FragColor = vec4(vColor * (0.55 + 1.9 * core), glow * vAlpha);
    }
  `
});

const ribbonPoints = new THREE.Points(ribGeo, ribMat);
ribbonPoints.frustumCulled = false;
treeGroup.add(ribbonPoints);

/* ==================================================================
   4. 地面粒子毯（第一张图的绝对主角）
   ------------------------------------------------------------------
   一片半径 34 的圆盘，密度向中心略微加密（模拟树下有光）。
   点尺寸按透视自动缩小 → 远处自然堆成一条"发光的雪地/花海"。
   边缘 alpha 渐隐，所以看不出圆盘的硬边。
   ================================================================== */
const GCOUNT = IS_MOBILE ? 24000 : 52000;
const GROUND_R = 34;

const gPos  = new Float32Array(GCOUNT * 3);
const gCol  = new Float32Array(GCOUNT * 3);
const gSize = new Float32Array(GCOUNT);
const gPh   = new Float32Array(GCOUNT);
const gSeed = new Float32Array(GCOUNT);

for (let i = 0; i < GCOUNT; i++){
  /* r = R * u^0.62 → 中心略密、边缘略疏（灯下亮、远处暗，符合真实光衰减） */
  const r  = GROUND_R * Math.pow(Math.random(), 0.55);
  const th = Math.random() * Math.PI * 2;

  gPos[i * 3]     = Math.cos(th) * r;
  gPos[i * 3 + 1] = (Math.random() - 0.5) * 0.06;
  gPos[i * 3 + 2] = Math.sin(th) * r;

  /* 亮度随半径衰减；96% 绿、4% 白（碎光） */
  const f = 1.0 - Math.pow(r / GROUND_R, 0.75);
  const white = Math.random() < 0.04;
  if (white){
    gCol[i * 3]     = 0.80;
    gCol[i * 3 + 1] = 1.00;
    gCol[i * 3 + 2] = 0.88;
  } else {
    const deep = Math.random();
    gCol[i * 3]     = 0.04 + 0.22 * deep;
    gCol[i * 3 + 1] = 0.48 + 0.50 * deep;
    gCol[i * 3 + 2] = 0.16 + 0.26 * deep;
  }
  const bb = 0.42 + f * 1.05;
  gCol[i * 3] *= bb; gCol[i * 3 + 1] *= bb; gCol[i * 3 + 2] *= bb;

  gSize[i] = white ? 0.070 + Math.random() * 0.085 : 0.028 + Math.random() * 0.042;
  gPh[i]   = Math.random();
  gSeed[i] = Math.random();
}

const groundGeo = new THREE.BufferGeometry();
groundGeo.setAttribute('position', new THREE.BufferAttribute(gPos, 3));
groundGeo.setAttribute('aColor',   new THREE.BufferAttribute(gCol, 3));
groundGeo.setAttribute('aSize',    new THREE.BufferAttribute(gSize, 1));
groundGeo.setAttribute('aPhase',   new THREE.BufferAttribute(gPh, 1));
groundGeo.setAttribute('aSeed',    new THREE.BufferAttribute(gSeed, 1));

const groundU = {
  uTime:  { value: 0 },
  uPixel: { value: 1000 },
  uFade:  { value: 1 },
  uIntro: { value: 0 },
  uGroundR:{ value: GROUND_R }
};

const groundMat = new THREE.ShaderMaterial({
  uniforms: groundU,
  transparent: true,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
  vertexShader: /* glsl */`
    attribute vec3  aColor;
    attribute float aSize;
    attribute float aPhase;
    attribute float aSeed;

    uniform float uTime, uPixel, uFade, uIntro, uGroundR;

    varying vec3  vColor;
    varying float vAlpha;

    void main(){
      vec3 p = position;

      // 极轻微的上下起伏，让"雪面"不死板
      p.y += sin(uTime * 0.9 + aPhase * 6.2831) * 0.010;
      // 远处微微抬升：地面上扬到地平线，视觉上更像一片望不到边的原野
      float rr = length(p.xz) / uGroundR;
      p.y += rr * rr * 0.22;

      /* 闪烁：指数别太高。pow(...,6) 会让 90% 的粒子在任意瞬间都是暗的，
         看起来像"稀疏星点"；3.0 左右才像一片在闪的发光地毯 */
      float tw = pow(0.5 + 0.5 * sin(uTime * (0.7 + aSeed * 2.4) + aPhase * 6.2831), 3.0);

      vColor = aColor * (0.85 + tw * 1.65);

      // 边缘渐隐 + 镜头太近时淡出（避免贴脸的大光斑）
      float edge = 1.0 - smoothstep(uGroundR * 0.70, uGroundR * 1.02, length(position.xz));
      vec4 mv = modelViewMatrix * vec4(p, 1.0);
      float near = smoothstep(0.6, 4.5, -mv.z);

      vAlpha = (0.58 + 0.52 * tw) * uFade * uIntro * edge * near;

      gl_Position = projectionMatrix * mv;
      gl_PointSize = clamp(aSize * uPixel / max(-mv.z, 0.001), 0.5, 16.0);
    }
  `,
  fragmentShader: /* glsl */`
    varying vec3  vColor;
    varying float vAlpha;
    void main(){
      vec2 uv = gl_PointCoord - 0.5;
      float d = length(uv);
      if (d > 0.5) discard;
      float glow = pow(1.0 - d * 2.0, 2.2);
      float core = smoothstep(0.30, 0.0, d);
      gl_FragColor = vec4(vColor * (0.55 + 1.7 * core), glow * vAlpha);
    }
  `
});

const groundPoints = new THREE.Points(groundGeo, groundMat);
groundPoints.frustumCulled = false;
groundGroup.add(groundPoints);

/* ---- 地面光池：树根往上打的一片绿光，让"树站在地上"有接触感 ---- */
const poolMesh = new THREE.Mesh(
  new THREE.PlaneGeometry(1, 1),
  new THREE.MeshBasicMaterial({
    map: TEX_POOL, transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending, opacity: 0.55
  })
);
poolMesh.rotation.x = -Math.PI / 2;
poolMesh.position.y = 0.03;
poolMesh.scale.set(15, 15, 1);
groundGroup.add(poolMesh);

/* ---- 银盘的弥散底光 ----
   2.6 万颗粒子撑不出"乳白色底板"，所以额外加一张径向渐变的盘。
   它和银河同倾角（rotation.order='ZYX'：先绕 X 摊平，再绕 Z 倾斜），
   加色混合后正好填在旋臂之间，银河才有"发光气体"的厚度。 */
/* 中性白的径向渐变：借地面的绿色贴图会把整盘染绿，必须单独做一张 */
const TEX_SOFT = radialTex(256, [
  [0.00, 'rgba(255,255,255,0.50)'],
  [0.28, 'rgba(255,255,255,0.22)'],
  [0.62, 'rgba(255,255,255,0.07)'],
  [1.00, 'rgba(255,255,255,0)']
]);

const galGlow = new THREE.Mesh(
  new THREE.PlaneGeometry(1, 1),
  new THREE.MeshBasicMaterial({
    map: TEX_SOFT, color: 0xd8e6ff, transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending, opacity: 0
  })
);
galGlow.rotation.order = 'ZYX';
galGlow.rotation.x = -Math.PI / 2;
galGlow.rotation.z = GAL.tilt;
galGlow.position.y = GAL.Y;
galGlow.scale.set(GAL.R * 2.60, GAL.R * 2.60, 1);

/* ---- 银河的柔光底板（程序化贴图） ----
   6 万颗粒子做得出颗粒感，但做不出参考图那种"连成一片的乳白盘面"：
   粒子一稀，臂间就直接黑掉。所以再画一张盘面贴图垫在粒子下面 ——
   贴图负责弥散光，粒子负责细节（亮星、粉红区、尘埃颗粒）。 */
function buildGalaxyTexture(){
  const S = 1024;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const c = cv.getContext('2d');
  const cx = S / 2, cy = S / 2;
  const Rpx = S * 0.47;                      // 盘半径（像素）
  const R0 = GAL.R * 0.075;

  /* 极坐标 → canvas 像素。canvas 的 +y 与 three 平放后的 +z 同向，
     所以这里直接用 sin 就能和粒子位置对齐，不用再翻转。 */
  const P = (r, ang) => [
    cx + Math.cos(ang) * (r / GAL.R) * Rpx,
    cy + Math.sin(ang) * (r / GAL.R) * Rpx
  ];
  const armOf = (arm, r) => arm * Math.PI + GAL.k * Math.log(r / R0 + 1);

  c.globalCompositeOperation = 'lighter';

  /* ① 核球：米黄白，中心最亮 */
  let g = c.createRadialGradient(cx, cy, 0, cx, cy, Rpx * 0.28);
  g.addColorStop(0.00, 'rgba(255,246,222,0.72)');
  g.addColorStop(0.14, 'rgba(255,236,196,0.40)');
  g.addColorStop(0.34, 'rgba(246,226,190,0.17)');
  g.addColorStop(0.66, 'rgba(228,220,205,0.07)');
  g.addColorStop(1.00, 'rgba(220,215,205,0)');
  c.fillStyle = g;
  c.beginPath(); c.arc(cx, cy, Rpx * 0.28, 0, Math.PI * 2); c.fill();

  /* ② 盘面整体雾：冷蓝白，把旋臂之间的"黑"抬成"深蓝灰" */
  g = c.createRadialGradient(cx, cy, 0, cx, cy, Rpx * 1.02);
  g.addColorStop(0.00, 'rgba(205,220,255,0.48)');
  g.addColorStop(0.35, 'rgba(185,205,245,0.34)');
  g.addColorStop(0.68, 'rgba(150,180,235,0.18)');
  g.addColorStop(0.90, 'rgba(120,150,210,0.03)');
  g.addColorStop(1.00, 'rgba(110,140,200,0)');
  c.fillStyle = g;
  c.beginPath(); c.arc(cx, cy, Rpx * 1.02, 0, Math.PI * 2); c.fill();

  /* ③ 旋臂：沿对数螺旋铺一层层柔光斑。
     单个斑很淡，几百个叠起来才形成"连续的臂带" —— 这正是粒子做不到的。 */
  const gauss = () => (Math.random() + Math.random() + Math.random() + Math.random() - 2) * 1.732;
  const armW  = (r) => 1.10 + 1.05 * Math.pow(r / GAL.R, 0.85);

  /* 暗带的相位区间：这里的斑直接不放。
     暗缝靠"缺光"形成，比事后挖洞自然 —— 挖洞会挖出一圈勾边。 */
  const inDust = (k) => k > 0.62 && k < 1.55;

  for (let i = 0; i < 5200; i++){
    const r = GAL.R * (0.07 + Math.pow(Math.random(), 0.62) * 0.94);
    const arm = Math.random() < 0.5 ? 0 : 1;
    const sig = armW(r) / Math.max(r, 0.9);
    const dk  = gauss() * 0.62;
    if (inDust(Math.abs(dk) / 0.62) && Math.random() < 0.78) continue;

    const ang = armOf(arm, r) + dk * sig;
    const [px, py] = P(r, ang);

    const rad = Rpx * (0.008 + Math.random() * 0.030);
    const a   = 0.080 + Math.random() * 0.140;
    /* 内圈偏暖白，外圈偏蓝 */
    const q = r / GAL.R;
    const rr = Math.round(238 - 40 * q);
    const gg = Math.round(246 - 12 * q);
    const bb = Math.round(225 + 30 * q);

    const sg = c.createRadialGradient(px, py, 0, px, py, rad);
    sg.addColorStop(0, `rgba(${rr},${gg},${bb},${a})`);
    sg.addColorStop(1, `rgba(${rr},${gg},${bb},0)`);
    c.fillStyle = sg;
    c.beginPath(); c.arc(px, py, rad, 0, Math.PI * 2); c.fill();
  }

  /* ⑤ 粉色电离氢区：成团的小红斑 */
  c.globalCompositeOperation = 'lighter';
  for (let n = 0; n < 26; n++){
    const r = GAL.R * (0.26 + Math.random() * 0.64);
    const arm = n % 2;
    const ang = armOf(arm, r) + (Math.random() - 0.5) * 0.12;
    const [px, py] = P(r, ang);
    const rad = Rpx * (0.012 + Math.random() * 0.030);
    const sg = c.createRadialGradient(px, py, 0, px, py, rad);
    sg.addColorStop(0, 'rgba(255,120,150,0.30)');
    sg.addColorStop(1, 'rgba(255,90,130,0)');
    c.fillStyle = sg;
    c.beginPath(); c.arc(px, py, rad, 0, Math.PI * 2); c.fill();
  }

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  return tex;
}

const galDiskTex = buildGalaxyTexture();
const galDisk = new THREE.Mesh(
  new THREE.PlaneGeometry(GAL.R * 2.02, GAL.R * 2.02),
  new THREE.MeshBasicMaterial({
    map: galDiskTex, transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending, opacity: 0, toneMapped: false
  })
);
/* 欧拉顺序 YZX = Ry·Rz·Rx：先绕 X 平放，再绕 Z 倾斜（tilt），
   最后绕世界 Y 自转 —— 和粒子盘的做法完全一致。
   如果顺序写成 ZYX，rotation.z 会去转"世界 Z"轴，盘会被立起来。 */
galDisk.rotation.order = 'YZX';
galDisk.rotation.x = -Math.PI / 2;
galDisk.rotation.z = GAL.tilt;
galDisk.position.y = GAL.Y;
galDisk.renderOrder = -1;         // 垫在所有粒子下面
galDisk.visible = false;
scene.add(galDisk);
scene.add(galGlow);

/* ---- 银心光斑：一小团暖金色，负责"整盘的光都是从中心发出来的" ---- */
const coreGlow = new THREE.Sprite(new THREE.SpriteMaterial({
  map: TEX_SOFT, color: 0xffd49a, transparent: true, depthWrite: false,
  blending: THREE.AdditiveBlending, opacity: 0
}));
coreGlow.position.set(0, GAL.Y, 0);
coreGlow.scale.set(GAL.R * 0.46, GAL.R * 0.46, 1);
scene.add(coreGlow);

/* ---- 树后的雾光：给树一个"背景辉光"，避免主体像贴在黑纸上 ---- */
const hazeMat = new THREE.SpriteMaterial({
  map: TEX_GLOW, color: 0x2fbe74, transparent: true,
  depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.10
});
const haze = new THREE.Sprite(hazeMat);
haze.position.set(0, TREE_H * 0.52, -6.5);
haze.scale.set(13, 10, 1);
scene.add(haze);

/* ==================================================================
   5. 小草丛
   ------------------------------------------------------------------
   每条草叶 = 4 段折线（LineSegments），越往上越向外弯。
   顶点带 aH（0 根部 → 1 梢部），shader 里用它做两件事：
     ① 摆动幅度 ∝ aH²，根不动、梢在飘
     ② 颜色从深绿渐到荧光绿，梢部才发光
   ================================================================== */
const TUFTS  = IS_MOBILE ? 420 : 900;
const BLADES = 4;       // 每丛几条叶子
const SEG    = 4;       // 每条叶子几段

const gLinePos  = [];
const gLineCol  = [];
const gLineH    = [];
const gLineSeed = [];
const gLineTint = [];

function pushBlade(bx, bz, ang, height, lean, tint, seed){
  // 先算出折线各点，再拆成一段段线段（LineSegments 要求两个顶点一组）
  const pts = [];
  for (let s = 0; s <= SEG; s++){
    const f = s / SEG;
    const out = lean * height * f * f;    // 二次曲线：根部直立、梢部外弯
    pts.push([bx + Math.cos(ang) * out, height * f, bz + Math.sin(ang) * out]);
  }
  for (let s = 0; s < SEG; s++){
    const a = pts[s], b = pts[s + 1];
    const fa = s / SEG, fb = (s + 1) / SEG;
    gLinePos.push(a[0], a[1], a[2], b[0], b[1], b[2]);
    gLineH.push(fa, fb);
    gLineSeed.push(seed, seed);
    gLineTint.push(tint, tint);
  }
}

for (let t = 0; t < TUFTS; t++){
  // 只分布在 2.0~15 的环带：太靠镜头会糊脸（一片片大叶子），太远看不见
  const r  = 2.0 + Math.pow(Math.random(), 0.75) * 13.0;
  const th = Math.random() * Math.PI * 2;
  const cx = Math.cos(th) * r;
  const cz = Math.sin(th) * r;
  const scale = 0.55 + Math.random() * 0.7;
  const tint  = Math.random();
  const seed  = Math.random();

  for (let b = 0; b < BLADES; b++){
    // 每片叶子从丛心稍微错开一点，避免所有叶子同一点出发像把扇子
    const bx = cx + (Math.random() - 0.5) * 0.16;
    const bz = cz + (Math.random() - 0.5) * 0.16;
    pushBlade(
      bx, bz,
      Math.random() * Math.PI * 2,
      (0.10 + Math.random() * 0.17) * scale,   // 高度：小装饰，不能盖过地面
      0.22 + Math.random() * 0.68,
      tint, seed
    );
  }
}

const grassGeo = new THREE.BufferGeometry();
grassGeo.setAttribute('position', new THREE.Float32BufferAttribute(gLinePos, 3));
grassGeo.setAttribute('aH',       new THREE.Float32BufferAttribute(gLineH, 1));
grassGeo.setAttribute('aSeed',    new THREE.Float32BufferAttribute(gLineSeed, 1));
grassGeo.setAttribute('aTint',    new THREE.Float32BufferAttribute(gLineTint, 1));

const grassU = {
  uTime:  { value: 0 },
  uFade:  { value: 1 },
  uIntro: { value: 0 }
};

const grassMat = new THREE.ShaderMaterial({
  uniforms: grassU,
  transparent: true,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
  vertexShader: /* glsl */`
    attribute float aH;
    attribute float aSeed;
    attribute float aTint;

    uniform float uTime, uIntro;

    varying vec3  vColor;
    varying float vAlpha;

    void main(){
      vec3 p = position;

      /* 摆动：用 aH² 加权，根部钉死在地上，只有梢部在晃 */
      float sway = sin(uTime * 1.25 + aSeed * 6.2831 + position.x * 0.35) * 0.055;
      p.x += sway * aH * aH;
      p.z += sway * 0.55 * aH * aH;

      vec3 root = vec3(0.01, 0.11, 0.04);                                   // 根部深绿
      vec3 tip  = mix(vec3(0.24, 1.00, 0.42), vec3(0.62, 1.00, 0.55), aTint); // 梢部荧光绿
      vColor = mix(root, tip, pow(aH, 0.85));
      vAlpha = (0.10 + 0.70 * aH) * uIntro;

      gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
    }
  `,
  fragmentShader: /* glsl */`
    varying vec3  vColor;
    varying float vAlpha;
    void main(){
      gl_FragColor = vec4(vColor, vAlpha * 0.46);
    }
  `
});

const grassLines = new THREE.LineSegments(grassGeo, grassMat);
grassLines.frustumCulled = false;
groundGroup.add(grassLines);

/* ==================================================================
   6. 树根雾气：一团贴着地面的淡绿粒子
   ------------------------------------------------------------------
   第二张图的树是"从一片雾里长出来"的，根部如果不糊一层，
   树和地面会像两块分开的东西贴在一起。
   ================================================================== */
const MIST = IS_MOBILE ? 1100 : 2400;
const mPos = new Float32Array(MIST * 3);
const mCol = new Float32Array(MIST * 3);
const mSize = new Float32Array(MIST);
const mPh = new Float32Array(MIST);

for (let i = 0; i < MIST; i++){
  const r  = Math.pow(Math.random(), 0.7) * 3.1;
  const th = Math.random() * Math.PI * 2;
  mPos[i * 3]     = Math.cos(th) * r;
  mPos[i * 3 + 1] = Math.pow(Math.random(), 2.2) * 1.35;   // 越往上越稀
  mPos[i * 3 + 2] = Math.sin(th) * r;

  const b = 0.35 + 0.65 * (1 - r / 3.1);
  mCol[i * 3]     = 0.35 * b;
  mCol[i * 3 + 1] = 1.00 * b;
  mCol[i * 3 + 2] = 0.62 * b;

  mSize[i] = 0.05 + Math.random() * 0.14;
  mPh[i]   = Math.random();
}

const mistGeo = new THREE.BufferGeometry();
mistGeo.setAttribute('position', new THREE.BufferAttribute(mPos, 3));
mistGeo.setAttribute('aColor',   new THREE.BufferAttribute(mCol, 3));
mistGeo.setAttribute('aSize',    new THREE.BufferAttribute(mSize, 1));
mistGeo.setAttribute('aPhase',   new THREE.BufferAttribute(mPh, 1));

const mistU = {
  uTime: { value: 0 },
  uPixel:{ value: 1000 },
  uFade: { value: 1 },
  uIntro:{ value: 0 }
};

const mistMat = new THREE.ShaderMaterial({
  uniforms: mistU,
  transparent: true,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
  vertexShader: /* glsl */`
    attribute vec3  aColor;
    attribute float aSize;
    attribute float aPhase;

    uniform float uTime, uPixel, uFade, uIntro;

    varying vec3  vColor;
    varying float vAlpha;

    void main(){
      vec3 p = position;
      // 缓慢绕着树根打转，像贴地的一层薄雾
      float a = uTime * 0.06 + aPhase * 6.2831;
      float cs = cos(a), sn = sin(a);
      p.xz = mat2(cs, -sn, sn, cs) * p.xz;
      p.y += sin(uTime * 0.5 + aPhase * 6.2831) * 0.06;

      float tw = 0.5 + 0.5 * sin(uTime * (0.5 + aPhase * 1.2) + aPhase * 6.2831);
      vColor = aColor * (0.5 + tw * 0.7);

      vec4 mv = modelViewMatrix * vec4(p, 1.0);
      vAlpha = 0.11 * uFade * uIntro * (0.55 + tw * 0.8);
      gl_Position = projectionMatrix * mv;
      gl_PointSize = clamp(aSize * uPixel / max(-mv.z, 0.001), 1.0, 40.0);
    }
  `,
  fragmentShader: /* glsl */`
    varying vec3  vColor;
    varying float vAlpha;
    void main(){
      vec2 uv = gl_PointCoord - 0.5;
      float d = length(uv);
      if (d > 0.5) discard;
      float glow = pow(1.0 - d * 2.0, 2.0);
      gl_FragColor = vec4(vColor, glow * vAlpha);
    }
  `
});

const mistPoints = new THREE.Points(mistGeo, mistMat);
mistPoints.frustumCulled = false;
treeGroup.add(mistPoints);

/* ==================================================================
   7. 空中飘雪 / 光尘
   ------------------------------------------------------------------
   雪花刻意做成两档尺寸：
     · 远景细雪（约 3/4，极小）—— 负责"整屏都在下"的空气感，量要多；
     · 近景大雪花（约 1/4，明显更大更亮）—— 负责景深。
   只有一档尺寸时，所有点一样大，看上去是"一层白灰"，不像雪。
   ================================================================== */
const SNOW = IS_MOBILE ? 1500 : 3200;
const SNOW_RANGE = 17;
/* 雪只铺在树周围这一圈（±13），不再撒到 ±17：
   撒得越远，落在远处的雪花投影到屏幕只会变成 1px 的灰点，
   数量翻倍也看不出来 —— 收窄范围才是"看起来雪更多"的关键。 */
const SNOW_SPREAD = 13;
const sPos = new Float32Array(SNOW * 3);
const sSize = new Float32Array(SNOW);
const sPh = new Float32Array(SNOW);
const sSeed = new Float32Array(SNOW);

for (let i = 0; i < SNOW; i++){
  sPos[i * 3]     = (Math.random() - 0.5) * SNOW_SPREAD * 2;
  sPos[i * 3 + 1] = Math.random() * SNOW_RANGE;
  sPos[i * 3 + 2] = (Math.random() - 0.5) * SNOW_SPREAD * 2;
  /* 26% 概率生成"近景大雪花"，其余是细雪 —— 尺寸差 3~4 倍，看着才有前后层次 */
  const near = Math.random() < 0.26;
  sSize[i] = near ? (0.085 + Math.random() * 0.065)
                  : (0.018 + Math.random() * 0.034);
  sPh[i]   = Math.random();
  sSeed[i] = Math.random();
}

const snowGeo = new THREE.BufferGeometry();
snowGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3));
snowGeo.setAttribute('aSize',    new THREE.BufferAttribute(sSize, 1));
snowGeo.setAttribute('aPhase',   new THREE.BufferAttribute(sPh, 1));
snowGeo.setAttribute('aSeed',    new THREE.BufferAttribute(sSeed, 1));

const snowU = {
  uTime:  { value: 0 },
  uPixel: { value: 1000 },
  uFade:  { value: 1 },
  uRangeY:{ value: SNOW_RANGE }
};

const snowMat = new THREE.ShaderMaterial({
  uniforms: snowU,
  transparent: true,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
  vertexShader: /* glsl */`
    attribute float aSize;
    attribute float aPhase;
    attribute float aSeed;

    uniform float uTime, uPixel, uFade, uRangeY;

    varying vec3  vColor;
    varying float vAlpha;

    void main(){
      vec3 p = position;

      /* 下落用 mod 循环：位置一直在 [0, rangeY) 里滚，
         不需要在 JS 里逐帧更新 1400 个点 —— 全部在 GPU 上算 */
      p.y = mod(p.y - uTime * (0.22 + aSeed * 0.55), uRangeY);
      p.x += sin(uTime * 0.34 + aPhase * 6.2831) * 0.85;
      p.z += cos(uTime * 0.29 + aPhase * 6.2831) * 0.85;

      float tw = 0.5 + 0.5 * sin(uTime * (1.0 + aSeed * 2.0) + aPhase * 6.2831);

      // 白里透一点绿，和整体色调统一
      vColor = mix(vec3(0.86, 1.00, 0.92), vec3(0.55, 1.00, 0.75), aSeed) * (0.55 + tw * 1.1);

      // 上下边缘淡入淡出，避免"凭空出现/消失"
      float edge = smoothstep(0.0, 1.6, p.y) * (1.0 - smoothstep(uRangeY - 3.0, uRangeY, p.y));

      vec4 mv = modelViewMatrix * vec4(p, 1.0);
      vAlpha = (0.30 + 0.65 * tw) * edge * uFade;
      gl_Position = projectionMatrix * mv;
      /* 上限抬到 14px：近景那批大雪花靠得太近时，10px 会被裁成一个硬边小方块 */
      gl_PointSize = clamp(aSize * uPixel * (0.7 + tw * 0.9) / max(-mv.z, 0.001), 0.5, 14.0);
    }
  `,
  fragmentShader: /* glsl */`
    varying vec3  vColor;
    varying float vAlpha;
    void main(){
      vec2 uv = gl_PointCoord - 0.5;
      float d = length(uv);
      if (d > 0.5) discard;
      float glow = pow(1.0 - d * 2.0, 2.6);
      gl_FragColor = vec4(vColor, glow * vAlpha);
    }
  `
});

const snowPoints = new THREE.Points(snowGeo, snowMat);
snowPoints.frustumCulled = false;
scene.add(snowPoints);

/* ---- 飘浮的小爱心（第一张图里那些），用 Sprite 做，永远正对镜头 ---- */
const hearts = [];
const heartMats = [];
for (let i = 0; i < (IS_MOBILE ? 6 : 10); i++){
  const m = new THREE.SpriteMaterial({
    map: TEX_HEART, color: 0x8dffbe, transparent: true,
    depthWrite: false, blending: THREE.AdditiveBlending,
    opacity: 0.16 + Math.random() * 0.20
  });
  const s = new THREE.Sprite(m);
  const r = 3.4 + Math.random() * 7.0;
  const th = Math.random() * Math.PI * 2;
  s.position.set(Math.cos(th) * r, 1.4 + Math.random() * 6.4, Math.sin(th) * r * 0.6 - 1.5);
  const sc = 0.26 + Math.random() * 0.34;
  s.scale.set(sc, sc, 1);
  s.userData = {
    baseY: s.position.y,
    spd: 0.10 + Math.random() * 0.18,
    ph: Math.random() * 6.2831,
    amp: 0.16 + Math.random() * 0.30,
    sc
  };
  heartMats.push(m);
  hearts.push(s);
  scene.add(s);
}

/* ==================================================================
   8. 顶星
   ================================================================== */
const starSprite = new THREE.Sprite(new THREE.SpriteMaterial({
  map: TEX_STAR, transparent: true, depthWrite: false,
  blending: THREE.AdditiveBlending, opacity: 0
}));
starSprite.position.set(0, TREE_H + 0.32, 0);
starSprite.scale.set(1.85, 1.85, 1);
treeGroup.add(starSprite);

/* 星体外面再套一层大光晕，加色混合下会自然"炸"开 */
const starHalo = new THREE.Sprite(new THREE.SpriteMaterial({
  map: TEX_GLOW, color: 0xffd97a, transparent: true, depthWrite: false,
  blending: THREE.AdditiveBlending, opacity: 0
}));
starHalo.position.set(0, TREE_H + 0.32, 0);
starHalo.scale.set(4.2, 4.2, 1);
treeGroup.add(starHalo);

/* ==================================================================
   9. 相机环绕 / 交互
   ================================================================== */
const cam = {
  yaw: 0,
  /* 俯仰分两层：userPitch 是用户拖出来的，pitch 是每帧算出的"实际值"。
     变形到银河时镜头要自动抬高俯视银盘，但又不能覆盖用户的拖拽，
     所以用 mix(userPitch, autoPitch, 变形权重) 来合。 */
  userPitch: 0.115,
  pitch: 0.115,               // 略微俯视，才能看见地面粒子毯
  cy: 3.62,                   // 视线中心高度（树/银河/照片各不相同）
  distMul: 1,                 // 变形时的镜头距离倍率
  baseDist: 14.2,             // 由视口宽高算出来的"刚好装下整棵树"的距离
  zoom: 1,                    // 用户缩放倍率（滚轮 / 双指）
  dist: 14.2,
  yawTarget: 0,
  gestureYaw: 0,               // 手势横向偏移带来的额外偏航
  autoSpin: 0.055             // 每秒自动转的弧度（不碰屏幕时）
};

/* ---- 按视口算距离 ----
   竖屏手机的横向视野非常窄：同样 44° 垂直视角，横屏能看到 ~70° 宽，
   竖屏只剩 ~23°。如果距离写死，竖屏下树就会顶满整屏、地面完全看不见。
   所以这两个方向分别算一次需要的距离，取大的那个。 */
function fitDistance(){
  const vFov = THREE.MathUtils.degToRad(FOV);
  const wantH = 12.6;   // 竖直方向希望看到的世界高度（树约占 55%，剩下给地面）
  const wantW = 7.6;    // 水平方向希望看到的世界宽度
  const dH = (wantH * 0.5) / Math.tan(vFov * 0.5);
  const hFov = 2 * Math.atan(Math.tan(vFov * 0.5) * camera.aspect);
  const dW = (wantW * 0.5) / Math.tan(hFov * 0.5);
  return Math.max(dH, dW);
}

function updateCamera(){
  const cy = cam.cy;          // 视线中心高度：树/银河/照片各自不同，由 animate 平滑过渡
  const r  = cam.dist;
  camera.position.set(
    Math.sin(cam.yaw) * Math.cos(cam.pitch) * r,
    cy + Math.sin(cam.pitch) * r,
    Math.cos(cam.yaw) * Math.cos(cam.pitch) * r
  );
  camera.lookAt(0, cy * 0.94, 0);
}
cam.baseDist = cam.dist = fitDistance();
updateCamera();

/* ---- 指针：拖拽转视角 + 双指捏合缩放 ---- */
let dragging = false, lastX = 0, lastY = 0;
let downX = 0, downY = 0;          // 用来判断这次是「拖拽」还是「点击」
const pointers = new Map();
let pinchStart = 0, pinchDist0 = 0;

canvas.addEventListener('pointerdown', e => {
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  dragging = true;
  lastX = e.clientX; lastY = e.clientY;
  downX = e.clientX; downY = e.clientY;
  if (pointers.size === 2){
    const [a, b] = [...pointers.values()];
    pinchDist0  = Math.hypot(a.x - b.x, a.y - b.y);
    pinchStart  = cam.zoom;
  }
});

canvas.addEventListener('pointermove', e => {
  if (!pointers.has(e.pointerId)) return;
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

  if (pointers.size === 2){
    // 双指：捏合缩放
    const [a, b] = [...pointers.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    if (pinchDist0 > 10){
      cam.zoom = THREE.MathUtils.clamp(pinchStart * (pinchDist0 / d), 0.62, 1.7);
    }
    return;
  }
  if (!dragging) return;

  const dx = e.clientX - lastX;
  const dy = e.clientY - lastY;
  lastX = e.clientX; lastY = e.clientY;

  cam.yawTarget += dx * 0.0055;
  cam.userPitch = THREE.MathUtils.clamp(cam.userPitch + dy * 0.0022, -0.12, 0.62);
});

function endPointer(e){
  pointers.delete(e.pointerId);
  if (pointers.size === 0){
    dragging = false;
    /* 指头几乎没动 = 一次点击：先看是不是点在环绕照片上 */
    const moved = Math.hypot(e.clientX - downX, e.clientY - downY);
    if (moved < 7 && ringOn > 0.35) pickRing(e.clientX, e.clientY);
  }
}
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener('pointerleave', endPointer);

canvas.addEventListener('wheel', e => {
  e.preventDefault();
  cam.zoom = THREE.MathUtils.clamp(cam.zoom + e.deltaY * 0.0009, 0.62, 1.7);
}, { passive: false });

/* ---- 双击 / 双触：爆散 ↔ 聚合 ---- */
let spreadTarget = 0, spread = 0;
function toggleSpread(){ spreadTarget = spreadTarget > 0.5 ? 0 : 1; }
canvas.addEventListener('dblclick', toggleSpread);
canvas.addEventListener('keydown', e => { if (e.code === 'Space') { e.preventDefault(); toggleSpread(); } });

/* ==================================================================
   10. 时间轴 + 主循环
   ------------------------------------------------------------------
   整个"登场"是分段的，不是一起淡入：
     0.0s  树从根部往上长（2.2s）
     0.3s  地面粒子毯亮起来
     0.9s  草丛冒出来
     1.4s  缠绕光带逐渐显形
     2.3s  顶星点亮
   分段登场才有"被点亮"的过程感；一起淡入就只是"图片加载完了"。
   ================================================================== */
const clock = new THREE.Clock();
let elapsed = 0;

/* 形态权重：gal = 银河程度（驱动粒子变形），
   photo = 照片层的显隐程度（只影响那一层图片，不影响粒子） */
const morphState = { gal: 0, photo: 0 };

/* 把世界坐标尺寸换算成像素：pointSize = size * uPixel / 距离 */
function updatePixelUniform(){
  const h = renderer.domElement.height;
  const px = h / (2 * Math.tan(THREE.MathUtils.degToRad(FOV) * 0.5));
  treeU.uPixel.value = px;
  ribU.uPixel.value = px;
  groundU.uPixel.value = px;
  mistU.uPixel.value = px;
  snowU.uPixel.value = px;
}

function onResize(){
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight, false);
  updatePixelUniform();
  cam.baseDist = fitDistance();      // 横竖屏切换后重新装一次构图
}
window.addEventListener('resize', onResize);
updatePixelUniform();

const easeOutCubic = x => 1 - Math.pow(1 - x, 3);
const easeInOut   = x => x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
/** 0..1 的区间裁切映射：在 [a,b] 时间内从 0 走到 1 */
const ramp = (t, a, b) => THREE.MathUtils.clamp((t - a) / (b - a), 0, 1);

let framesDrawn = 0;
function animate(){
  requestAnimationFrame(animate);
  framesDrawn++;
  if (framesDrawn === 2) document.body.dataset.ready = '1';   // 自检标记

  const dt = Math.min(clock.getDelta(), 0.05);   // 切后台回来时 dt 会很大，裁一下
  elapsed += dt;

  /* ---- 时间轴 ---- */
  const growT   = easeOutCubic(ramp(elapsed, 0.15, 2.35));
  const groundT = easeOutCubic(ramp(elapsed, 0.30, 1.90));
  const grassT  = easeOutCubic(ramp(elapsed, 0.90, 2.20));
  const ribT    = easeInOut(ramp(elapsed, 1.40, 2.90));
  const starT   = easeOutCubic(ramp(elapsed, 2.30, 3.30));

  /* ---- 形态权重：指数逼近 ----
     不是"赋值目标值"，而是每帧向目标靠拢一点 —— 于是切换是一个
     持续 ~1 秒的飞行过程，粒子会明显地"飞过去重组"。 */
  const wantGal = mode === 'galaxy' ? 1 : 0;
  morphState.gal += (wantGal - morphState.gal) * Math.min(1, dt * 1.7);

  /* 照片不再由粒子拼出来：树始终保持树的形状，照片是单独的一层图片。
     所以 morphState.photo 只表示"照片层显不显示"，不进粒子 shader。 */
  morphState.photo += (photoViewT - morphState.photo) * Math.min(1, dt * 3.6);

  const galW = morphState.gal;
  const phoW = morphState.photo;
  /* 只有银河会收起"圣诞树场景"：照片是叠在树后面的一层图，
     地面 / 草 / 光带都该继续留着 */
  const awayT = galW;

  /* ---- 照片放大时，粒子整体"让位" ----
     照片普遍是亮底，而粒子是加色混合：两样东西都满亮度时，绿点会在
     照片上糊成一层白绿雾，既看不清图也看不清树。
     这里把粒子亮度压到约 45%（1 - 0.55）；不清零是因为树必须还看得见 ——
     用户要的层次是「照片在最下、树粒子在最上」，只剩 45% 才叫"飘在前面"。
     同一个 photoDim 同时喂给树粒子 / 银河旋臂光带 / 银盘 / 底光，
     保证从银河直接切到照片时，几层是一起变淡的，不会有一层还亮着。 */
  const photoDim = 1 - phoW * 0.55;

  /* 雪花在银河形态下也收一点：旋臂本来就细，雪太密会盖成噪点 */
  const snowSceneW = 1 - galW * 0.55;

  treeU.uMorph.value    = galW;
  treeU.uPhotoMix.value = 0;                   // 粒子永远是树，不变照片
  /* 银盘自转：角度是累积的，但 shader 里乘了 uMorph，
     所以回到树形态时不会留下偏移 */
  treeU.uGalRot.value  += dt * 0.11;
  /* 光带和银盘用同一个自转角度，旋臂上的亮丝才会跟着盘一起转 */
  ribU.uGalRot.value = treeU.uGalRot.value;
  ribU.uGalW.value   = galW;

  /* 地面 / 草 / 飘带 / 顶星属于"圣诞树场景"，
     变成银河或照片时一起收起来，否则会和主体打架 */
  const sceneT = 1 - awayT;

  treeU.uGrow.value = Math.max(growT, awayT);   // 变形时强制视为"已长成"
  groundU.uIntro.value = groundT * sceneT;
  grassU.uIntro.value  = grassT  * sceneT;
  /* 光带不跟着"圣诞树场景"一起收：它在银河形态下换个身份继续用
     （uGalW 控制形态，alpha 在 shader 里按 uGalW 混合） */
  ribU.uFade.value     = ribT * photoDim;
  mistU.uIntro.value   = groundT * sceneT;
  starSprite.material.opacity = starT * sceneT;
  starHalo.material.opacity   = starT * 0.45 * sceneT;

  /* 加载层等树开始长了再撤，避免"黑屏一闪" */
  if (elapsed > 0.55 && !loaderEl.classList.contains('hide')) loaderEl.classList.add('hide');

  /* ---- 时间 uniform ---- */
  treeU.uTime.value   = elapsed;
  ribU.uTime.value    = elapsed;
  groundU.uTime.value = elapsed;
  mistU.uTime.value   = elapsed;
  snowU.uTime.value   = elapsed;
  grassU.uTime.value  = elapsed;

  /* ---- 爆散：指数逼近，避免线性插值那种"突然停住"的顿感 ---- */
  spread += (spreadTarget - spread) * Math.min(1, dt * 3.4);
  treeU.uSpread.value = spread;
  ribU.uSpread.value  = spread;

  /* ---- 相机 ----
     三种形态的取景差别很大：
       树   ：略微俯视，能看见地面粒子毯
       银河 ：必须抬高俯视 + 拉远，否则银盘会被压成一条线
       照片 ：几乎平视、正对画布
     用"连续 lerp 到目标"的方式过渡，拖动视角时依然由用户说了算。 */
  let tPitch = cam.userPitch;
  /* 银河要"正面看盘"：参考图是俯视 70° 左右的完整螺旋，
     角度不够就会压成一条线，看不出双臂 */
  tPitch += (1.26 - tPitch) * galW;
  cam.pitch += (tPitch - cam.pitch) * Math.min(1, dt * 3.0);

  let tCy = 3.62;
  tCy += (GAL.Y - tCy) * galW;
  cam.cy += (tCy - cam.cy) * Math.min(1, dt * 3.0);

  let tMul = 1;
  tMul += (1.70 - tMul) * galW;
  cam.distMul += (tMul - cam.distMul) * Math.min(1, dt * 2.2);

  if (!dragging && !(HAND.on && HAND.seen)) cam.yawTarget += dt * cam.autoSpin;
  cam.yaw  += (cam.yawTarget - cam.yaw) * Math.min(1, dt * 5.0);
  cam.dist += (cam.baseDist * cam.zoom * cam.distMul - cam.dist) * Math.min(1, dt * 6.0);
  updateCamera();

  /* ---- 照片 billboard 的相机基向量 ----
     每帧从相机世界矩阵里取 right / up / forward，
     shader 用它把 (u,v) 铺成一张永远正对镜头的画布。 */
  camera.updateMatrixWorld();
  const ce = camera.matrixWorld.elements;
  treeU.uCamRight.value.set(ce[0], ce[1], ce[2]).normalize();
  treeU.uCamUp.value.set(ce[4], ce[5], ce[6]).normalize();
  treeU.uCamFwd.value.set(ce[8], ce[9], ce[10]).normalize();

  /* ---- 顶星呼吸 ---- */
  const pulse = 0.92 + Math.sin(elapsed * 1.9) * 0.08;
  starSprite.scale.set(1.85 * pulse, 1.85 * pulse, 1);
  starHalo.scale.set((4.2 + Math.sin(elapsed * 1.4) * 0.6) * starT, (4.2 + Math.sin(elapsed * 1.4) * 0.6) * starT, 1);

  /* 照片形态下把飘雪压掉：否则一张静态照片上全是飘动的白点 */
  snowU.uFade.value = (1 - phoW * 0.95) * snowSceneW;

  /* 树 / 银河粒子：随照片层一起变淡（见上方 photoDim 的说明）。
     只压亮度、不动 renderOrder —— 树依然画在照片之上，层次不变。 */
  treeU.uFade.value = photoDim;

  /* ---- 照片层：一整张真实图片，摆在树的后面 ---- */
  if (photoPlane){
    photoPlane.visible = phoW > 0.008;
    if (photoPlane.visible){
      layoutPhotoPlane();
      photoPlane.material.opacity = phoW;
    }
  }

  /* 右手的横移 → 照片绕自身竖轴转一个角度（右手控制，和左手转场景分开） */
  photoYaw += (photoYawT - photoYaw) * Math.min(1, dt * 5.0);

  /* ---- 环绕相册 ---- */
  ringOn += (ringOnT - ringOn) * Math.min(1, dt * 4.2);
  photoRing.visible = ringOn > 0.01;
  if (photoRing.visible){
    ringYaw += dt * 0.16;
    photoRing.rotation.y = ringYaw;
    for (let i = 0; i < ringPics.length; i++){
      const m = ringPics[i].mesh;
      m.visible = ringOn > 0.02;
      m.material.opacity = ringOn * 0.92;
      /* 每张正面朝观众：先抵消父级的 yaw，再乘相机的朝向。
         直接 copy(camera.quaternion) 会被 parent 旋转再叠一次，
         照片转到侧面就被压成一条线。 */
      m.quaternion.copy(photoRing.quaternion).invert().multiply(camera.quaternion);
    }
  }

  /* ---- 银河底板 / 底光 / 树后雾光：都跟着形态权重走 ---- */
  /* 底板贴图负责"连成一片"的盘面，粒子负责细节。
     它要跟粒子盘同一个自转角，否则两套旋臂会错位成四臂。 */
  galDisk.visible = galW > 0.008;
  galDisk.material.opacity = galW * photoDim;
  galDisk.rotation.y = -treeU.uGalRot.value;

  /* 底光盘只是"填缝"，压得太亮会把尘埃带和旋臂对比全糊平 */
  galGlow.material.opacity = galW * 0.30 * photoDim;
  haze.material.opacity = 0.10 * sceneT * photoDim;
  coreGlow.material.opacity = galW * 0.20 * photoDim;

  /* ---- 地面光池随爆散轻微变亮（树散开时光洒到地上） ---- */
  poolMesh.material.opacity = 0.26 * groundT * (1 + spread * 0.5) * sceneT;

  /* ---- 爱心慢飘 ---- */
  for (let i = 0; i < hearts.length; i++){
    const s = hearts[i], d = s.userData;
    s.position.y = d.baseY + Math.sin(elapsed * d.spd + d.ph) * d.amp + (elapsed * 0.05) % 4;
    s.position.x += Math.sin(elapsed * 0.22 + d.ph) * 0.0016;
    s.material.opacity = (0.16 + 0.16 * (0.5 + 0.5 * Math.sin(elapsed * 0.7 + d.ph))) * starT * sceneT;
    // 飘太高就回到底部重新来一遍
    if (s.position.y > d.baseY + 4.0) {
      s.position.y = d.baseY;
      s.userData.baseY = Math.max(1.2, d.baseY - 3.6);
    }
  }

  /* ---- 8 秒后把左上角提示淡掉，把画面还给树 ---- */
  if (elapsed > 8 && !hudEl.classList.contains('dim')) hudEl.classList.add('dim');

  renderer.render(scene, camera);
}

/* 首帧前先渲染一次，避免加载层撤掉时出现空白帧 */
renderer.render(scene, camera);

/* ==================================================================
   10b. DOM 引用 / 提示条
   ------------------------------------------------------------------
   mode 是"当前形态"的唯一真相：tree / galaxy / photo。
   ================================================================== */
const dockEl   = document.getElementById('dock');
const toastEl  = document.getElementById('toast');
const legendEl = document.getElementById('legend');
const fileInput     = document.getElementById('file');
const btnNextPhoto  = document.getElementById('btnNextPhoto');
const btnRing       = document.getElementById('btnRing');
const btnBack       = document.getElementById('btnBack');
const modeBtns = Array.from(document.querySelectorAll('.dock [data-mode]'));

let mode = 'tree';

/* 提示条：同一时间只留一条，新的顶掉旧的 */
let toastTimer = 0;
function toast(msg, ms){
  toastEl.textContent = msg;
  toastEl.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('on'), ms || 2200);
}

/* ==================================================================
   11. 照片采样
   ------------------------------------------------------------------
   以前这里会把图片降采样成粒子目标，让"树飞过去拼成照片"。
   现在不做这件事了：粒子始终保持树的形状，照片是单独的一层真实图片
   （见下面的 11b）。所以这段采样代码整块停用，省掉一次 getImageData。
   ================================================================== */

function loadImageEl(src){
  return new Promise((resolve, reject) => {
    const im = new Image();
    im.onload  = () => resolve(im);
    im.onerror = () => reject(new Error('图片加载失败'));
    im.src = src;
  });
}

/* ==================================================================
   11b. 照片层 + 图库 + 环绕
   ------------------------------------------------------------------
   照片就是一张真实图片，贴在相机正前方、比树更远的位置上。
   树粒子不参与拼图（始终是树的形状），靠 renderOrder 画在照片上面，
   于是观感是"绿色粒子飘在一张照片前面"。
   ================================================================== */

/* ---------- 图库 ---------- */
const photoLibrary = [];          // [{ canvas, aspect }]
const MAX_PHOTOS  = 12;           // 每张约 1800px，再多显存会有点吃紧
let photoEntry = null;            // 当前正在展示的那张

/** 文件 → 缩到 1800px 内的 canvas（只缩一次，之后切图都不用再解码大图） */
function fileToCanvas(file){
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const im  = new Image();
    im.onload = () => {
      const iw = im.naturalWidth, ih = im.naturalHeight;
      const k  = Math.min(1, 1800 / Math.max(iw, ih));
      const cv = document.createElement('canvas');
      cv.width  = Math.max(2, Math.round(iw * k));
      cv.height = Math.max(2, Math.round(ih * k));
      cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height);
      URL.revokeObjectURL(url);
      resolve(cv);
    };
    im.onerror = () => { URL.revokeObjectURL(url); reject(new Error('decode failed')); };
    im.src = url;
  });
}

/* ---------- 真实图像层 ---------- */
let photoPlane = null;
let photoTexture = null;

/* 照片层的显隐权重 / 旋转角。
   photoViewT 是目标（0=不显示，1=显示），photoView 在 animate 里平滑逼近。
   photoYaw 是"右手左右移动"给的旋转角，限制在 ±0.62 弧度，
   再多照片就侧成一条线，什么也看不见了。 */
let photoViewT = 0;
let photoYaw = 0, photoYawT = 0;
const PHOTO_YAW_MAX = 0.62;

/** 把照片摆到相机正前方、比树更远的地方，并按画面比例定尺寸 */
function layoutPhotoPlane(){
  if (!photoPlane) return;

  /* 距离比相机到树稍远一点：树在原点，照片在更远处，
     于是"树粒子在前、照片在后"的层次是真实的透视顺序，
     而不是只靠 renderOrder 硬压。 */
  const dist = cam.dist + 3.0;
  const dir  = new THREE.Vector3();
  camera.getWorldDirection(dir);
  photoPlane.position.copy(camera.position).addScaledVector(dir, dist);

  /* 尺寸按"占画面多少"算，不写死世界单位：
     换窗口比例、换相机距离，照片都刚好装得下。 */
  const visH = 2 * dist * Math.tan(THREE.MathUtils.degToRad(FOV) / 2);
  const visW = visH * (canvas.width / Math.max(1, canvas.height));

  const asp = photoPlane.userData.aspect || 1;
  let ph = visH * 0.80;
  let pw = ph * asp;
  const maxW = visW * 0.86;
  if (pw > maxW){ pw = maxW; ph = pw / asp; }
  photoPlane.scale.set(pw, ph, 1);

  /* 先正对镜头，再绕自身竖轴转。不做世界朝向的原因：
     相机一转照片就得跟着正对，否则从侧面看过去只剩一条边。 */
  photoPlane.quaternion.copy(camera.quaternion);
  photoPlane.rotateY(photoYaw);
}

function disposePhotoPlane(){
  if (photoPlane){
    scene.remove(photoPlane);
    photoPlane.geometry.dispose();
    photoPlane.material.dispose();
    photoPlane = null;
  }
  if (photoTexture){
    photoTexture.dispose();
    photoTexture = null;
  }
}

/** 圆角 + 细描边：让照片在深色画面里有个"作品卡"的边界 */
function makeRoundTexture(cv){
  const MAX_SIDE = 2048;
  const k  = Math.min(1, MAX_SIDE / Math.max(cv.width, cv.height));
  const cw = Math.max(2, Math.round(cv.width  * k));
  const ch = Math.max(2, Math.round(cv.height * k));

  const p = document.createElement('canvas');
  p.width = cw; p.height = ch;
  const x = p.getContext('2d');
  const rad = Math.min(cw, ch) * 0.026;

  const roundRect = (c, rx, ry, w, h, r) => {
    c.beginPath();
    c.moveTo(rx + r, ry);
    c.arcTo(rx + w, ry,     rx + w, ry + h, r);
    c.arcTo(rx + w, ry + h, rx,     ry + h, r);
    c.arcTo(rx,     ry + h, rx,     ry,     r);
    c.arcTo(rx,     ry,     rx + w, ry,     r);
    c.closePath();
  };

  x.save();
  roundRect(x, 0, 0, cw, ch, rad);
  x.clip();
  x.drawImage(cv, 0, 0, cw, ch);
  x.restore();

  const lw = Math.max(1.5, cw * 0.0016);
  x.strokeStyle = 'rgba(200,255,225,0.42)';
  x.lineWidth = lw;
  roundRect(x, lw / 2, lw / 2, cw - lw, ch - lw, rad);
  x.stroke();

  const tex = new THREE.CanvasTexture(p);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return tex;
}

function buildPhotoPlane(entry){
  disposePhotoPlane();
  photoTexture = makeRoundTexture(entry.canvas);
  const asp = entry.canvas.width / Math.max(1, entry.canvas.height);

  photoPlane = new THREE.Mesh(
    /* 1×1 的板子，实际尺寸每帧由 layoutPhotoPlane() 按画面比例算 */
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({
      map: photoTexture, transparent: true, opacity: 0,
      depthWrite: false, depthTest: true,
      side: THREE.DoubleSide,
      toneMapped: false,         // 别让色彩管理把原图压灰
      /* 照片整体压暗一档：树粒子是加色混合，落在亮底上会被直接推成白色。
         把底压暗到 0.62，绿色叠上去还能保住色相，看起来像"粒子在照片上发光"。 */
      color: new THREE.Color(0.48, 0.48, 0.48)
    })
  );
  photoPlane.frustumCulled = false;
  /* 层级：环绕小图(1) < 放大的照片(2) < 圣诞树粒子(3)。
     三者都不写深度，靠 renderOrder 定先后 —— 树永远在照片上面。 */
  photoPlane.renderOrder = 2;
  photoPlane.visible = false;
  photoPlane.userData.aspect = asp;
  scene.add(photoPlane);
}

/** 把图库里的某一条设为当前照片（只换图片层，不碰粒子） */
function selectPhoto(entry){
  photoEntry = entry;
  /* 默认不是"从环绕点进来"的。pickRing 会在调用之后把它改回 true，
     所以上传 / 换一张进来的照片，「缩小」是回圣诞树而不是回环绕。 */
  cameFromRing = false;
  buildPhotoPlane(entry);
}

/* ---------- 上传 ---------- */
fileInput.addEventListener('change', async () => {
  const files = Array.from(fileInput.files || []);
  fileInput.value = '';                     // 允许再次选同一张
  if (!files.length) return;

  let added = 0, failed = 0;
  for (const f of files){
    if (photoLibrary.length >= MAX_PHOTOS){ failed++; continue; }
    try {
      const cv = await fileToCanvas(f);
      photoLibrary.push({ canvas: cv });
      added++;
    } catch (err){ failed++; }
  }

  if (!added){
    toast('这些图打不开，换几张试试');
    return;
  }

  /* 刚上传的这张直接展示（第一批第一张），同时把环绕铺好 ——
     照片是盖在环绕上面的，收起来就能看到那一圈图 */
  selectPhoto(photoLibrary[photoLibrary.length - added]);
  setMode('photo');
  setRing(true);
  updatePhotoBtns();

  if (added > 1) toast(`已加入图库 ${added} 张，点「换一张」切换`, 3200);
  if (failed)    toast(`有 ${failed} 张没读进来（超过 ${MAX_PHOTOS} 张或格式不支持）`, 3200);
});

/* 也支持 ?photo=xxx.jpg 直接预载一张（方便分享时带默认图） */
async function loadPhotoFromURL(url){
  try {
    const im = await loadImageEl(url);
    const cv = document.createElement('canvas');
    cv.width = im.naturalWidth || im.width;
    cv.height = im.naturalHeight || im.height;
    cv.getContext('2d').drawImage(im, 0, 0);
    photoLibrary.push({ canvas: cv });
    selectPhoto(photoLibrary[0]);
    updatePhotoBtns();
    return true;
  } catch (err){
    return false;
  }
}

/* ---------- 图库按钮：换一张 / 环绕 ---------- */
let photoIdx = -1;

/* ---------- 形态切换：树 / 银河 / 照片 ---------- */
function setMode(next, opts){
  opts = opts || {};

  /* 切到照片但还没选过图：直接弹文件选择框，选完自动进入照片形态 */
  if (next === 'photo' && !photoEntry){
    if (!opts.silent) fileInput.click();
    return;
  }

  const changed = mode !== next;
  mode = next;
  modeBtns.forEach(b => b.classList.toggle('on', b.dataset.mode === next));

  /* 照片形态 = 在树的后面铺一张图，粒子始终保持树的形状。
     所以这里只控制照片层的显隐，不动相机、不动粒子。 */
  photoViewT = (next === 'photo') ? 1 : 0;

  /* 「换一张 / 缩小」只在照片形态出现；「环绕」有图就能用 */
  if (btnNextPhoto) btnNextPhoto.style.display = (next === 'photo' && photoLibrary.length > 1) ? '' : 'none';
  if (btnBack)      btnBack.style.display      = (next === 'photo') ? '' : 'none';
  if (btnRing)      btnRing.style.display      = (photoLibrary.length > 0) ? '' : 'none';

  if (changed && !opts.silent){
    if (next === 'galaxy') toast('变成银河系：粒子正在重组');
    else if (next === 'photo') toast('照片展开在树后面');
    else toast('收成一棵圣诞树');
  }
}

modeBtns.forEach(b => b.addEventListener('click', () => setMode(b.dataset.mode)));
if (btnNextPhoto) btnNextPhoto.addEventListener('click', nextPhoto);
if (btnBack)      btnBack.addEventListener('click', shrinkPhoto);
if (btnRing)      btnRing.addEventListener('click', () => setRing(ringOnT < 0.5));

/* ==================================================================
   10c. 工具栏隐藏 / 唤回
   ------------------------------------------------------------------
   看效果时底部那一条按钮很挡视线。隐藏做两件事：
     · body 加 .ui-hidden，CSS 负责把 dock / 图例 / 左上提示一起淡出
       （只是 opacity + pointer-events，不 display:none —— 保留过渡动画，
         而且元素还在，布局不会跳）；
     · 底部留一根极细的把手 #dockPeek，鼠标移过去才显形，点它回来。
   H 键是键盘用户的入口，两种方式共用一个 setUiHidden。
   ================================================================== */
const dockHideBtn = document.getElementById('btnDockHide');
const dockPeekEl  = document.getElementById('dockPeek');
let uiHidden = false;

function setUiHidden(v){
  uiHidden = !!v;
  document.body.classList.toggle('ui-hidden', uiHidden);
  /* 按钮点完会保留焦点，此时按空格/回车会被浏览器当成"再次点击"，
     表现成"刚隐藏又弹回来"，所以主动失焦。 */
  if (dockHideBtn) dockHideBtn.blur();
}
function toggleUi(){ setUiHidden(!uiHidden); }

if (dockHideBtn) dockHideBtn.addEventListener('click', () => setUiHidden(true));
if (dockPeekEl)  dockPeekEl.addEventListener('click', () => setUiHidden(false));

/* 键盘快捷键：T / G / P / H */
window.addEventListener('keydown', e => {
  if (e.repeat) return;
  const k = e.key.toLowerCase();
  if (k === 'g') setMode('galaxy');
  else if (k === 't') setMode('tree');
  else if (k === 'p') setMode('photo');
  else if (k === 'h') toggleUi();
});

function updatePhotoBtns(){
  const n = photoLibrary.length;
  if (btnNextPhoto){
    btnNextPhoto.style.display = (n > 1) ? '' : 'none';
    btnNextPhoto.textContent = n > 1 ? `换一张 (${n})` : '换一张';
  }
  if (btnRing){
    btnRing.style.display = (n > 0) ? '' : 'none';
  }
}

function nextPhoto(){
  if (!photoLibrary.length) return;
  if (photoLibrary.length === 1){
    toast('图库里只有这一张，再上传几张就能切换了');
    return;
  }
  /* 从「当前正在显示的那张」往后数，而不是用一个独立计数器：
     用户在环绕里点过某张之后，计数器会和实际显示的图对不上。 */
  const cur = photoLibrary.indexOf(photoEntry);
  photoIdx = (cur + 1) % photoLibrary.length;
  selectPhoto(photoLibrary[photoIdx]);
  if (mode !== 'photo') setMode('photo');
  else updatePhotoBtns();
  toast(`第 ${photoIdx + 1} / ${photoLibrary.length} 张`);
}

/* 放大 → 缩小：收起照片层，回到环绕（有图的时候） */
let cameFromRing = false;

function shrinkPhoto(){
  if (mode !== 'photo') return;
  setMode('tree', { silent: true });
  if (photoLibrary.length) setRing(true);
  toast(photoLibrary.length ? '收回环绕，点哪张再放大' : '收成一棵圣诞树');
}

/* ---- 左手捏合：随机挑一张放大；松开：回到环绕 ---- */
function openRandomPhoto(){
  if (!photoLibrary.length){
    toast('还没有照片：先点底部的「照片」上传几张', 3600);
    return;
  }
  const pick = photoLibrary[Math.floor(Math.random() * photoLibrary.length)];
  selectPhoto(pick);
  setRing(true);                       // 照片后面留着环绕，松手就露出来
  setMode('photo', { silent: true });
  cameFromRing = true;                 // 松手要能退回环绕
  photoYawT = 0;
  toast('捏住看照片，松手回到环绕', 2400);
}

function closePhotoToRing(){
  if (mode !== 'photo') return;
  setMode('tree', { silent: true });
  if (photoLibrary.length) setRing(true);
}

/* ---------- 环绕展示：照片绕着树排一圈，点哪张换哪张 ---------- */
const photoRing = new THREE.Group();
photoRing.position.set(0, TREE_H * 0.46, 0);
photoRing.visible = false;
scene.add(photoRing);

let ringOn = 0, ringOnT = 0, ringYaw = 0;
let ringPics = [];

function disposeRing(){
  for (const it of ringPics){
    photoRing.remove(it.mesh);
    if (it.mesh.material.map) it.mesh.material.map.dispose();
    it.mesh.material.dispose();
    it.mesh.geometry.dispose();
  }
  ringPics = [];
}

function rebuildRing(){
  disposeRing();
  const n = photoLibrary.length;
  if (!n) return;

  /* 半径随张数增长：张数少时挤在小圈会互相压住，多了又穿树 */
  const R = Math.max(5.6, Math.min(7.4, n * 0.78));
  const base = 2.05;

  photoLibrary.forEach((entry, i) => {
    const asp = entry.canvas.width / Math.max(1, entry.canvas.height);
    const w = asp >= 1 ? base * Math.min(asp, 1.62) : base;
    const h = asp >= 1 ? base / Math.min(asp, 1.62) : base / Math.max(0.62, asp);

    const tex = new THREE.CanvasTexture(entry.canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;

    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({
        map: tex, transparent: true, opacity: 0,
        side: THREE.DoubleSide, depthWrite: false, toneMapped: false
      })
    );
    /* 渲染层级：环绕小图在最底（1），放大的照片在它之上（2），
       圣诞树粒子在最上（3）。三者都不写深度，所以靠 renderOrder 定先后。 */
    mesh.renderOrder = 1;

    const a = (i / n) * Math.PI * 2;
    mesh.position.set(Math.cos(a) * R, Math.sin(i * 1.7) * 0.20, Math.sin(a) * R);
    mesh.userData = { entry, ang: a, rad: R };
    mesh.visible = false;
    photoRing.add(mesh);
    ringPics.push({ mesh, entry });
  });
}

function setRing(on){
  if (on && !photoLibrary.length){
    toast('先上传照片再开环绕');
    return;
  }
  if (on) rebuildRing();
  ringOnT = on ? 1 : 0;
  if (btnRing) btnRing.classList.toggle('active', !!on);
}

const ringRay = new THREE.Raycaster();
const ringNdc = new THREE.Vector2();

/** 点中环上哪张 → 换成哪张 */
function pickRing(clientX, clientY){
  if (!photoRing.visible || !ringPics.length) return false;
  ringNdc.x =  (clientX / innerWidth)  * 2 - 1;
  ringNdc.y = -(clientY / innerHeight) * 2 + 1;
  ringRay.setFromCamera(ringNdc, camera);
  const hits = ringRay.intersectObjects(ringPics.map(p => p.mesh), false);
  if (!hits.length) return false;

  const entry = hits[0].object.userData.entry;
  const idx = photoLibrary.indexOf(entry);
  if (idx >= 0) photoIdx = idx;
  selectPhoto(entry);
  cameFromRing = true;     // 记一下：放大是从环绕进去的，「缩小」才能退回去
  setMode('photo');
  photoYawT = 0;
  toast('已展开这张；点「缩小」或松手回去');
  return true;
}

/* ==================================================================
   12. 摄像头手势（MediaPipe HandLandmarker，本地模型，不联网）
   ------------------------------------------------------------------
   模型和 wasm 都在 vendor/ 下，所以断网也能用。
   注意：浏览器只在「安全上下文」里开摄像头 ——
     · file:// 直开：不行（用户看到的会是本机文件路径，没有 origin）
     · http://localhost / https：可以
   所以手势必须通过 start.bat 起本地服务后再开，别的功能不受影响。
   ================================================================== */
/* 手势分工（左手管形态和场景，右手管粒子和照片）：
     左手 张开 → 银河系        握拳 → 圣诞树
          左右移 → 转树 / 转银河   捏合 → 看照片（随机一张），松开 → 回环绕
     右手 张开 → 粒子扩散       握拳 → 收回原样
          左右移 → 转照片
   MediaPipe 的 handedness 是「假设输入画面已经镜像」来判断的，
   而 getUserMedia 的原始流并没有镜像（页面只用 CSS 翻转预览），
   所以默认把左右对调一次。地址栏加 ?swap=0 可以关掉这个对调。 */
const HAND = {
  on: false, ready: false, seen: false,
  left: null, right: null,        // 最近一帧的两只手：{cls,x,y,palm}
  leftX: null, rightX: null,      // 上一帧的横坐标（算位移，做增量旋转）
  swap: !/[?&]swap=0/.test(location.search),
  label: '未开启',
  pinch: false, pinchN: 0,        // 捏合状态 + 防抖计数
  galN: 0, treeN: 0, lastMode: 0, // 左手形态的防抖和冷却
  nHands: 0
};

const camVideo   = document.getElementById('cam');
const camPanel   = document.getElementById('camPanel');
const camOverlay = document.getElementById('camOverlay');
const camCtx     = camOverlay.getContext('2d');
const camLabel   = document.getElementById('camLabel');
const btnGesture = document.getElementById('btnGesture');

let landmarker = null;

const CONNECTIONS = [
  [0,1],[1,2],[2,3],[3,4],
  [0,5],[5,6],[6,7],[7,8],
  [5,9],[9,10],[10,11],[11,12],
  [9,13],[13,14],[14,15],[15,16],
  [13,17],[17,18],[18,19],[19,20],[0,17]
];
const d3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z || 0) - (b.z || 0));

/* ---- 手势运行时：两种打开方式走两条完全不同的加载路径 ---------------
   localhost / http：动态 import + 直接读 vendor/ 下的文件。快，也不占内存。
   file:// 双击    ：浏览器禁止 fetch / import 本地文件（CORS，origin 是 null），
                     所以库改用普通 <script>，wasm 和模型用 base64 内联再塞进
                     blob / buffer。这样双击 index.html 点手势也能直接跑起来。 */
const _scriptCache = {};
function loadScriptOnce(src){
  if (_scriptCache[src]) return _scriptCache[src];
  _scriptCache[src] = new Promise((resolve, reject) => {
    const el = document.createElement('script');
    el.src = src;
    el.onload  = () => resolve();
    el.onerror = () => reject(new Error('加载失败：' + src));
    document.head.appendChild(el);
  });
  return _scriptCache[src];
}

/** base64 → 字节。atob 一次解完再逐字节搬，比循环拼字符串快一个量级 */
function b64ToBytes(b64){
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function loadHandRuntime(){
  /* 动态 import 的相对路径是相对「这个脚本」而不是页面，
     app.js 在 js/ 下，写 './vendor' 会被解析成 js/vendor 而 404，
     所以这里统一用页面地址拼绝对 URL。 */
  const base = location.href.replace(/[^/]*$/, '');

  if (location.protocol !== 'file:'){
    const vision  = await import(base + 'vendor/vision_bundle.mjs');
    const fileset = await vision.FilesetResolver.forVisionTasks(base + 'vendor/wasm');
    return {
      vision,
      fileset,
      model: () => ({ modelAssetPath: base + 'vendor/hand_landmarker.task' })
    };
  }

  await loadScriptOnce('vendor/vision_bundle.iife.js');
  /* 先自己把 wasm 的胶水脚本载进来，让 window.ModuleFactory 就位。
     MediaPipe 内部载它时会给 <script> 加 crossOrigin，file:// 下
     带 crossOrigin 的本地脚本一样被 CORS 拦，所以这条路必须自己走。 */
  await loadScriptOnce('vendor/wasm/vision_wasm_internal.js');
  await loadScriptOnce('vendor/gesture-assets.js');

  const wasmUrl = URL.createObjectURL(
    new Blob([b64ToBytes(window.__MP_ASSETS.wasm)], { type: 'application/wasm' })
  );
  return {
    vision: window.MPVision,
    /* wasmLoaderPath 传 null：跳过它内部的脚本加载（上面已经加载好了） */
    fileset: { wasmLoaderPath: null, wasmBinaryPath: wasmUrl },
    /* 模型走 buffer。每次调用都重新解码：GPU 失败重试 CPU 时要一份新字节 */
    model: () => ({ modelAssetBuffer: b64ToBytes(window.__MP_ASSETS.model) })
  };
}

async function startGesture(){
  if (HAND.on) { stopGesture(); return; }

  /* 摄像头只有「安全上下文」才开放。file:// 在 Chrome 里算安全上下文，
     所以双击打开也能用；真正不行的是局域网 http（比如 192.168.x.x）。 */
  if (!window.isSecureContext || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia){
    toast('这个地址浏览器不给开摄像头：请双击 index.html，或用 localhost 打开', 5600);
    return;
  }

  camPanel.classList.add('on');
  camLabel.textContent = '正在启动摄像头…';
  btnGesture.classList.add('active');
  btnGesture.textContent = '关闭手势';

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { width: 640, height: 480, facingMode: 'user' }, audio: false
    });
    camVideo.srcObject = stream;
    await camVideo.play();

    camLabel.textContent = '正在加载手势模型…';
    const rt = await loadHandRuntime();

    const make = (delegate) => rt.vision.HandLandmarker.createFromOptions(rt.fileset, {
      baseOptions: Object.assign({ delegate }, rt.model()),
      runningMode: 'VIDEO',
      numHands: 2,             // 左手管形态、右手管扩散，必须同时认两只
      minHandDetectionConfidence: 0.55,
      minHandPresenceConfidence: 0.5,
      minTrackingConfidence: 0.5
    });
    /* 优先 GPU（省电、帧率高），失败退回 CPU（兼容性最好） */
    try { landmarker = await make('GPU'); }
    catch (err){ landmarker = await make('CPU'); }

    HAND.on = true; HAND.ready = true;
    camLabel.textContent = '把手放进画面';
    legendEl.classList.add('on');
    toast('手势已开启：左手张开→银河 / 握拳→树 / 捏住→照片，右手张开→扩散 / 握拳→收回', 5200);
  } catch (err){
    console.warn(err);
    stopGesture();
    let msg;
    if (err && err.name === 'NotAllowedError'){
      /* file:// 页面有的机器不给弹权限气泡，地址栏也没有摄像头图标，
         这种情况只能退回本地服务器打开 */
      msg = location.protocol === 'file:'
        ? '摄像头没被允许：点地址栏右侧的摄像头图标允许；没有图标就双击 start.bat 打开'
        : '摄像头权限被拒绝：点地址栏左边的图标允许摄像头';
    } else if (err && (err.name === 'NotFoundError' || err.name === 'OverconstrainedError')){
      msg = '没找到可用的摄像头';
    } else {
      msg = '手势启动失败：' + ((err && err.message) || '模型加载失败');
    }
    camLabel.textContent = msg;
    toast(msg, 4600);
  }
}

function stopGesture(){
  HAND.on = false; HAND.ready = false; HAND.seen = false;
  HAND.left = HAND.right = null;
  HAND.leftX = HAND.rightX = null;
  HAND.pinch = false; HAND.pinchN = 0;
  HAND.galN = HAND.treeN = 0; HAND.nHands = 0;
  HAND.label = '未开启';
  camPanel.classList.remove('on');
  legendEl.classList.remove('on');
  btnGesture.classList.remove('active');
  btnGesture.textContent = '开启手势';
  if (camVideo.srcObject){
    camVideo.srcObject.getTracks().forEach(t => t.stop());
    camVideo.srcObject = null;
  }
  camCtx.clearRect(0, 0, camOverlay.width, camOverlay.height);
}

btnGesture.addEventListener('click', startGesture);

/* 单手 → 语义分类：pinch / open / fist / point / other
   手指算"伸开"用"指尖离手腕 > 近节指骨离手腕"，比看 y 坐标稳，
   手斜着放、手掌旋转都不会误判。 */
function classifyHand(lm){
  const wrist = lm[0];
  const palm  = Math.max(0.02, d3(wrist, lm[9]));
  const ext   = (tip, pip) => d3(lm[tip], wrist) > d3(lm[pip], wrist) * 1.16;
  const f = [ext(8, 6), ext(12, 10), ext(16, 14), ext(20, 18)];
  const n = f.reduce((acc, v) => acc + (v ? 1 : 0), 0);

  /* 捏合：拇指尖和食指尖贴在一起，同时后三指收着。
     只看"两点距离近"会把握拳判成捏合（握拳时拇指本来就贴着食指），
     所以必须再加"食指确实伸出来了一点"这个条件。 */
  const pinchD   = d3(lm[4], lm[8]) / palm;
  const indexOut = d3(lm[8], wrist) > d3(lm[6], wrist) * 1.05;
  const folded   = !f[1] && !f[2] && !f[3];

  let cls = 'other';
  if (indexOut && folded && pinchD < 0.58) cls = 'pinch';
  else if (n >= 4) cls = 'open';
  else if (n === 0) cls = 'fist';
  else if (indexOut && folded) cls = 'point';

  return { cls, x: lm[9].x, y: lm[9].y, palm };
}

/* 把两只手的状态翻译成动作。手不在画面里时对应项传 null。 */
function applyHands(now){
  const L = HAND.left, R = HAND.right;

  /* ---------- 左手捏合：按住看照片，松开回环绕 ----------
     捏合/松开都要求连续 4 帧：手从张开收拢的过程中拇指和食指会短暂靠近，
     不防抖会疯狂开关照片层。 */
  const pinching = !!(L && L.cls === 'pinch');
  if (pinching !== HAND.pinch){
    HAND.pinchN++;
    if (HAND.pinchN >= 4){
      HAND.pinch = pinching;
      HAND.pinchN = 0;
      if (pinching) openRandomPhoto();
      else closePhotoToRing();
    }
  } else {
    HAND.pinchN = 0;
  }

  /* ---------- 左手张开 / 握拳：银河 / 圣诞树 ---------- */
  if (L && !HAND.pinch && L.cls === 'open'){ HAND.galN++; HAND.treeN = 0; }
  else if (L && !HAND.pinch && L.cls === 'fist'){ HAND.treeN++; HAND.galN = 0; }
  else { HAND.galN = 0; HAND.treeN = 0; }

  if (now - HAND.lastMode > 900){
    if (HAND.galN >= 5 && mode !== 'galaxy'){ HAND.lastMode = now; setMode('galaxy'); }
    else if (HAND.treeN >= 5 && mode !== 'tree'){ HAND.lastMode = now; setMode('tree'); }
  }

  /* ---------- 左手横移：转树 / 转银河 ----------
     用位移量而不是"手掌绝对位置映射成角度"：后者手一进画面画面就跳，
     而且手停在边上会一直转。位移式手停住，画面也停住。 */
  if (L && HAND.leftX !== null && Math.abs(L.x - HAND.leftX) < 0.25){
    cam.yawTarget += (L.x - HAND.leftX) * 5.2;
  }

  /* ---------- 右手张开 / 握拳：粒子扩散 / 收回原样 ---------- */
  if (R && R.cls === 'open') spreadTarget = 1;
  else if (R && R.cls === 'fist') spreadTarget = 0;

  /* ---------- 右手横移：转照片 ----------
     只有照片在显示时才接管，否则右手乱动会把角度带跑。 */
  if (R && HAND.rightX !== null && Math.abs(R.x - HAND.rightX) < 0.25 && morphState.photo > 0.05){
    photoYawT = THREE.MathUtils.clamp(
      photoYawT - (R.x - HAND.rightX) * 4.6,
      -PHOTO_YAW_MAX, PHOTO_YAW_MAX
    );
  }

  HAND.leftX  = L ? L.x : null;
  HAND.rightX = R ? R.x : null;
  HAND.seen   = !!(L || R);
  HAND.nHands = (L ? 1 : 0) + (R ? 1 : 0);
}

/* 预览窗下面那行字：只说当下识别到了什么，不堆长句 */
function handLabel(){
  if (!HAND.nHands) return '把手放进画面（左手管形态 · 右手管扩散）';
  const out = [];
  if (HAND.left){
    const m = { open: '张开 → 银河', fist: '握拳 → 圣诞树', pinch: '捏住 → 看照片', point: '伸食指', other: '…' };
    out.push('左手 ' + (m[HAND.left.cls] || '…'));
  }
  if (HAND.right){
    const m = { open: '张开 → 扩散', fist: '握拳 → 收回', pinch: '捏住', point: '伸食指', other: '…' };
    out.push('右手 ' + (m[HAND.right.cls] || '…'));
  }
  return out.join(' · ');
}

/* 把关键点画在预览窗上：左手绿、右手蓝，一眼能看出分错没分错 */
function drawHands(list){
  const w = camOverlay.width, h = camOverlay.height;
  camCtx.clearRect(0, 0, w, h);
  if (!list || !list.length) return;

  /* 预览是镜像的，画的时候 x 也要镜像，否则会和视频里的手反向 */
  const px = p => (1 - p.x) * w, py = p => p.y * h;

  for (const item of list){
    const lm = item.lm;
    const left = item.name === 'left';
    const stroke = left ? 'rgba(120,255,190,.85)' : 'rgba(150,205,255,.85)';
    const fill   = left ? 'rgba(210,255,235,.95)' : 'rgba(215,235,255,.95)';

    camCtx.strokeStyle = stroke;
    camCtx.lineWidth = 2;
    for (const [i, j] of CONNECTIONS){
      camCtx.beginPath();
      camCtx.moveTo(px(lm[i]), py(lm[i]));
      camCtx.lineTo(px(lm[j]), py(lm[j]));
      camCtx.stroke();
    }
    camCtx.fillStyle = fill;
    for (const p of lm){
      camCtx.beginPath();
      camCtx.arc(px(p), py(p), 2.4, 0, Math.PI * 2);
      camCtx.fill();
    }

    camCtx.font = 'bold 10px sans-serif';
    camCtx.fillStyle = stroke;
    camCtx.fillText(left ? '左' : '右', px(lm[0]) + 4, py(lm[0]) - 4);
  }
}

let lastDetect = 0;
function gestureTick(now){
  requestAnimationFrame(gestureTick);
  if (!HAND.on || !landmarker) return;
  if (now - lastDetect < 55) return;         // ~18fps 足够，省电
  lastDetect = now;

  let res = null;
  try { res = landmarker.detectForVideo(camVideo, now); } catch (err){ return; }

  const lms = (res && res.landmarks) || [];
  const hss = (res && res.handednesses) || [];

  /* 每只手按 handedness 归到左/右。同一侧出现两只手时只认第一只，
     避免双手交叉时状态在两帧之间来回跳。 */
  let left = null, right = null;
  const drawList = [];
  for (let i = 0; i < lms.length; i++){
    const cat = (hss[i] && hss[i][0] && hss[i][0].categoryName) || '';
    let name = (cat === 'Left') ? 'left' : 'right';
    if (HAND.swap) name = (name === 'left') ? 'right' : 'left';

    const info = classifyHand(lms[i]);
    if (name === 'left' && !left) left = info;
    else if (name === 'right' && !right) right = info;
    drawList.push({ lm: lms[i], name });
  }

  HAND.left  = left;
  HAND.right = right;
  applyHands(now);

  drawHands(drawList);
  camLabel.textContent = handLabel();
}

/* ==================================================================
   13. 静态帧调试模式  ?static=1
   ------------------------------------------------------------------
   直接渲染"已经长完"的一帧，不依赖 requestAnimationFrame。
   无头浏览器（截图 / 排错）不会推进 rAF，只有这个模式能拿到画面。
   顺带把渲染统计写进 #diag，方便判断"是材质没编译"还是"位置不对"。
   ================================================================== */
function reportDiag(){
  const el = document.getElementById('diag');
  if (!el) return;

  /* 离屏渲染一次并读回像素：能绕开"浏览器有没有把画布合成上屏"这件事，
     直接告出"场景里到底有没有东西" */
  let px = {};
  try {
    const rt = new THREE.WebGLRenderTarget(64, 64);
    renderer.setRenderTarget(rt);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    const buf = new Uint8Array(64 * 64 * 4);
    renderer.readRenderTargetPixels(rt, 0, 0, 64, 64, buf);
    let mx = 0, sum = 0;
    for (let i = 0; i < buf.length; i += 4){
      const v = buf[i] + buf[i + 1] + buf[i + 2];
      mx = Math.max(mx, v); sum += v;
    }
    px = { max: mx, avg: Math.round(sum / (64 * 64)) };
    rt.dispose();
  } catch (e) { px = { err: String(e && e.message) }; }

  el.textContent = JSON.stringify({
    boot: window.__bootErr || '',
    logs: (window.__logs || []).slice(0, 8),
    calls: renderer.info.render.calls,
    points: renderer.info.render.points,
    programs: renderer.info.programs ? renderer.info.programs.length : -1,
    glErr: renderer.getContext().getError(),
    dbSize: [renderer.domElement.width, renderer.domElement.height],
    cssSize: [canvas.clientWidth, canvas.clientHeight],
    cam: [camera.position.x.toFixed(2), camera.position.y.toFixed(2), camera.position.z.toFixed(2)],
    px
  });
}

/* 图层开关：排错时一层层剥，定位是哪一层的参数不对 */
{
  const layerMap = {
    tree: treePoints, ribbon: ribbonPoints, ground: groundPoints, grass: grassLines,
    mist: mistPoints, snow: snowPoints, star: starSprite, starhalo: starHalo,
    pool: poolMesh, haze: haze
  };
  HIDE.forEach(k => { const o = layerMap[k]; if (o) o.visible = false; });
  if (HIDE.has('hearts')) hearts.forEach(h => h.visible = false);
}

/* 把"已经长成"的一帧摆好：静态截图、以及 ?mode= 预览都复用它。
   m = 'tree' | 'galaxy' | 'photo' */
function poseStatic(m){
  treeU.uGrow.value = 1;
  groundU.uIntro.value = 1;
  grassU.uIntro.value = 1;
  mistU.uIntro.value = 1;
  ribU.uFade.value = 1;
  starSprite.material.opacity = 1;
  starHalo.material.opacity = 0.45;

  /* 调试：?m=0..1 直接把形变停在中间某一帧，用来检查过渡形态 */
  const partial = parseFloat(new URLSearchParams(location.search).get('m'));
  if (!isNaN(partial)){
    treeU.uMorph.value = THREE.MathUtils.clamp(partial, 0, 1);
    treeU.uGalRot.value = 1.1;
    cam.pitch = 0.42; cam.cy = 3.4; cam.distMul = 1.3;
    groundU.uIntro.value = 0; grassU.uIntro.value = 0;
    ribU.uFade.value = 0; mistU.uIntro.value = 0;
    starSprite.material.opacity = 0; starHalo.material.opacity = 0;
    haze.material.opacity = 0;
    galGlow.material.opacity = 0.5 * partial;
    coreGlow.material.opacity = 0.4 * partial;
  } else if (m === 'galaxy'){
    /* 银盘要接近"正面俯视" + 拉远才看得出双臂 */
    treeU.uMorph.value = 1;
    treeU.uGalRot.value = 1.1;
    ribU.uGalW.value = 1;
    ribU.uGalRot.value = 1.1;
    cam.pitch = 1.26; cam.cy = GAL.Y; cam.distMul = 1.70;
    groundU.uIntro.value = 0; grassU.uIntro.value = 0;
    ribU.uFade.value = 1; mistU.uIntro.value = 0;
    starSprite.material.opacity = 0; starHalo.material.opacity = 0;
    galGlow.material.opacity = 0.30;
    coreGlow.material.opacity = 0.20;
    galDisk.visible = true;
    galDisk.material.opacity = 1.0;
    galDisk.rotation.y = -1.1;
    haze.material.opacity = 0;
  } else if (m === 'photo'){
    /* 树还是树，照片只是叠在它后面的一层图 */
    treeU.uPhotoMix.value = 0;
    photoViewT = 1;
    /* ?pyaw=0.5 让静态帧停在"右手转过去"的角度，方便看透视对不对 */
    const py = parseFloat(new URLSearchParams(location.search).get('pyaw') || '0');
    photoYaw = isNaN(py) ? 0 : py;
  }

  treeU.uTime.value = groundU.uTime.value = ribU.uTime.value = 6.0;
  mistU.uTime.value = snowU.uTime.value = grassU.uTime.value = 6.0;

  /* 地面光池 / 爱心 / 飘雪都是 JS 侧的 opacity（不是 shader uniform），
     静态帧里必须手动关，否则它们会一直留在画面上 */
  poolMesh.material.opacity = (m === 'tree') ? 0.26 : 0;
  hearts.forEach(h => { h.material.opacity = (m === 'tree') ? 0.24 : 0; });
  snowU.uFade.value = (m === 'photo') ? 0 : 1;

  cam.dist = cam.baseDist * cam.zoom * cam.distMul;
  updateCamera();

  /* 照片是 billboard，静态帧也要把相机基向量喂进去 */
  camera.updateMatrixWorld();
  const e2 = camera.matrixWorld.elements;
  treeU.uCamRight.value.set(e2[0], e2[1], e2[2]).normalize();
  treeU.uCamUp.value.set(e2[4], e2[5], e2[6]).normalize();
  treeU.uCamFwd.value.set(e2[8], e2[9], e2[10]).normalize();

  /* 静态帧不跑 animate，照片层要在这里手动摆一次 */
  if (photoPlane){
    const on = (m === 'photo');
    photoPlane.visible = on;
    photoPlane.material.opacity = on ? 1 : 0;
    if (on) layoutPhotoPlane();
  }
}

function staticFrame(){
  renderer.render(scene, camera);
  /* 无头环境里"首帧"常常赶在画布完成布局之前就被合成掉了，
     补几次延迟重绘，保证截图能拿到内容（真实浏览器有无影响） */
  [60, 400, 1200].forEach(ms => setTimeout(() => renderer.render(scene, camera), ms));
  setTimeout(reportDiag, 1400);

  /* ?dataurl=1：直接把画布内容导出成 dataURL 塞进 #diag。
     完全绕开浏览器的截图/合成链路，是排错时最可信的一条取证路径。 */
  if (/dataurl=1/.test(location.search)){
    setTimeout(() => {
      try {
        renderer.render(scene, camera);
        /* 画布本身是透明底，直接导出会看不出东西（透明区在查看器里是白的），
           先垫一层黑再导出，等价于页面里的真实观感 */
        const cv2 = document.createElement('canvas');
        cv2.width = canvas.width; cv2.height = canvas.height;
        const ctx2 = cv2.getContext('2d');
        ctx2.fillStyle = '#000';
        ctx2.fillRect(0, 0, cv2.width, cv2.height);
        ctx2.drawImage(canvas, 0, 0);
        document.getElementById('diag').textContent = cv2.toDataURL('image/png');
      } catch (e) {
        document.getElementById('diag').textContent = 'ERR ' + e.message;
      }
    }, 1600);
  }
}

if (STATIC){
  loaderEl.classList.add('hide');
  document.getElementById('bg').style.display = 'none';
  document.getElementById('vignette').style.display = 'none';
  /* ?ui=1：保留整套界面（工具栏 / 歌词 / 播放条），只把 3D 冻成静态帧。
     纯粹为了在无头浏览器里截一张"完整布局图" —— 那种环境 rAF 不推进，
     走正常流程永远等不到加载层撤掉，截出来只有转圈。 */
  if (!/[?&]ui=1/.test(location.search)){
    hudEl.style.display = 'none';
    dockEl.style.display = 'none';
    legendEl.style.display = 'none';
    toastEl.style.display = 'none';
    /* 歌词和播放条也要收起来，否则静态截图里会多出一列字和一条进度条 */
    const _pl = document.getElementById('player'); if (_pl) _pl.style.display = 'none';
    const _ly = document.getElementById('lyrics'); if (_ly) _ly.style.display = 'none';
  }

  const Q = new URLSearchParams(location.search);
  const wantMode = Q.get('mode') || 'tree';
  const photoURL = Q.get('photo');

  /* 截照片形态得先有图：?photo=xxx.png 指向同目录文件，
     等图采样完再摆姿势，否则拍到的是一张空白画布 */
  if (wantMode === 'photo' && photoURL){
    loadPhotoFromURL(photoURL).then(ok => {
      poseStatic(ok ? 'photo' : 'tree');
      staticFrame();
    });
  } else {
    poseStatic(wantMode);
    staticFrame();
  }
} else {
  /* 带 ?photo=xxx 打开时直接进照片形态（分享链接用） */
  const qs = new URLSearchParams(location.search);
  const ph = qs.get('photo');
  if (ph) loadPhotoFromURL(ph).then(ok => { if (ok) setMode('photo', { silent: true }); });

  animate();
  gestureTick(performance.now());
}

window.__dbg = { renderer, scene, camera, treeU, ribU, groundU, grassU, mistU, snowU, cam, morphState, GAL, setMode, HAND, classifyHand, applyHands, openRandomPhoto, closePhotoToRing, photoLibrary, photoRing, ringPics, selectPhoto, setRing, nextPhoto, shrinkPhoto, loadHandRuntime, pickRing, get cameFromRing(){ return cameFromRing; }, get mode(){ return mode; }, get spreadTarget(){ return spreadTarget; }, get photoYawT(){ return photoYawT; } };

/* 顶部空间留给键盘空格（canvas 需要能聚焦） */
canvas.tabIndex = 0;
})();
