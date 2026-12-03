// 宣告 Three.js 核心物件變數：場景、透視攝影機、WebGL 渲染器
let scene, camera, renderer;
// 宣告由 scene.js 回傳的世界場景控制器
let worldController;
// 宣告 Three.js 光線投射器（Raycaster）與滑鼠標準化座標
let raycaster, pointerNDC;

// 攝影機水平方位角（預設右上方 45 度）
let camAngleY = Math.PI / 4;
// 攝影機垂直俯視角度（預設 35 度，按住滑鼠上下拖曳可在 20° 至 50° 之間調整）
let camPitchDeg = 35;
// 視野縮放基準距離 viewSize（完全由滑鼠滾輪調整）
let viewSize = 48;
// 透視攝影機固定視角 FOV 為 35 度
const fixedFov = 35;

// 記錄上一幀滑鼠 X/Y 座標與按下起始座標（區分點擊移動與拖曳旋轉）
let prevMouseX = 0;
let prevMouseY = 0;
let pressStartX = 0;
let pressStartY = 0;
let didDrag = false;
let modalInitialized = false;

// 玩家角色放大倍率（比其他原本的人物大一倍：2.0 倍）
const PLAYER_SCALE = 2.0;

// 玩家角色狀態與移動路徑佇列資料
let playerState = {
  active: false,
  nickname: "旅人",
  gender: "male",
  shirtColor: 0xff6b6b,
  hairColor: 0x2d241e,
  hasBackpack: true,
  hasPet: true,
  charObj: null,
  nameSprite: null,
  markerRing: null,
  pathQueue: [],
  walkPhase: 0
};


let activeQuizPoint = null;
let selectedOptionIdx = null;
let lastTriggeredCheckpointId = null;

function isQuizModalOpen() {
  const m = document.getElementById("quiz-modal");
  return m && m.style.display !== "none";
}

function openQuizModal(cp) {
  if (!cp || isQuizModalOpen()) return;
  activeQuizPoint = cp;
  selectedOptionIdx = null;

  const badge = document.getElementById("quiz-county-badge");
  const qText = document.getElementById("quiz-question-text");
  const optList = document.getElementById("quiz-options-list");
  const fb = document.getElementById("quiz-feedback");
  const modal = document.getElementById("quiz-modal");

  if (badge) badge.textContent = `${cp.county} 數學集章考題`;
  if (qText) qText.textContent = cp.question;
  if (fb) {
    fb.textContent = cp.solved ? "✓ 這一題已經答對並收集印章了！" : "";
    fb.className = "quiz-feedback" + (cp.solved ? " correct" : "");
  }

  if (optList) {
    optList.innerHTML = "";
    cp.options.forEach((optLabel, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "quiz-option-btn";
      btn.textContent = optLabel;
      btn.addEventListener("click", () => {
        optList.querySelectorAll(".quiz-option-btn").forEach(b => b.classList.remove("selected"));
        btn.classList.add("selected");
        selectedOptionIdx = idx;
      });
      optList.appendChild(btn);
    });
  }

  if (modal) {
    modal.style.display = "flex";
  }
}

function closeQuizModal() {
  const modal = document.getElementById("quiz-modal");
  if (modal) {
    modal.style.display = "none";
  }
  activeQuizPoint = null;
  selectedOptionIdx = null;
}

function checkAllCheckpointsSolved() {
  if (!worldController || !Array.isArray(worldController.stampPoints)) return;
  const allDone = worldController.stampPoints.length > 0 &&
    worldController.stampPoints.every(p => p.solved);
  if (allDone) {
    const banner = document.getElementById("completion-banner");
    if (banner) {
      banner.style.display = "flex";
    }
  }
}

