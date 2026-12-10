window.Loomis = (function () {
    'use strict';

    const $ = id => document.getElementById('loomis-' + id);

    const NODE_COLORS = { corner: '#7b6cf6', smooth: '#FC8C70', symmetric: '#439FE1' };
    const NODE_LABELS = { corner: 'Перегиб', smooth: 'Сглаженный', symmetric: 'Симметричный' };
    const FEATURE_COLORS = { eyeR: '#7b6cf6', eyeL: '#7b6cf6', nose: '#FC8C70', mouth: '#439FE1' };
    const STEP_COLORS = {
        sphere: '#7b6cf6', side: '#06b6d4', jaw: '#ef4444',
        axes: '#22c55e', thirds: '#f59e0b', features: '#3b82f6'
    };
    const STEPS = [
        { id: 'sphere', title: 'Сфера', desc: 'Основа черепа' },
        { id: 'side', title: 'Боковая плоскость', desc: 'Срез головы сбоку' },
        { id: 'jaw', title: 'Челюсть', desc: 'Форма нижней части' },
        { id: 'axes', title: 'Оси', desc: 'Центр и линия бровей' },
        { id: 'thirds', title: 'Трети лица', desc: 'Разметка пропорций' },
        { id: 'features', title: 'Черты лица', desc: 'Глаза, нос, рот' }
    ];
    const POINT_EDITABLE_STEPS = ['jaw', 'axes', 'thirds'];

    let faceLandmarker = null;
    let modelPromise = null;
    let initialized = false;
    let overlayCtx = null;
    let photoCtx = null;

    const state = {
        photo: null, W: 0, H: 0,
        landmarks: null, baseGeometry: null,
        currentStep: 0, activeElement: null,
        isDragging: false, startX: 0, startY: 0,
        transforms: {},
        pointMode: false, featureMode: false, showAllMode: false,
        showAllOpacity: 1.0, showAllThickness: 3.5,
        selectedNode: null, draggingHandle: null,
        draggingNodePath: null, draggingNodeIdx: null,
        draggingFeature: null, lastFeatureLocal: null
    };
    STEPS.forEach(s => {
        state.transforms[s.id] = {
            dx: 0, dy: 0, s: 1, r: 0, curve: 0, width: 0,
            paths: {}, featureOffsets: {}
        };
    });

    function isActive() {
        const el = document.getElementById('screen-loomis');
        return el && el.style.display === 'flex';
    }

    /* ---------- МОДЕЛЬ ---------- */
    function ensureModel() {
        if (faceLandmarker) return Promise.resolve(faceLandmarker);
        if (modelPromise) return modelPromise;
        modelPromise = (async () => {
            const vision = await import('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14');
            const fileset = await vision.FilesetResolver.forVisionTasks(
                'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm'
            );
            faceLandmarker = await vision.FaceLandmarker.createFromOptions(fileset, {
                baseOptions: {
                    modelAssetPath: 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
                    delegate: 'GPU'
                },
                runningMode: 'IMAGE', numFaces: 1
            });
            return faceLandmarker;
        })().catch(err => { modelPromise = null; faceLandmarker = null; throw err; });
        return modelPromise;
    }

    function setStatus(text, kind) {
        const el = $('status');
        if (!el) return;
        el.className = 'loomis-status ' + (kind || 'loading');
        el.querySelector('.loomis-status-text').textContent = text;
    }

    /* ---------- ГЕОМЕТРИЯ / ТРАНСФОРМАЦИИ ---------- */
    function getPivot(id, g) {
        if (id === 'jaw') return { x: g.faceMidX, y: g.chin.y };
        if (id === 'sphere' || id === 'side') return { x: g.sphereCx, y: g.sphereCy };
        return { x: g.faceMidX, y: g.browY };
    }
    function getBaseRotation(id, g) {
        return (id === 'sphere' || id === 'side') ? g.roll : 0;
    }
    function transformPoint(p, id, tr, g) {
        const pivot = getPivot(id, g);
        const totalRot = getBaseRotation(id, g) + tr.r * Math.PI / 180;
        const x = p.x - pivot.x, y = p.y - pivot.y;
        return {
            x: (x * Math.cos(totalRot) - y * Math.sin(totalRot)) * tr.s + pivot.x + tr.dx,
            y: (x * Math.sin(totalRot) + y * Math.cos(totalRot)) * tr.s + pivot.y + tr.dy
        };
    }
    function screenToLocal(p, id, tr, g) {
        const pivot = getPivot(id, g);
        const totalRot = -(getBaseRotation(id, g) + tr.r * Math.PI / 180);
        const x = (p.x - pivot.x - tr.dx) / tr.s;
        const y = (p.y - pivot.y - tr.dy) / tr.s;
        return {
            x: x * Math.cos(totalRot) - y * Math.sin(totalRot) + pivot.x,
            y: x * Math.sin(totalRot) + y * Math.cos(totalRot) + pivot.y
        };
    }
    function ctxApplyElementTransform(c, id, tr, g) {
        const pivot = getPivot(id, g);
        c.translate(pivot.x + tr.dx, pivot.y + tr.dy);
        c.rotate(getBaseRotation(id, g) + tr.r * Math.PI / 180);
        c.scale(tr.s, tr.s);
        c.translate(-pivot.x, -pivot.y);
    }

    function computeGeometry(landmarks, W, H) {
        const pt = i => ({ x: landmarks[i].x * W, y: landmarks[i].y * H });
        const chin = pt(152), templeR = pt(234), templeL = pt(454);
        const earR = pt(234), earL = pt(454);
        const jawCornerR = pt(172), jawCornerL = pt(397);
        const noseTip = pt(4), noseBase = pt(2);
        const eyeR_out = pt(33), eyeR_in = pt(133);
        const eyeL_in = pt(362), eyeL_out = pt(263);
        const browCenter = pt(168), mouthUp = pt(13);
        const mouthL = pt(61), mouthR = pt(291);
        const faceMidX = (templeR.x + templeL.x) / 2;
        const faceWidth = Math.abs(templeL.x - templeR.x);
        const eyeMidR = { x: (eyeR_out.x + eyeR_in.x) / 2, y: (eyeR_out.y + eyeR_in.y) / 2 };
        const eyeMidL = { x: (eyeL_out.x + eyeL_in.x) / 2, y: (eyeL_out.y + eyeL_in.y) / 2 };
        const browY = (eyeMidR.y + eyeMidL.y) / 2;
        const roll = Math.atan2(eyeMidL.y - eyeMidR.y, eyeMidL.x - eyeMidR.x);
        const lowerFaceH = chin.y - browY;
        const R = lowerFaceH * 0.85;
        const sphereCx = faceMidX;
        const sphereCy = browY - lowerFaceH * 0.1;
        const noseOffX = noseTip.x - faceMidX;
        const yaw = Math.asin(Math.max(-0.9, Math.min(0.9, noseOffX / (faceWidth * 0.45))));
        return { W, H, chin, templeR, templeL, earR, earL, jawCornerR, jawCornerL,
            noseTip, noseBase, faceMidX, faceWidth, eyeMidR, eyeMidL, browCenter,
            mouthUp, mouthL, mouthR, sphereCx, sphereCy, sphereR: R, yaw, roll, browY, lowerFaceH };
    }

    /* ---------- ЗАГРУЗКА ФОТО ---------- */
    function loadImage(file) {
        return new Promise((resolve, reject) => {
            const url = URL.createObjectURL(file);
            const img = new Image();
            img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
            img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Не удалось загрузить изображение')); };
            img.src = url;
        });
    }

    let fileVersion = 0;

    async function handleFile(file) {
            console.log('Выбран файл:', file.name);
        resetAll();  // Убираем прежнюю схему и отключаем её кнопки.
    const version = fileVersion;
    setStatus('Открываем фото...', 'loading');

    let img;
    try {
        img = await loadImage(file);
    } catch (e) {
        if (version === fileVersion) setStatus(e.message, 'error');
        return;
    }
    if (version !== fileVersion) return;

    const scale = Math.min(1, 720 / Math.max(img.naturalWidth, img.naturalHeight));
    const W = Math.max(1, Math.round(img.naturalWidth * scale));
    const H = Math.max(1, Math.round(img.naturalHeight * scale));

    const photoCanvas = $('photo-canvas');
    const overlayCanvas = $('overlay-canvas');

    // Оба слоя получают одинаковые размеры; смена размеров очищает их.
    photoCanvas.width = overlayCanvas.width = W;
    photoCanvas.height = overlayCanvas.height = H;

    photoCtx = photoCanvas.getContext('2d');
    overlayCtx = overlayCanvas.getContext('2d');
    photoCtx.drawImage(img, 0, 0, W, H);
    console.log('Фото нарисовано. Размер:', W, H);

    state.W = W;
    state.H = H;
    state.photo = img;
    $('placeholder').classList.add('hidden');
    $('reset-btn').disabled = false;

    // Фото уже на месте. Если модель не загрузится или не найдёт
    // лицо, оно останется видимым, но кнопки схемы останутся выключены.
    setStatus('Анализ лица...', 'loading');
    let result;
    try {
        const model = await ensureModel();
        if (version !== fileVersion) return;
        result = model.detect(photoCanvas);
    } catch (e) {
        if (version === fileVersion) {
            setStatus('Не удалось выполнить анализ: ' + e.message, 'error');
        }
        return;
    }

    if (!result.faceLandmarks?.length) {
        setStatus('Лицо не распознано. Попробуйте фото, где лицо видно крупно.', 'error');
        return;
    }

        state.landmarks = result.faceLandmarks[0];
        state.baseGeometry = computeGeometry(state.landmarks, W, H);

        STEPS.forEach(s => {
            state.transforms[s.id] = { dx: 0, dy: 0, s: 1, r: 0, curve: 0, width: 0, paths: {}, featureOffsets: {} };
        });
        state.pointMode = false; state.featureMode = false; state.showAllMode = false;
        state.selectedNode = null; state.draggingFeature = null;
        $('btn-point-mode').classList.remove('active');
        $('btn-feature-mode').classList.remove('active');
        $('show-all-btn').classList.remove('active');
        $('show-all-controls').classList.remove('visible');
        $('node-type-info').classList.remove('visible');
        $('feature-info').classList.remove('visible');

        $('placeholder').classList.add('hidden');
        $('reset-btn').disabled = false;
        $('show-all-btn').disabled = false;
        $('download-scheme-btn').disabled = false;
        $('download-ref-btn').disabled = false;
        document.querySelectorAll('#screen-loomis .loomis-step-btn').forEach(b => b.disabled = false);

        selectStep(0);
        setStatus('Готово! Нажмите на элемент на холсте, чтобы настроить его.', 'ready');
    }

    /* ---------- NODES ---------- */
    function createNodesFromPoints(points) {
        const nodes = points.map(p => ({ pos: { ...p }, type: 'smooth', inHandle: { x: 0, y: 0 }, outHandle: { x: 0, y: 0 } }));
        for (let i = 0; i < nodes.length; i++) {
            const prev = i > 0 ? nodes[i - 1] : null;
            const next = i < nodes.length - 1 ? nodes[i + 1] : null;
            if (prev && next) {
                const tx = (next.pos.x - prev.pos.x) / 6, ty = (next.pos.y - prev.pos.y) / 6;
                nodes[i].outHandle = { x: tx, y: ty };
                nodes[i].inHandle = { x: -tx, y: -ty };
            } else if (next) {
                const tx = (next.pos.x - nodes[i].pos.x) / 3, ty = (next.pos.y - nodes[i].pos.y) / 3;
                nodes[i].outHandle = { x: tx, y: ty };
            } else if (prev) {
                const tx = (prev.pos.x - nodes[i].pos.x) / 3, ty = (prev.pos.y - nodes[i].pos.y) / 3;
                nodes[i].inHandle = { x: tx, y: ty };
            }
        }
        return nodes;
    }
    function initPaths(id, tr, g) {
        tr.paths = {};
        if (id === 'jaw') {
            const w = tr.width || 0, curveY = tr.curve || 0;
            tr.paths.jaw = createNodesFromPoints([
                { x: g.earR.x + w, y: g.earR.y },
                { x: g.jawCornerR.x + w, y: g.jawCornerR.y + curveY },
                { x: g.chin.x, y: g.chin.y },
                { x: g.jawCornerL.x - w, y: g.jawCornerL.y + curveY },
                { x: g.earL.x - w, y: g.earL.y }
            ]);
        } else if (id === 'axes') {
            const dx = Math.cos(g.roll), dy = Math.sin(g.roll), halfW = g.faceWidth * 0.65;
            tr.paths.brow = createNodesFromPoints([
                { x: g.faceMidX - dx * halfW, y: g.browY - dy * halfW },
                { x: g.faceMidX + dx * halfW, y: g.browY + dy * halfW }
            ]);
            const topX = g.sphereCx - Math.sin(g.roll) * g.sphereR;
            const topY = g.sphereCy - Math.cos(g.roll) * g.sphereR;
            const midX = (topX + g.chin.x) / 2 + g.yaw * g.sphereR * 0.5;
            const midY = (topY + g.chin.y) / 2;
            const centerNodes = createNodesFromPoints([{ x: topX, y: topY }, { x: g.chin.x, y: g.chin.y }]);
            centerNodes[0].outHandle = { x: (midX - topX) * 2 / 3, y: (midY - topY) * 2 / 3 };
            centerNodes[1].inHandle = { x: (midX - g.chin.x) * 2 / 3, y: (midY - g.chin.y) * 2 / 3 };
            tr.paths.center = centerNodes;
        } else if (id === 'thirds') {
            const dx = Math.cos(g.roll), dy = Math.sin(g.roll), halfW = g.faceWidth * 0.55;
            tr.paths.nose = createNodesFromPoints([
                { x: g.faceMidX - dx * halfW, y: g.noseBase.y - dy * halfW },
                { x: g.faceMidX + dx * halfW, y: g.noseBase.y + dy * halfW }
            ]);
            tr.paths.mouth = createNodesFromPoints([
                { x: g.faceMidX - dx * halfW, y: g.mouthUp.y - dy * halfW },
                { x: g.faceMidX + dx * halfW, y: g.mouthUp.y + dy * halfW }
            ]);
        }
    }
    function getStepPaths(id) {
        if (id === 'jaw') return ['jaw'];
        if (id === 'axes') return ['brow', 'center'];
        if (id === 'thirds') return ['nose', 'mouth'];
        return [];
    }
    function drawNodePath(c, nodes) {
        if (!nodes || nodes.length < 2) return;
        c.beginPath();
        c.moveTo(nodes[0].pos.x, nodes[0].pos.y);
        for (let i = 0; i < nodes.length - 1; i++) {
            const A = nodes[i], B = nodes[i + 1];
            c.bezierCurveTo(
                A.pos.x + A.outHandle.x, A.pos.y + A.outHandle.y,
                B.pos.x + B.inHandle.x, B.pos.y + B.inHandle.y,
                B.pos.x, B.pos.y
            );
        }
        c.stroke();
    }
    function setNodeType(node, newType) {
        if (node.type === newType) return;
        if (newType === 'corner') { node.type = 'corner'; return; }
        const inLen = Math.hypot(node.inHandle.x, node.inHandle.y);
        const outLen = Math.hypot(node.outHandle.x, node.outHandle.y);
        let dx = 1, dy = 0;
        if (outLen > 1) { dx = node.outHandle.x / outLen; dy = node.outHandle.y / outLen; }
        else if (inLen > 1) { dx = -node.inHandle.x / inLen; dy = -node.inHandle.y / inLen; }
        let newInLen, newOutLen;
        if (newType === 'symmetric') { const avg = ((inLen || 0) + (outLen || 0)) / 2 || 30; newInLen = newOutLen = avg; }
        else { newInLen = inLen || 30; newOutLen = outLen || 30; }
        node.outHandle = { x: dx * newOutLen, y: dy * newOutLen };
        node.inHandle = { x: -dx * newInLen, y: -dy * newInLen };
        node.type = newType;
    }
    function updateLinkedHandle(node, draggedKey) {
        if (node.type === 'corner') return;
        const dragged = node[draggedKey];
        const dLen = Math.hypot(dragged.x, dragged.y);
        if (dLen < 0.5) return;
        const dx = dragged.x / dLen, dy = dragged.y / dLen;
        const otherKey = draggedKey === 'inHandle' ? 'outHandle' : 'inHandle';
        let newLen;
        if (node.type === 'symmetric') newLen = dLen;
        else newLen = Math.hypot(node[otherKey].x, node[otherKey].y) || dLen * 0.7;
        node[otherKey] = { x: -dx * newLen, y: -dy * newLen };
    }

    /* ---------- RENDER ---------- */
    function getTransform(key) {
        const tr = state.transforms[key];
        if (!tr.paths) tr.paths = {};
        if (!tr.featureOffsets) tr.featureOffsets = {};
        return tr;
    }
    function drawStepShape(id, c, g, tr, opts) {
        opts = opts || {};
        switch (id) {
            case 'sphere': drawSphere(c, g); break;
            case 'side': drawSidePlane(c, g); break;
            case 'jaw': drawJaw(c, g, tr); break;
            case 'axes': drawAxes(c, g, tr); break;
            case 'thirds': drawThirds(c, g, tr); break;
            case 'features': drawFeatures(c, g, tr, opts); break;
        }
    }
    function drawStepWithStyle(c, id, g, tr) {
        c.save();
        ctxApplyElementTransform(c, id, tr, g);
        c.strokeStyle = STEP_COLORS[id];
        c.globalAlpha = state.showAllOpacity;
        c.lineWidth = state.showAllThickness;
        c.lineCap = 'round'; c.lineJoin = 'round';
        drawStepShape(id, c, g, tr, { hideMarkers: true });
        c.restore();
    }
    function drawStepClean(c, id, g, tr) {
        c.save();
        ctxApplyElementTransform(c, id, tr, g);
        c.strokeStyle = STEP_COLORS[id];
        c.lineWidth = 4;
        c.lineCap = 'round'; c.lineJoin = 'round';
        drawStepShape(id, c, g, tr, { hideMarkers: true });
        c.restore();
    }
    function render(step) {
        if (!state.baseGeometry || !overlayCtx) return;
        overlayCtx.clearRect(0, 0, state.W, state.H);
        if (state.showAllMode) {
            for (let i = 0; i < STEPS.length; i++) drawStepWithStyle(overlayCtx, STEPS[i].id, state.baseGeometry, getTransform(STEPS[i].id));
            return;
        }
        for (let i = 0; i <= step; i++) {
            const id = STEPS[i].id;
            const tr = getTransform(id);
            const isActive = state.activeElement === id;
            const isCurrent = i === step;
            let color, lineWidth;
            if (isActive) { color = '#fc8c70'; lineWidth = 3.5; }
            else if (isCurrent) { color = '#c4b5fd'; lineWidth = 2.8; }
            else { color = 'rgba(196, 181, 253, 0.35)'; lineWidth = 2; }
            overlayCtx.save();
            ctxApplyElementTransform(overlayCtx, id, tr, state.baseGeometry);
            overlayCtx.strokeStyle = color; overlayCtx.lineWidth = lineWidth;
            overlayCtx.lineCap = 'round'; overlayCtx.lineJoin = 'round';
            drawStepShape(id, overlayCtx, state.baseGeometry, tr);
            overlayCtx.restore();
        }
        if (state.pointMode && POINT_EDITABLE_STEPS.includes(state.activeElement)) {
            drawPathMarkers(overlayCtx, state.activeElement, getTransform(state.activeElement), state.baseGeometry);
        }
    }
    function drawSphere(c, g) { c.beginPath(); c.ellipse(g.sphereCx, g.sphereCy, g.sphereR, g.sphereR, 0, 0, Math.PI * 2); c.stroke(); }
    function drawSidePlane(c, g) {
        const absYaw = Math.abs(g.yaw); if (absYaw < 0.08) return;
        const side = g.yaw > 0 ? -1 : 1;
        const topX = g.sphereCx + side * g.faceWidth * 0.5;
        const topY = g.sphereCy - g.sphereR * 0.2;
        const botX = g.sphereCx + side * g.faceWidth * 0.45;
        const botY = g.noseBase.y;
        c.beginPath(); c.moveTo(topX, topY);
        const ctrlX = (topX + botX) / 2 + side * g.sphereR * 0.1 * Math.sin(absYaw);
        const ctrlY = (topY + botY) / 2;
        c.quadraticCurveTo(ctrlX, ctrlY, botX, botY); c.stroke();
    }
    function drawJaw(c, g, tr) {
        if (tr.paths.jaw) { drawNodePath(c, tr.paths.jaw); return; }
        const w = tr.width || 0, curveY = tr.curve || 0;
        const rEar = { x: g.earR.x + w, y: g.earR.y };
        const rCorner = { x: g.jawCornerR.x + w, y: g.jawCornerR.y + curveY };
        const lEar = { x: g.earL.x - w, y: g.earL.y };
        const lCorner = { x: g.jawCornerL.x - w, y: g.jawCornerL.y + curveY };
        const chin = { x: g.chin.x, y: g.chin.y };
        c.beginPath(); c.moveTo(rEar.x, rEar.y);
        c.quadraticCurveTo(rEar.x + (rCorner.x - rEar.x) * 0.2, rEar.y + (rCorner.y - rEar.y) * 0.8, rCorner.x, rCorner.y);
        c.quadraticCurveTo(rCorner.x + (chin.x - rCorner.x) * 0.5, rCorner.y + (chin.y - rCorner.y) * 0.8, chin.x, chin.y);
        c.stroke();
        c.beginPath(); c.moveTo(lEar.x, lEar.y);
        c.quadraticCurveTo(lEar.x + (lCorner.x - lEar.x) * 0.2, lEar.y + (lCorner.y - lEar.y) * 0.8, lCorner.x, lCorner.y);
        c.quadraticCurveTo(lCorner.x + (chin.x - lCorner.x) * 0.5, lCorner.y + (chin.y - lCorner.y) * 0.8, chin.x, chin.y);
        c.stroke();
    }
    function drawAxes(c, g, tr) {
        if (tr.paths.brow && tr.paths.center) { drawNodePath(c, tr.paths.brow); drawNodePath(c, tr.paths.center); return; }
        const dx = Math.cos(g.roll), dy = Math.sin(g.roll), halfW = g.faceWidth * 0.65;
        c.beginPath();
        c.moveTo(g.faceMidX - dx * halfW, g.browY - dy * halfW);
        c.lineTo(g.faceMidX + dx * halfW, g.browY + dy * halfW);
        c.stroke();
        const topX = g.sphereCx - Math.sin(g.roll) * g.sphereR;
        const topY = g.sphereCy - Math.cos(g.roll) * g.sphereR;
        const midX = (topX + g.chin.x) / 2 + g.yaw * g.sphereR * 0.5;
        const midY = (topY + g.chin.y) / 2;
        c.beginPath();
        c.moveTo(topX, topY);
        c.quadraticCurveTo(midX, midY, g.chin.x, g.chin.y);
        c.stroke();
    }
    function drawThirds(c, g, tr) {
        if (tr.paths.nose && tr.paths.mouth) { drawNodePath(c, tr.paths.nose); drawNodePath(c, tr.paths.mouth); return; }
        const dx = Math.cos(g.roll), dy = Math.sin(g.roll), halfW = g.faceWidth * 0.55;
        c.beginPath();
        c.moveTo(g.faceMidX - dx * halfW, g.noseBase.y - dy * halfW);
        c.lineTo(g.faceMidX + dx * halfW, g.noseBase.y + dy * halfW);
        c.stroke();
        c.beginPath();
        c.moveTo(g.faceMidX - dx * halfW, g.mouthUp.y - dy * halfW);
        c.lineTo(g.faceMidX + dx * halfW, g.mouthUp.y + dy * halfW);
        c.stroke();
    }
    function getFeatureOffset(tr, key) {
        if (!tr.featureOffsets) tr.featureOffsets = {};
        if (!tr.featureOffsets[key]) tr.featureOffsets[key] = { dx: 0, dy: 0 };
        return tr.featureOffsets[key];
    }
    function getFeaturePositions(g, tr) {
        const eR = getFeatureOffset(tr, 'eyeR'), eL = getFeatureOffset(tr, 'eyeL');
        const nO = getFeatureOffset(tr, 'nose'), mO = getFeatureOffset(tr, 'mouth');
        return {
            eyeR: { x: g.eyeMidR.x + eR.dx, y: g.eyeMidR.y + eR.dy },
            eyeL: { x: g.eyeMidL.x + eL.dx, y: g.eyeMidL.y + eL.dy },
            noseTip: { x: g.noseTip.x + nO.dx, y: g.noseTip.y + nO.dy },
            noseBase: { x: g.noseBase.x + nO.dx, y: g.noseBase.y + nO.dy },
            browCenter: { x: g.browCenter.x + nO.dx, y: g.browCenter.y + nO.dy },
            mouthUp: { x: g.mouthUp.x + mO.dx, y: g.mouthUp.y + mO.dy },
            mouthL: { x: g.mouthL.x + mO.dx, y: g.mouthL.y + mO.dy },
            mouthR: { x: g.mouthR.x + mO.dx, y: g.mouthR.y + mO.dy }
        };
    }
    function drawFeatures(c, g, tr, opts) {
        opts = opts || {};
        const pos = getFeaturePositions(g, tr);
        c.beginPath(); c.ellipse(pos.eyeR.x, pos.eyeR.y, 8, 5, g.roll, 0, Math.PI * 2); c.stroke();
        c.beginPath(); c.ellipse(pos.eyeL.x, pos.eyeL.y, 8, 5, g.roll, 0, Math.PI * 2); c.stroke();
        c.beginPath(); c.moveTo(pos.browCenter.x, pos.browCenter.y); c.lineTo(pos.noseTip.x, pos.noseTip.y); c.stroke();
        c.beginPath();
        c.moveTo(pos.noseTip.x, pos.noseTip.y);
        c.lineTo(pos.noseBase.x - g.faceWidth * 0.08, pos.noseBase.y);
        c.moveTo(pos.noseTip.x, pos.noseTip.y);
        c.lineTo(pos.noseBase.x + g.faceWidth * 0.08, pos.noseBase.y);
        c.stroke();
        c.beginPath(); c.moveTo(pos.mouthL.x, pos.mouthL.y);
        c.quadraticCurveTo(pos.mouthUp.x, pos.mouthUp.y, pos.mouthR.x, pos.mouthR.y); c.stroke();
        if (!opts.hideMarkers && state.featureMode && state.activeElement === 'features') {
            const anchors = [
                { key: 'eyeR', x: pos.eyeR.x, y: pos.eyeR.y, color: FEATURE_COLORS.eyeR },
                { key: 'eyeL', x: pos.eyeL.x, y: pos.eyeL.y, color: FEATURE_COLORS.eyeL },
                { key: 'nose', x: pos.noseTip.x, y: pos.noseTip.y - 5, color: FEATURE_COLORS.nose },
                { key: 'mouth', x: pos.mouthUp.x, y: pos.mouthUp.y, color: FEATURE_COLORS.mouth }
            ];
            for (const a of anchors) {
                const drag = state.draggingFeature === a.key;
                c.beginPath(); c.arc(a.x, a.y, drag ? 11 : 8, 0, Math.PI * 2);
                c.fillStyle = a.color; c.globalAlpha = 0.75; c.fill(); c.globalAlpha = 1;
                c.strokeStyle = drag ? '#fff' : 'rgba(255,255,255,0.6)';
                c.lineWidth = drag ? 2.5 : 1.5; c.stroke();
            }
        }
    }
    function drawPathMarkers(c, id, tr, g) {
        if (!tr.paths) return;
        const pathKeys = getStepPaths(id);
        if (state.selectedNode) {
            const { pathKey, index } = state.selectedNode;
            const nodes = tr.paths[pathKey];
            if (nodes && nodes[index]) {
                const node = nodes[index];
                const nodeScreen = transformPoint(node.pos, id, tr, g);
                const color = NODE_COLORS[node.type] || NODE_COLORS.smooth;
                for (const key of ['inHandle', 'outHandle']) {
                    const h = node[key];
                    if (Math.hypot(h.x, h.y) < 0.5) continue;
                    const hScreen = transformPoint({ x: node.pos.x + h.x, y: node.pos.y + h.y }, id, tr, g);
                    c.beginPath(); c.moveTo(nodeScreen.x, nodeScreen.y); c.lineTo(hScreen.x, hScreen.y);
                    c.strokeStyle = color; c.lineWidth = 1.5; c.stroke();
                    c.beginPath(); c.arc(hScreen.x, hScreen.y, 6, 0, Math.PI * 2);
                    c.fillStyle = color; c.fill(); c.strokeStyle = '#fff'; c.lineWidth = 1.5; c.stroke();
                }
            }
        }
        for (const pathKey of pathKeys) {
            const nodes = tr.paths[pathKey];
            if (!nodes) continue;
            for (let i = 0; i < nodes.length; i++) {
                const node = nodes[i];
                const screen = transformPoint(node.pos, id, tr, g);
                const isSel = state.selectedNode && state.selectedNode.pathKey === pathKey && state.selectedNode.index === i;
                const color = NODE_COLORS[node.type] || NODE_COLORS.smooth;
                c.beginPath(); c.arc(screen.x, screen.y, isSel ? 9 : 7, 0, Math.PI * 2);
                c.fillStyle = color; c.fill();
                c.strokeStyle = isSel ? '#fff' : 'rgba(255,255,255,0.6)';
                c.lineWidth = isSel ? 2.5 : 1.5; c.stroke();
            }
        }
    }

    /* ---------- DOWNLOAD ---------- */
    function downloadScheme(includeReference) {
        if (!state.baseGeometry) return;
        const scale = 2;
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(state.W * scale);
        canvas.height = Math.round(state.H * scale);
        const ctx = canvas.getContext('2d');
        ctx.scale(scale, scale);
        const g = state.baseGeometry;
        if (includeReference && state.photo) ctx.drawImage(state.photo, 0, 0, state.W, state.H);
        else { ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, state.W, state.H); }
        for (const step of STEPS) {
            const id = step.id, tr = getTransform(id);
            if (includeReference) drawStepWithStyle(ctx, id, g, tr);
            else drawStepClean(ctx, id, g, tr);
        }
        canvas.toBlob(blob => {
            if (!blob) { setStatus('Не удалось создать PNG', 'error'); return; }
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = includeReference ? 'loomis-scheme-with-reference.png' : 'loomis-scheme.png';
            document.body.appendChild(a); a.click(); document.body.removeChild(a);
            setTimeout(() => URL.revokeObjectURL(url), 1000);
            setStatus('Схема скачана в PNG.', 'ready');
        }, 'image/png');
    }

    /* ---------- INTERACTION ---------- */
    function getMousePos(e) {
        const rect = $('overlay-canvas').getBoundingClientRect();
        return { x: (e.clientX - rect.left) * state.W / rect.width, y: (e.clientY - rect.top) * state.H / rect.height };
    }
    function hitTestElement(mx, my) {
        for (let i = STEPS.length - 1; i >= 0; i--) {
            const id = STEPS[i].id, tr = getTransform(id), g = state.baseGeometry;
            if (id === 'sphere') {
                const dx = mx - (g.sphereCx + tr.dx), dy = my - (g.sphereCy + tr.dy);
                const dist = Math.sqrt(dx * dx + dy * dy);
                if (Math.abs(dist - g.sphereR * tr.s) < 20) return i;
            } else if (id === 'jaw') {
                const minX = Math.min(g.earL.x, g.chin.x) - 30, maxX = Math.max(g.earR.x, g.chin.x) + 30;
                const minY = Math.min(g.earR.y, g.earL.y) - 30, maxY = g.chin.y + 30;
                if (mx >= minX && mx <= maxX && my >= minY && my <= maxY) return i;
            } else if (id === 'axes' || id === 'thirds' || id === 'features') {
                if (Math.abs(mx - g.faceMidX) < g.faceWidth * 0.6 && Math.abs(my - g.browY) < g.lowerFaceH * 0.6) return i;
            } else if (id === 'side') {
                if (Math.abs(mx - g.sphereCx) < g.sphereR * 1.1 && Math.abs(my - g.sphereCy) < g.sphereR * 1.1) return i;
            }
        }
        return -1;
    }
    function hitTestFeature(local, g, tr) {
        const pos = getFeaturePositions(g, tr);
        if (Math.hypot(local.x - pos.eyeR.x, local.y - pos.eyeR.y) < 22) return 'eyeR';
        if (Math.hypot(local.x - pos.eyeL.x, local.y - pos.eyeL.y) < 22) return 'eyeL';
        if (Math.hypot(local.x - pos.noseTip.x, local.y - pos.noseTip.y) < 30) return 'nose';
        if (Math.hypot(local.x - pos.mouthUp.x, local.y - pos.mouthUp.y) < 30) return 'mouth';
        return null;
    }

    function onPointerDown(e) {
        if (!state.baseGeometry || !isActive()) return;
        if (state.showAllMode) {
            state.showAllMode = false;
            $('show-all-btn').classList.remove('active');
            $('show-all-controls').classList.remove('visible');
            render(state.currentStep);
            setStatus('Вернулись к редактированию шага.', 'ready');
            return;
        }
        const p = getMousePos(e), g = state.baseGeometry;
        const id = state.activeElement, tr = getTransform(id);

        if (state.featureMode && id === 'features') {
            const local = screenToLocal(p, 'features', tr, g);
            const hit = hitTestFeature(local, g, tr);
            if (hit) {
                state.draggingFeature = hit;
                state.lastFeatureLocal = local;
                $('overlay-canvas').setPointerCapture(e.pointerId);
                render(state.currentStep);
            }
            return;
        }
        if (state.pointMode && POINT_EDITABLE_STEPS.includes(id) && tr.paths) {
            if (state.selectedNode) {
                const nodes = tr.paths[state.selectedNode.pathKey];
                if (nodes && nodes[state.selectedNode.index]) {
                    const node = nodes[state.selectedNode.index];
                    for (const key of ['inHandle', 'outHandle']) {
                        const h = node[key];
                        if (Math.hypot(h.x, h.y) < 0.5) continue;
                        const hScreen = transformPoint({ x: node.pos.x + h.x, y: node.pos.y + h.y }, id, tr, g);
                        const dx = p.x - hScreen.x, dy = p.y - hScreen.y;
                        if (dx * dx + dy * dy < 144) {
                            state.draggingHandle = key;
                            $('overlay-canvas').setPointerCapture(e.pointerId);
                            return;
                        }
                    }
                }
            }
            const pathKeys = getStepPaths(id);
            for (const pathKey of pathKeys) {
                const nodes = tr.paths[pathKey];
                if (!nodes) continue;
                for (let i = 0; i < nodes.length; i++) {
                    const screen = transformPoint(nodes[i].pos, id, tr, g);
                    const dx = p.x - screen.x, dy = p.y - screen.y;
                    if (dx * dx + dy * dy < 144) {
                        state.selectedNode = { pathKey, index: i };
                        state.draggingNodePath = pathKey;
                        state.draggingNodeIdx = i;
                        $('overlay-canvas').setPointerCapture(e.pointerId);
                        updateNodeTypeInfo();
                        render(state.currentStep);
                        return;
                    }
                }
            }
            state.selectedNode = null;
            updateNodeTypeInfo();
            render(state.currentStep);
            return;
        }
        const hitIndex = hitTestElement(p.x, p.y);
        if (hitIndex !== -1 && hitIndex <= state.currentStep) {
            if (state.activeElement !== STEPS[hitIndex].id) selectStep(hitIndex);
            state.isDragging = true;
            state.startX = e.clientX; state.startY = e.clientY;
            $('overlay-canvas').setPointerCapture(e.pointerId);
        }
    }
    function onPointerMove(e) {
        if (!isActive()) return;
        const g = state.baseGeometry;
        if (!g) return;
        const id = state.activeElement, tr = getTransform(id), p = getMousePos(e);

        if (state.draggingFeature && state.featureMode) {
            const local = screenToLocal(p, 'features', tr, g);
            const dx = local.x - state.lastFeatureLocal.x;
            const dy = local.y - state.lastFeatureLocal.y;
            const off = getFeatureOffset(tr, state.draggingFeature);
            off.dx += dx; off.dy += dy;
            state.lastFeatureLocal = local;
            render(state.currentStep);
            return;
        }
        if (state.draggingHandle && state.selectedNode && tr.paths) {
            const nodes = tr.paths[state.selectedNode.pathKey];
            if (nodes && nodes[state.selectedNode.index]) {
                const node = nodes[state.selectedNode.index];
                const local = screenToLocal(p, id, tr, g);
                node[state.draggingHandle] = { x: local.x - node.pos.x, y: local.y - node.pos.y };
                updateLinkedHandle(node, state.draggingHandle);
                render(state.currentStep);
            }
            return;
        }
        if (state.draggingNodeIdx !== null && state.draggingNodePath && tr.paths) {
            const nodes = tr.paths[state.draggingNodePath];
            if (nodes && nodes[state.draggingNodeIdx]) {
                const node = nodes[state.draggingNodeIdx];
                const local = screenToLocal(p, id, tr, g);
                node.pos = { x: local.x, y: local.y };
                render(state.currentStep);
            }
            return;
        }
        if (state.isDragging && id) {
            const rect = $('overlay-canvas').getBoundingClientRect();
            const dx = (e.clientX - state.startX) * state.W / rect.width;
            const dy = (e.clientY - state.startY) * state.H / rect.height;
            tr.dx += dx; tr.dy += dy;
            state.startX = e.clientX; state.startY = e.clientY;
            updateSliders();
            render(state.currentStep);
        }
    }
    function onPointerUp(e) {
        if (state.draggingFeature) { state.draggingFeature = null; state.lastFeatureLocal = null; }
        state.draggingHandle = null;
        state.draggingNodePath = null;
        state.draggingNodeIdx = null;
        state.isDragging = false;
        try { $('overlay-canvas').releasePointerCapture(e.pointerId); } catch (_) {}
        if (isActive()) render(state.currentStep);
    }
    function onWheel(e) {
        if (!state.activeElement || state.showAllMode || !isActive()) return;
        e.preventDefault();
        const tr = getTransform(state.activeElement);
        const delta = e.deltaY > 0 ? -0.05 : 0.05;
        tr.s = Math.max(0.3, Math.min(3.0, tr.s + delta));
        updateSliders();
        render(state.currentStep);
    }

    /* ---------- UI ---------- */
    function updateNodeTypeInfo() {
        if (!state.pointMode || !state.selectedNode || !POINT_EDITABLE_STEPS.includes(state.activeElement)) {
            $('node-type-info').classList.remove('visible');
            return;
        }
        const tr = getTransform(state.activeElement);
        const nodes = tr.paths[state.selectedNode.pathKey];
        if (!nodes || !nodes[state.selectedNode.index]) { $('node-type-info').classList.remove('visible'); return; }
        const node = nodes[state.selectedNode.index];
        $('node-type-info').classList.add('visible');
        $('node-type-label').textContent = NODE_LABELS[node.type] || '—';
        $('node-type-label').style.color = NODE_COLORS[node.type];
    }
    function updateFeatureInfo() {
        if (state.featureMode && state.activeElement === 'features') $('feature-info').classList.add('visible');
        else $('feature-info').classList.remove('visible');
    }
    function updateSliders() {
        if (!state.activeElement) return;
        const tr = getTransform(state.activeElement);
        $('slider-dx').value = tr.dx; $('val-dx').textContent = Math.round(tr.dx);
        $('slider-dy').value = tr.dy; $('val-dy').textContent = Math.round(tr.dy);
        $('slider-scale').value = tr.s; $('val-scale').textContent = tr.s.toFixed(2);
        $('slider-rot').value = tr.r; $('val-rot').textContent = Math.round(tr.r);
        if (state.activeElement === 'jaw') {
            $('slider-jaw-width').value = tr.width || 0;
            $('val-jaw-width').textContent = Math.round(tr.width || 0);
            $('slider-curve').value = tr.curve || 0;
            $('val-curve').textContent = Math.round(tr.curve || 0);
        }
    }
    function bindSliders() {
        const bind = (id, key, format) => {
            $(id).addEventListener('input', e => {
                if (!state.activeElement) return;
                const val = parseFloat(e.target.value);
                state.transforms[state.activeElement][key] = val;
                $(id.replace('slider', 'val')).textContent = format(val);
                if (state.activeElement === 'jaw' && (key === 'width' || key === 'curve')) {
                    state.transforms.jaw.paths = {};
                    state.pointMode = false;
                    $('btn-point-mode').classList.remove('active');
                    state.selectedNode = null;
                    $('node-type-info').classList.remove('visible');
                    $('row-jaw-width').style.display = '';
                    $('row-curve').style.display = '';
                }
                render(state.currentStep);
            });
        };
        bind('slider-dx', 'dx', v => Math.round(v));
        bind('slider-dy', 'dy', v => Math.round(v));
        bind('slider-scale', 's', v => v.toFixed(2));
        bind('slider-rot', 'r', v => Math.round(v));
        bind('slider-curve', 'curve', v => Math.round(v));
        bind('slider-jaw-width', 'width', v => Math.round(v));
        $('slider-show-opacity').addEventListener('input', e => {
            state.showAllOpacity = parseFloat(e.target.value) / 100;
            $('val-show-opacity').textContent = e.target.value + '%';
            if (state.showAllMode) render(state.currentStep);
        });
        $('slider-show-thickness').addEventListener('input', e => {
            state.showAllThickness = parseFloat(e.target.value);
            $('val-show-thickness').textContent = state.showAllThickness;
            if (state.showAllMode) render(state.currentStep);
        });
    }
    function buildStepsUI() {
        const container = $('steps-list');
        STEPS.forEach((step, i) => {
            const btn = document.createElement('button');
            btn.className = 'loomis-step-btn' + (i === 0 ? ' active' : '');
            btn.disabled = true;
            btn.innerHTML = `
                <span class="loomis-step-num">${i + 1}</span>
                <div class="loomis-step-content">
                    <div class="loomis-step-title"><span class="loomis-step-swatch" style="background:${STEP_COLORS[step.id]}"></span>${step.title}</div>
                    <div class="loomis-step-desc">${step.desc}</div>
                </div>`;
            btn.addEventListener('click', () => selectStep(i));
            container.appendChild(btn);
        });
    }
    function selectStep(i) {
        state.showAllMode = false;
        $('show-all-btn').classList.remove('active');
        $('show-all-controls').classList.remove('visible');
        state.currentStep = i;
        state.activeElement = STEPS[i].id;
        state.selectedNode = null;
        state.draggingHandle = null; state.draggingNodePath = null; state.draggingNodeIdx = null;
        state.draggingFeature = null; state.lastFeatureLocal = null;
        state.pointMode = false; state.featureMode = false;
        $('btn-point-mode').classList.remove('active');
        $('btn-feature-mode').classList.remove('active');
        $('node-type-info').classList.remove('visible');
        $('feature-info').classList.remove('visible');
        document.querySelectorAll('#screen-loomis .loomis-step-btn').forEach((b, idx) => b.classList.toggle('active', idx === i));
        $('edit-panel').classList.add('active');
        $('edit-title').textContent = 'Настройка: ' + STEPS[i].title;
        const stepId = STEPS[i].id;
        document.querySelectorAll('#screen-loomis .loomis-jaw-only').forEach(r => r.classList.toggle('visible', stepId === 'jaw'));
        document.querySelectorAll('#screen-loomis .loomis-point-editable').forEach(r => r.classList.toggle('visible', POINT_EDITABLE_STEPS.includes(stepId)));
        document.querySelectorAll('#screen-loomis .loomis-feature-edit').forEach(r => r.classList.toggle('visible', stepId === 'features'));
        $('row-jaw-width').style.display = ''; $('row-curve').style.display = '';
        updateSliders();
        render(i);
    }

    /* ---------- INIT ---------- */
    function initElements() {
        const overlayCanvas = $('overlay-canvas');
        overlayCtx = overlayCanvas.getContext('2d');
        buildStepsUI();
        bindSliders();

        $('file-input').addEventListener('change', e => {
            const f = e.target.files && e.target.files[0];
            if (f) handleFile(f);
            e.target.value = '';
        });
        $('download-scheme-btn').addEventListener('click', () => downloadScheme(false));
        $('download-ref-btn').addEventListener('click', () => downloadScheme(true));
        $('reset-btn').addEventListener('click', resetAll);
        $('reset-el-btn').addEventListener('click', resetElement);
        $('show-all-btn').addEventListener('click', toggleShowAll);

        $('btn-point-mode').addEventListener('click', () => {
            state.showAllMode = false;
            $('show-all-btn').classList.remove('active');
            $('show-all-controls').classList.remove('visible');
            const id = state.activeElement, tr = getTransform(id);
            state.pointMode = !state.pointMode;
            $('btn-point-mode').classList.toggle('active', state.pointMode);
            if (state.pointMode) {
                state.featureMode = false;
                $('btn-feature-mode').classList.remove('active');
                $('feature-info').classList.remove('visible');
                if (!tr.paths || Object.keys(tr.paths).length === 0) initPaths(id, tr, state.baseGeometry);
                if (id === 'jaw') { $('row-jaw-width').style.display = 'none'; $('row-curve').style.display = 'none'; }
            } else {
                state.selectedNode = null;
                state.draggingHandle = null; state.draggingNodePath = null; state.draggingNodeIdx = null;
                if (id === 'jaw') { $('row-jaw-width').style.display = ''; $('row-curve').style.display = ''; }
            }
            updateNodeTypeInfo();
            render(state.currentStep);
        });

        $('btn-feature-mode').addEventListener('click', () => {
            state.showAllMode = false;
            $('show-all-btn').classList.remove('active');
            $('show-all-controls').classList.remove('visible');
            state.featureMode = !state.featureMode;
            $('btn-feature-mode').classList.toggle('active', state.featureMode);
            state.draggingFeature = null; state.lastFeatureLocal = null;
            if (state.featureMode) {
                state.pointMode = false;
                $('btn-point-mode').classList.remove('active');
                $('node-type-info').classList.remove('visible');
            }
            updateFeatureInfo();
            render(state.currentStep);
        });

        const overlay = $('overlay-canvas');
        overlay.addEventListener('pointerdown', onPointerDown);
        overlay.addEventListener('pointermove', onPointerMove);
        overlay.addEventListener('pointerup', onPointerUp);
        overlay.addEventListener('pointercancel', onPointerUp);
        overlay.addEventListener('wheel', onWheel, { passive: false });
    }

    function resetAll() {
        fileVersion++; // Отменяет показ результата предыдущего файла после сброса.
state.landmarks = null;
state.activeElement = null;
state.isDragging = false;

if (photoCtx) {
    photoCtx.clearRect(0, 0, photoCtx.canvas.width, photoCtx.canvas.height);
}
        state.photo = null;
        state.baseGeometry = null;
        state.pointMode = false; state.featureMode = false; state.showAllMode = false;
        state.selectedNode = null; state.draggingFeature = null;
        $('placeholder').classList.remove('hidden');
        $('reset-btn').disabled = true;
        $('show-all-btn').disabled = true;
        $('show-all-btn').classList.remove('active');
        $('show-all-controls').classList.remove('visible');
        $('download-scheme-btn').disabled = true;
        $('download-ref-btn').disabled = true;
        if (overlayCtx) overlayCtx.clearRect(0, 0, state.W, state.H);
        document.querySelectorAll('#screen-loomis .loomis-step-btn').forEach((b, i) => {
            b.disabled = true;
            b.classList.toggle('active', i === 0);
        });
        $('edit-panel').classList.remove('active');
        $('btn-point-mode').classList.remove('active');
        $('btn-feature-mode').classList.remove('active');
        $('node-type-info').classList.remove('visible');
        $('feature-info').classList.remove('visible');
    }

    function resetElement() {
        if (!state.activeElement) return;
        state.transforms[state.activeElement] = { dx: 0, dy: 0, s: 1, r: 0, curve: 0, width: 0, paths: {}, featureOffsets: {} };
        state.selectedNode = null;
        state.draggingHandle = null; state.draggingNodePath = null; state.draggingNodeIdx = null;
        state.draggingFeature = null; state.lastFeatureLocal = null;
        state.pointMode = false; state.featureMode = false;
        $('btn-point-mode').classList.remove('active');
        $('btn-feature-mode').classList.remove('active');
        $('node-type-info').classList.remove('visible');
        $('feature-info').classList.remove('visible');
        $('row-jaw-width').style.display = '';
        $('row-curve').style.display = '';
        updateSliders();
        render(state.currentStep);
    }

    function toggleShowAll() {
        if (!state.baseGeometry) return;
        state.showAllMode = !state.showAllMode;
        $('show-all-btn').classList.toggle('active', state.showAllMode);
        if (state.showAllMode) {
            state.pointMode = false; state.featureMode = false;
            state.selectedNode = null; state.draggingFeature = null;
            $('btn-point-mode').classList.remove('active');
            $('btn-feature-mode').classList.remove('active');
            $('node-type-info').classList.remove('visible');
            $('feature-info').classList.remove('visible');
            $('show-all-controls').classList.add('visible');
            document.querySelectorAll('#screen-loomis .loomis-step-btn').forEach(b => b.classList.remove('active'));
            setStatus('Просмотр всех линий. Настройте прозрачность и толщину ползунками.', 'ready');
        } else {
            $('show-all-controls').classList.remove('visible');
            selectStep(state.currentStep);
        }
        render(state.currentStep);
    }

    /* ---------- KEYBOARD ---------- */
    document.addEventListener('keydown', e => {
        if (!isActive()) return;
        if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
        if (!state.pointMode || !state.selectedNode) return;
        if (!POINT_EDITABLE_STEPS.includes(state.activeElement)) return;
        const tr = getTransform(state.activeElement);
        const nodes = tr.paths[state.selectedNode.pathKey];
        if (!nodes || !nodes[state.selectedNode.index]) return;
        const node = nodes[state.selectedNode.index];
        let newType = null;
        if (e.key === '1' || e.code === 'Digit1') newType = 'corner';
        else if (e.key === '2' || e.code === 'Digit2') newType = 'smooth';
        else if (e.key === '3' || e.code === 'Digit3') newType = 'symmetric';
        if (newType) { e.preventDefault(); setNodeType(node, newType); updateNodeTypeInfo(); render(state.currentStep); }
    });

    /* ---------- PUBLIC API ---------- */
    function enter() {
        if (!initialized) {
            initElements();
            initialized = true;
        }
        if (!faceLandmarker) {
            setStatus('Загрузка модели...', 'loading');
            ensureModel()
                .then(() => {
                    if (!state.baseGeometry) setStatus('Модель загружена. Загрузите фото лица.', 'ready');
                    else setStatus('Готово!', 'ready');
                })
                .catch(err => setStatus('Ошибка загрузки модели: ' + err.message, 'error'));
        } else if (!state.baseGeometry) {
            setStatus('Модель загружена. Загрузите фото лица.', 'ready');
        }
    }

    function stop() {
        state.draggingHandle = null;
        state.draggingNodePath = null;
        state.draggingNodeIdx = null;
        state.draggingFeature = null;
        state.isDragging = false;
    }

    return { enter, stop };
})();