function initQuizUI() {
  const closeBtn = document.getElementById("quiz-close-btn");
  if (closeBtn) {
    closeBtn.addEventListener("click", closeQuizModal);
  }

  const submitBtn = document.getElementById("quiz-submit-btn");
  if (submitBtn) {
    submitBtn.addEventListener("click", () => {
      if (!activeQuizPoint) return;
      const fb = document.getElementById("quiz-feedback");
      if (selectedOptionIdx === null) {
        if (fb) {
          fb.textContent = "請先點選一個選項再送出答案！";
          fb.className = "quiz-feedback wrong";
        }
        return;
      }

      if (selectedOptionIdx === activeQuizPoint.answerIndex) {
        activeQuizPoint.solved = true;
        activeQuizPoint.wrong = false;
        if (worldController && typeof worldController.markCheckpointSolved === "function") {
          worldController.markCheckpointSolved(activeQuizPoint.id);
        }
        if (fb) {
          fb.textContent = `✓ 答對了！${activeQuizPoint.county} 集章點已轉為實心綠色圈圈！`;
          fb.className = "quiz-feedback correct";
        }
        checkAllCheckpointsSolved();
        setTimeout(() => {
          closeQuizModal();
        }, 750);
      } else {
        activeQuizPoint.wrong = true;
        if (fb) {
          fb.textContent = "✗ 答錯了！請再試一次其他選項";
          fb.className = "quiz-feedback wrong";
        }
      }
    });
  }

  const dismissBtn = document.getElementById("completion-dismiss-btn");
  if (dismissBtn) {
    dismissBtn.addEventListener("click", () => {
      const banner = document.getElementById("completion-banner");
      if (banner) banner.style.display = "none";
    });
  }
}

function checkNearbyCheckpoints() {
  if (!playerState.active || !playerState.charObj || !worldController || !worldController.stampPoints) return;
  if (isQuizModalOpen()) return;

  const px = playerState.charObj.mesh.position.x;
  const pz = playerState.charObj.mesh.position.z;

  let nearest = null;
  let nearestDist = Infinity;

  worldController.stampPoints.forEach(cp => {
    const d = Math.hypot(px - cp.x, pz - cp.z);
    if (d < nearestDist) {
      nearestDist = d;
      nearest = cp;
    }
  });

  if (nearest && nearestDist <= 1.85) {
    if (lastTriggeredCheckpointId !== nearest.id) {
      lastTriggeredCheckpointId = nearest.id;
      playerState.pathQueue = [];
      openQuizModal(nearest);
    }
  } else {
    lastTriggeredCheckpointId = null;
  }
}

// 建立玩家頭頂暱稱標籤精靈（Sprite）的函式
function createNicknameSprite(nameText) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = "rgba(22, 50, 79, 0.88)";
  ctx.beginPath();
  ctx.roundRect(16, 10, 224, 42, 18);
  ctx.fill();

  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 24px 'Noto Sans TC', sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(nameText || "旅人", 128, 32);

  const texture = new THREE.CanvasTexture(canvas);
  const material = new THREE.SpriteMaterial({ map: texture, transparent: true });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(1.65, 0.42, 1);
  sprite.position.set(0, 1.56, 0);
  return sprite;
}

// 建立玩家腳下醒目指示光圈（幫助一眼看清玩家所在位置）
function createPlayerMarkerRing() {
  const ringGeo = new THREE.RingGeometry(0.45, 0.62, 24);
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0xffbe0b,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.85
  });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.03;
  return ring;
}

// 顯示底部短暫提示訊息
function showToast(msg) {
  const el = document.getElementById("status-toast");
  if (!el) return;
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => {
    el.classList.remove("show");
  }, 1800);
}


let playerNeedsSpawn = false;

function ensureColorContainer(preferredId, labelKeyword) {
  let el = document.getElementById(preferredId);
  if (el) return el;

  const modal = document.getElementById("start-modal") || document.body;
  const candidates = modal.querySelectorAll("label, div, p, span");
  for (const node of candidates) {
    if (node.childNodes.length <= 3 && (node.textContent || "").trim().includes(labelKeyword)) {
      const created = document.createElement("div");
      created.id = preferredId;
      created.className = "swatch-row";
      created.style.display = "flex";
      created.style.flexWrap = "wrap";
      created.style.gap = "10px";
      created.style.margin = "8px 0 12px 0";
      node.insertAdjacentElement("afterend", created);
      return created;
    }
  }
  return null;
}

function renderColorSwatches(container, choices, onSelect) {
  if (!container) return;
  container.innerHTML = "";
  choices.forEach((c, idx) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "color-swatch" + (idx === 0 ? " active" : "");
    btn.style.backgroundColor = c.hex;
    btn.style.width = "30px";
    btn.style.height = "30px";
    btn.style.borderRadius = "50%";
    btn.style.border = idx === 0 ? "3px solid #16324f" : "2px solid rgba(0,0,0,0.2)";
    btn.style.cursor = "pointer";
    btn.style.padding = "0";
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      container.querySelectorAll(".color-swatch").forEach(el => {
        el.classList.remove("active");
        el.style.border = "2px solid rgba(0,0,0,0.2)";
        el.style.transform = "scale(1)";
      });
      btn.classList.add("active");
      btn.style.border = "3px solid #16324f";
      btn.style.transform = "scale(1.12)";
      onSelect(c.val);
    });
    container.appendChild(btn);
  });
}

function triggerStartAdventure() {
  const nickInput =
    document.getElementById("nickname-input") ||
    document.querySelector("#start-modal input[type='text']");
  const nickVal = nickInput ? nickInput.value.trim() : "";
  playerState.nickname = nickVal || "旅人";
  playerState.active = true;

  if (worldController) {
    spawnPlayerCharacter();
    playerNeedsSpawn = false;
  } else {
    playerNeedsSpawn = true;
  }

  const modal = document.getElementById("start-modal");
  if (modal) {
    modal.style.display = "none";
    modal.style.visibility = "hidden";
    modal.style.pointerEvents = "none";
  }

  showToast(`歡迎 ${playerState.nickname}！已於南投縣登場，點擊島上或橋樑即可沿路走過去`);
}

// 初始化開始畫面表單互動事件
function initStartModalUI() {
  initQuizUI();
  const shirtChoices = [
    { hex: "#ff6b6b", val: 0xff6b6b },
    { hex: "#4ecdc4", val: 0x4ecdc4 },
    { hex: "#ffd166", val: 0xffd166 },
    { hex: "#5c7cfa", val: 0x5c7cfa },
    { hex: "#a29bfe", val: 0xa29bfe },
    { hex: "#26de81", val: 0x26de81 },
    { hex: "#f78fb3", val: 0xf78fb3 }
  ];
  const hairChoices = [
    { hex: "#2d241e", val: 0x2d241e },
    { hex: "#6f4e37", val: 0x6f4e37 },
    { hex: "#d4a373", val: 0xd4a373 },
    { hex: "#1e272e", val: 0x1e272e },
    { hex: "#b5651d", val: 0xb5651d },
    { hex: "#e76f51", val: 0xe76f51 }
  ];

  const shirtContainer = ensureColorContainer("shirt-colors", "上衣顏色");
  renderColorSwatches(shirtContainer, shirtChoices, val => {
    playerState.shirtColor = val;
  });

  const hairContainer = ensureColorContainer("hair-colors", "頭髮顏色");
  renderColorSwatches(hairContainer, hairChoices, val => {
    playerState.hairColor = val;
  });

  if (!modalInitialized) {
    document.addEventListener("click", (e) => {
      const target = e.target;
      if (!target) return;

      const startBtn = target.closest("#start-game-btn") ||
        (target.closest("button") && (target.closest("button").textContent || "").trim().includes("開始冒險"));
      if (startBtn) {
        e.preventDefault();
        triggerStartAdventure();
        return;
      }

      const choiceBtn = target.closest(".choice-btn");
      if (choiceBtn && choiceBtn.parentElement) {
        const group = choiceBtn.parentElement;
        group.querySelectorAll(".choice-btn").forEach(b => b.classList.remove("active"));
        choiceBtn.classList.add("active");
        const val = choiceBtn.dataset.val;
        if (group.id === "gender-group") {
          playerState.gender = val || "male";
        } else if (group.id === "backpack-group") {
          playerState.hasBackpack = val === "true";
        } else if (group.id === "pet-group") {
          playerState.hasPet = val === "true";
        }
      }
    });
    modalInitialized = true;
  }
}

// 依據玩家設定在場景中生成放大的玩家角色、腳底光圈與暱稱標籤（出生點於南投縣）
function spawnPlayerCharacter() {
  if (!worldController || !scene) return;
  if (playerState.charObj && playerState.charObj.mesh) {
    scene.remove(playerState.charObj.mesh);
  }
  const charObj = worldController.createCharacterModel({
    shirtColor: playerState.shirtColor,
    hairColor: playerState.hairColor,
    gender: playerState.gender,
    hasBackpack: playerState.hasBackpack,
    hasPet: playerState.hasPet,
    isCyclist: false,
    petColor: 0xff9f43,
    scale: PLAYER_SCALE
  });

  const nameSprite = createNicknameSprite(playerState.nickname);
  charObj.mesh.add(nameSprite);

  const markerRing = createPlayerMarkerRing();
  charObj.mesh.add(markerRing);

  const nantouNode = (worldController.cityNodes || []).find(n => n.name === "南投縣") ||
    (worldController.cityNodes && worldController.cityNodes[0]);
  let spawnX = nantouNode ? nantouNode.pos.x : 1.8;
  let spawnZ = nantouNode ? nantouNode.pos.z : -1.2;

  if (worldController.collidesWithTree && worldController.collidesWithTree(spawnX, spawnZ, 0.7)) {
    const offsets = [[0.8, 0.5], [-0.8, 0.5], [0.8, -0.5], [-0.8, -0.5], [0, 1.0], [0, -1.0]];
    for (const [ox, oz] of offsets) {
      if (
        worldController.isWalkableGround(spawnX + ox, spawnZ + oz) &&
        !worldController.collidesWithTree(spawnX + ox, spawnZ + oz, 0.7)
      ) {
        spawnX += ox;
        spawnZ += oz;
        break;
      }
    }
  }

  charObj.mesh.position.set(spawnX, 1.2, spawnZ);
  scene.add(charObj.mesh);

  playerState.charObj = charObj;
  playerState.nameSprite = nameSprite;
  playerState.markerRing = markerRing;
  playerState.pathQueue = [];
}

// 處理滑鼠點擊移動目標設定（走橋樑與陸地，不走水面、不穿樹、不跨海捷徑）
function handleGroundClickMove(clientX, clientY) {
  if (!playerState.active || !playerState.charObj || !worldController) return;

  pointerNDC.x = (clientX / windowWidth) * 2 - 1;
  pointerNDC.y = -(clientY / windowHeight) * 2 + 1;
  raycaster.setFromCamera(pointerNDC, camera);

  const curX = playerState.charObj.mesh.position.x;
  const curZ = playerState.charObj.mesh.position.z;

  const groundHits = raycaster.intersectObjects(worldController.walkableMeshes || [], false);
  if (groundHits.length > 0) {
    const pt = groundHits[0].point;
    const plan = worldController.planWalkWaypoints(curX, curZ, pt.x, pt.z);
    if (plan.hitTreeClick) {
      showToast("該處有樹木，角色會停在樹前不穿過樹木！");
    }
    playerState.pathQueue = plan.waypoints;
    return;
  }

  const planeY = 1.2;
  const dir = raycaster.ray.direction;
  const orig = raycaster.ray.origin;
  if (Math.abs(dir.y) > 1e-5) {
    const t = (planeY - orig.y) / dir.y;
    if (t > 0) {
      const hitX = orig.x + dir.x * t;
      const hitZ = orig.z + dir.z * t;
      if (!worldController.isWalkableGround(hitX, hitZ)) {
        showToast("不能走在水面上！請點選島嶼或橋樑");
      }
      const plan = worldController.planWalkWaypoints(curX, curZ, hitX, hitZ);
      playerState.pathQueue = plan.waypoints;
    }
  }
}

// 嘗試朝指定方向走一步；若前方有樹則嘗試側向繞行，若會踏入水面則停止
function tryStepToward(mesh, goalX, goalZ, moveSpeed) {
  const dx = goalX - mesh.position.x;
  const dz = goalZ - mesh.position.z;
  const dist = Math.hypot(dx, dz);
  if (dist <= 0.06) {
    return { arrived: true, blocked: false };
  }

  const step = Math.min(moveSpeed, dist);
  const baseAngle = Math.atan2(dx, dz);

  const angleOffsets = [0, 0.6, -0.6, 1.15, -1.15];
  for (let i = 0; i < angleOffsets.length; i++) {
    const ang = baseAngle + angleOffsets[i];
    const candX = mesh.position.x + Math.sin(ang) * step;
    const candZ = mesh.position.z + Math.cos(ang) * step;

    const onLandOrBridge = worldController.isWalkableGround(candX, candZ);
    const noTree = !worldController.collidesWithTree(candX, candZ, 0.55);

    if (onLandOrBridge && noTree) {
      mesh.position.x = candX;
      mesh.position.z = candZ;
      mesh.position.y = 1.2;
      mesh.lookAt(candX + Math.sin(ang), 1.2, candZ + Math.cos(ang));
      return { arrived: false, blocked: false };
    }
  }

  return { arrived: false, blocked: true };
}

// 更新玩家沿路徑正常走路、手腳關節擺動與寵物跟隨
function updatePlayerMovement(time) {
  if (!playerState.active || !playerState.charObj) return;

  const mesh = playerState.charObj.mesh;
  const { leftArmPivot, rightArmPivot, leftLegPivot, rightLegPivot, petGroup } = playerState.charObj;

  let isMoving = false;
  if (playerState.pathQueue.length > 0) {
    const wp = playerState.pathQueue[0];
    const res = tryStepToward(mesh, wp.x, wp.z, 0.11);

    if (res.arrived) {
      playerState.pathQueue.shift();
      isMoving = playerState.pathQueue.length > 0;
    } else if (!res.blocked) {
      isMoving = true;
    } else {
      playerState.pathQueue = [];
      isMoving = false;
    }
  }

  if (isMoving) {
    playerState.walkPhase += 0.22;
    const swing = Math.sin(playerState.walkPhase) * 0.65;
    leftLegPivot.rotation.x = swing;
    rightLegPivot.rotation.x = -swing;
    leftArmPivot.rotation.x = -swing * 0.85;
    rightArmPivot.rotation.x = swing * 0.85;

    if (petGroup) {
      petGroup.position.y = Math.abs(Math.sin(playerState.walkPhase * 1.2)) * 0.09;
    }
  } else {
    leftLegPivot.rotation.x = 0;
    rightLegPivot.rotation.x = 0;
    leftArmPivot.rotation.x = 0;
    rightArmPivot.rotation.x = 0;
    if (petGroup) {
      petGroup.position.y = Math.abs(Math.sin(time * 3)) * 0.02;
    }
  }

  if (playerState.markerRing) {
    const pulse = 1 + Math.sin(time * 5) * 0.12;
    playerState.markerRing.scale.set(pulse, pulse, 1);
  }
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initStartModalUI);
} else {
  initStartModalUI();
}

// p5.js 初始化設定函式
function setup() {
  initStartModalUI();

  try {
    let p5Canvas = createCanvas(windowWidth, windowHeight);
    p5Canvas.position(0, 0);
    p5Canvas.style("pointer-events", "none");

    scene = new THREE.Scene();
    scene.background = new THREE.Color(0xd6f0ff);
    scene.fog = new THREE.FogExp2(0xd6f0ff, 0.006);

    camera = new THREE.PerspectiveCamera(fixedFov, windowWidth / windowHeight, 0.1, 500);

    renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(windowWidth, windowHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    document.body.appendChild(renderer.domElement);

    raycaster = new THREE.Raycaster();
    pointerNDC = new THREE.Vector2();

    const hemiLight = new THREE.HemisphereLight(0xffffff, 0x89cff0, 0.65);
    scene.add(hemiLight);

    const dirLight = new THREE.DirectionalLight(0xfff8e7, 0.85);
    dirLight.position.set(35, 55, 30);
    dirLight.castShadow = true;
    dirLight.shadow.mapSize.width = 2048;
    dirLight.shadow.mapSize.height = 2048;
    const d = 45;
    dirLight.shadow.camera.left = -d;
    dirLight.shadow.camera.right = d;
    dirLight.shadow.camera.top = d;
    dirLight.shadow.camera.bottom = -d;
    dirLight.shadow.camera.near = 1;
    dirLight.shadow.camera.far = 150;
    dirLight.shadow.bias = -0.0005;
    scene.add(dirLight);

    if (typeof buildWorldScene === "function") {
      worldController = buildWorldScene(scene);
    }
  } catch (err) {
    console.error("setup error:", err);
  }

  prevMouseX = mouseX || 0;
  prevMouseY = mouseY || 0;
}

// 滑鼠按下事件
function mousePressed() {
  if (!playerState.active) return;
  pressStartX = mouseX;
  pressStartY = mouseY;
  prevMouseX = mouseX;
  prevMouseY = mouseY;
  didDrag = false;
}

// 滑鼠放開事件
function mouseReleased() {
  if (!playerState.active) return;
  if (!didDrag) {
    handleGroundClickMove(mouseX, mouseY);
  }
}

// p5.js 主繪圖迴圈函式
function draw() {
  clear();

  if (mouseIsPressed && playerState.active) {
    let deltaX = mouseX - prevMouseX;
    let deltaY = mouseY - prevMouseY;
    if (Math.hypot(mouseX - pressStartX, mouseY - pressStartY) > 6) {
      didDrag = true;
    }
    camAngleY -= deltaX * 0.008;
    camPitchDeg += deltaY * 0.15;
    camPitchDeg = constrain(camPitchDeg, 20, 50);
  }
  prevMouseX = mouseX;
  prevMouseY = mouseY;

  if (camera && renderer && scene) {
    let camPitch = radians(camPitchDeg);
    let radius = viewSize * Math.cos(camPitch);
    let camY = viewSize * Math.sin(camPitch);
    let camX = radius * Math.sin(camAngleY);
    let camZ = radius * Math.cos(camAngleY);

    camera.position.set(camX, camY, camZ);
    camera.lookAt(0, 0, 0);

    if (playerNeedsSpawn && worldController) {
      spawnPlayerCharacter();
      playerNeedsSpawn = false;
    }
    if (worldController && typeof worldController.updateTravelers === "function") {
      worldController.updateTravelers(millis() * 0.001);
    }
    updatePlayerMovement(millis() * 0.001);
    checkNearbyCheckpoints();

    renderer.render(scene, camera);
  }

  drawHUD();
}

// 繪製左上角半透明操作與 5 縣市集章進度面板
function drawHUD() {
  const pts = (worldController && worldController.stampPoints) || [];
  const solvedCount = pts.filter(p => p.solved).length;
  const totalCount = pts.length || 5;

  noStroke();
  fill(255, 255, 255, 225);
  rect(16, 16, 360, 214, 12);

  fill(30, 50, 70);
  textSize(14);
  textStyle(BOLD);
  text(`台灣 22 縣市 3D 浮島｜${playerState.active ? playerState.nickname : "尚未開始"}`, 30, 38);

  fill(21, 128, 61);
  textSize(13);
  text(`數學集章進度：✓ ${solvedCount} / ${totalCount}${solvedCount === totalCount ? "（全部完成！）" : ""}`, 30, 58);

  textStyle(NORMAL);
  textSize(12);
  let yCursor = 78;
  pts.forEach(p => {
    const mark = p.solved ? "✓" : (p.wrong ? "✗" : "○");
    fill(p.solved ? "#15803d" : (p.wrong ? "#dc2626" : "#475569"));
    text(`${mark} ${p.county}（${p.solved ? "已集章・實心綠圈" : (p.wrong ? "答錯・可再挑戰" : "未作答・空心綠圈")}）`, 30, yCursor);
    yCursor += 18;
  });

  fill(30, 50, 70);
  text("• 走到或點擊 5 縣市綠圈作答・按住拖曳轉視角・滾輪縮放", 30, 188);
  text(`• 俯仰角：${nf(camPitchDeg, 1, 1)}°（20°~50°）｜視距 viewSize：${nf(viewSize, 1, 0)}`, 30, 208);
}

// 滑鼠滾輪事件函式：唯一改變 viewSize 進行放大與縮小
function mouseWheel(event) {
  viewSize += event.delta * 0.03;
  viewSize = constrain(viewSize, 18, 95);
  return false;
}

// 視窗尺寸變更事件函式
function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
  if (camera && renderer) {
    camera.aspect = windowWidth / windowHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(windowWidth, windowHeight);
  }
}