window.Pose = (function () {
    'use strict';

    const $ = id => document.getElementById(id);

    const state = {
        mode: 'brush',
        size: 24,
        W: 0, H: 0,
        reference: null,
        drawing: false,
        lastX: 0, lastY: 0,
        zoom: 1,
        fitZoom: 1,
        panX: 0, panY: 0,
        hasOverlay: false,
        spaceDown: false,
        panning: false,
        panStartX: 0, panStartY: 0
    };

    let poseLandmarker = null;
    let modelPromise = null;
    let initialized = false;
    let refCanvas, drawCanvas, overlayCanvas;
    let refInner, drawInner;
    let refCtx, drawCtx, overlayCtx;

    const KP_NAMES = {
        0: 'голова', 11: 'левое плечо', 12: 'правое плечо',
        13: 'левый локоть', 14: 'правый локоть',
        15: 'левая кисть', 16: 'правая кисть',
        23: 'левый таз', 24: 'правый таз',
        25: 'левое колено', 26: 'правое колено',
        27: 'левая стопа', 28: 'правая стопа'
    };
    const IMPORTANT_KPS = [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];
    const POSE_CONNECTIONS = [
        [0,1],[1,2],[2,3],[3,7],[0,4],[4,5],[5,6],[6,8],
        [11,12],[11,13],[13,15],[15,17],[15,19],[15,21],
        [12,14],[14,16],[16,18],[16,20],[16,22],
        [11,23],[12,24],[23,24],
        [23,25],[25,27],[27,29],[27,31],[24,26],[26,28],[28,30],[28,32]
    ];

    function isActive() {
        return $('screen-pose').style.display === 'flex';
    }

    function setStatus(text, kind) {
        const el = $('pose-status');
        if (!el) return;
        el.className = 'pose-status ' + (kind || 'loading');
        el.querySelector('.pose-status-text').textContent = text;
    }

    function ensureModel() {
        if (poseLandmarker) return Promise.resolve(poseLandmarker);
        if (modelPromise) return modelPromise;
        modelPromise = (async () => {
            const vision = await import('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14');
            const fileset = await vision.FilesetResolver.forVisionTasks(
                "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm"
            );
            poseLandmarker = await vision.PoseLandmarker.createFromOptions(fileset, {
                baseOptions: {
                    modelAssetPath: "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task",
                    delegate: "GPU"
                },
                runningMode: "IMAGE",
                outputSegmentationMasks: true,
                numPoses: 1
            });
            return poseLandmarker;
        })().catch(err => {
            modelPromise = null;
            poseLandmarker = null;
            throw err;
        });
        return modelPromise;
    }

    /* ---------- Инициализация элементов ---------- */
    function initElements() {
        refCanvas = $('pose-ref-canvas');
        drawCanvas = $('pose-draw-canvas');
        overlayCanvas = $('pose-overlay-canvas');
        refInner = $('pose-ref-inner');
        drawInner = $('pose-draw-inner');
        refCtx = refCanvas.getContext('2d');
        drawCtx = drawCanvas.getContext('2d', { willReadFrequently: true });
        overlayCtx = overlayCanvas.getContext('2d');
    }

    function attachEvents() {
        // Загрузка фото
        $('pose-file-input').addEventListener('change', e => {
            const f = e.target.files && e.target.files[0];
            if (f) handleFile(f);
            e.target.value = '';
        });

        // Кисть/стёрка
        $('pose-brush-btn').addEventListener('click', () => {
            state.mode = 'brush';
            $('pose-brush-btn').classList.add('active');
            $('pose-eraser-btn').classList.remove('active');
        });
        $('pose-eraser-btn').addEventListener('click', () => {
            state.mode = 'eraser';
            $('pose-eraser-btn').classList.add('active');
            $('pose-brush-btn').classList.remove('active');
        });
        $('pose-size-slider').addEventListener('input', e => {
            state.size = +e.target.value;
            $('pose-size-val').textContent = state.size;
        });
        $('pose-clear-btn').addEventListener('click', clearDrawing);
        $('pose-check-btn').addEventListener('click', evaluate);
        $('pose-fit-btn').addEventListener('click', fitToViewport);
        $('pose-show-image').addEventListener('change', renderReference);
        $('pose-show-skeleton').addEventListener('change', renderReference);
        $('pose-show-overlay').addEventListener('change', updateOverlayVisibility);
        $('pose-modal-close').addEventListener('click', closeModal);
        $('pose-modal').addEventListener('click', e => {
            if (e.target === $('pose-modal')) closeModal();
        });

        // Зум колесиком
        $('pose-ref-wrap').addEventListener('wheel', onWheelZoom, { passive: false });
        $('pose-draw-wrap').addEventListener('wheel', onWheelZoom, { passive: false });

        // Панорама (Space + ЛКМ)
        for (const id of ['pose-ref-wrap', 'pose-draw-wrap']) {
            $(id).addEventListener('pointerdown', onPanDown);
        }
        window.addEventListener('pointermove', onPanMove);
        window.addEventListener('pointerup', onPanUp);

        // Рисование
        drawCanvas.addEventListener('pointerdown', onDrawDown);
        drawCanvas.addEventListener('pointermove', onDrawMove);
        drawCanvas.addEventListener('pointerup', onDrawUp);
        drawCanvas.addEventListener('pointercancel', onDrawUp);
        drawCanvas.addEventListener('pointerleave', onDrawUp);
        drawCanvas.addEventListener('contextmenu', e => e.preventDefault());

        // Клавиатура
        document.addEventListener('keydown', onKeyDown);
        document.addEventListener('keyup', onKeyUp);
    }

    /* ---------- Клавиатура ---------- */
    function onKeyDown(e) {
        if (!isActive()) return;
        if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
        if (e.code === 'Space' && !e.repeat) {
            state.spaceDown = true;
            if (state.reference) $('pose-content').classList.add('pan-mode');
            e.preventDefault();
        }
        if (e.key === 'b' || e.key === 'B' || e.key === 'и' || e.key === 'И') {
            $('pose-brush-btn').click();
        }
        if (e.key === 'e' || e.key === 'E' || e.key === 'у' || e.key === 'У') {
            $('pose-eraser-btn').click();
        }
        if (e.key === '0' || e.key === 'f' || e.key === 'F' || e.key === 'а' || e.key === 'А') {
            if (state.reference) fitToViewport();
        }
    }

    function onKeyUp(e) {
        if (e.code === 'Space') {
            state.spaceDown = false;
            if (!state.panning) $('pose-content').classList.remove('pan-mode');
        }
    }

    /* ---------- Трансформация ---------- */
    function applyTransform() {
        const t = `translate(${state.panX}px, ${state.panY}px) scale(${state.zoom})`;
        refInner.style.transform = t;
        drawInner.style.transform = t;
        const pct = state.fitZoom && state.reference
            ? Math.round(state.zoom / state.fitZoom * 100)
            : null;
        const label = pct === null ? '—' : pct + '%';
        $('pose-zoom-ref').textContent = label;
        $('pose-zoom-draw').textContent = label;
    }

    function fitToViewport() {
        if (!state.reference) return;
        const wrap = $('pose-ref-wrap');
        const vw = wrap.clientWidth, vh = wrap.clientHeight;
        if (vw === 0 || vh === 0) return;
        const pad = 0.94;
        const fitZoom = Math.min(vw / state.W, vh / state.H) * pad;
        state.fitZoom = fitZoom;
        state.zoom = fitZoom;
        state.panX = (vw - state.W * fitZoom) / 2;
        state.panY = (vh - state.H * fitZoom) / 2;
        applyTransform();
    }

    function onWheelZoom(e) {
        if (!state.reference) return;
        e.preventDefault();
        const rect = e.currentTarget.getBoundingClientRect();
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;
        const factor = Math.exp(-e.deltaY * 0.002);
        let newZoom = state.zoom * factor;
        newZoom = Math.max(state.fitZoom * 0.3, Math.min(state.fitZoom * 8, newZoom));
        const ratio = newZoom / state.zoom;
        state.panX = mx - (mx - state.panX) * ratio;
        state.panY = my - (my - state.panY) * ratio;
        state.zoom = newZoom;
        applyTransform();
    }

    function onPanDown(e) {
        if (!state.spaceDown || !state.reference) return;
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        e.preventDefault();
        state.panning = true;
        state.panStartX = e.clientX - state.panX;
        state.panStartY = e.clientY - state.panY;
        $('pose-content').classList.add('pan-mode', 'panning');
    }

    function onPanMove(e) {
        if (!state.panning) return;
        e.preventDefault();
        state.panX = e.clientX - state.panStartX;
        state.panY = e.clientY - state.panStartY;
        applyTransform();
    }

    function onPanUp() {
        if (!state.panning) return;
        state.panning = false;
        $('pose-content').classList.remove('panning');
        if (!state.spaceDown) $('pose-content').classList.remove('pan-mode');
    }

    /* ---------- Загрузка фото и анализ ---------- */
    function loadImage(file) {
        return new Promise((resolve, reject) => {
            const url = URL.createObjectURL(file);
            const img = new Image();
            img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
            img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Не удалось загрузить изображение')); };
            img.src = url;
        });
    }

    async function handleFile(file) {
        setStatus('Анализ позы...', 'loading');

        let img;
        try { img = await loadImage(file); }
        catch (e) { setStatus(e.message, 'error'); return; }

        let model;
        try { model = await ensureModel(); }
        catch (e) { setStatus('Ошибка загрузки модели: ' + e.message, 'error'); return; }

        const maxD = 512;
        const s = Math.min(maxD / img.width, maxD / img.height, 1);
        const W = Math.round(img.width * s);
        const H = Math.round(img.height * s);
        state.W = W; state.H = H;

        refCanvas.width = W; refCanvas.height = H;
        drawCanvas.width = W; drawCanvas.height = H;
        overlayCanvas.width = W; overlayCanvas.height = H;
        drawCtx.clearRect(0, 0, W, H);
        overlayCtx.clearRect(0, 0, W, H);
        overlayCanvas.classList.remove('show');
        state.hasOverlay = false;

        const mpMax = 768;
        const mps = Math.min(mpMax / img.width, mpMax / img.height, 1);
        const mpW = Math.round(img.width * mps);
        const mpH = Math.round(img.height * mps);
        const mpCanvas = document.createElement('canvas');
        mpCanvas.width = mpW; mpCanvas.height = mpH;
        mpCanvas.getContext('2d').drawImage(img, 0, 0, mpW, mpH);

        let result;
        try { result = model.detect(mpCanvas); }
        catch (e) { setStatus('Ошибка распознавания', 'error'); return; }

        if (!result.landmarks || !result.landmarks.length) {
            setStatus('Поза не распознана. Попробуйте фото, где человек виден целиком.', 'error');
            return;
        }

        const landmarks = result.landmarks[0];
        const seg = result.segmentationMasks && result.segmentationMasks[0];
        let maskData = null, maskW = 0, maskH = 0;
        if (seg) {
            try {
                if (typeof seg.getAsFloat32Array === 'function') {
                    maskData = seg.getAsFloat32Array();
                } else if (typeof seg.getAsUint8Array === 'function') {
                    const u = seg.getAsUint8Array();
                    maskData = new Float32Array(u.length);
                    for (let i = 0; i < u.length; i++) maskData[i] = u[i] / 255;
                }
                maskW = seg.width || mpW;
                maskH = seg.height || mpH;
            } catch (e) { console.warn('mask error', e); }
        }

        state.reference = { img, landmarks, maskData, maskW, maskH };

        $('pose-ref-wrap').classList.add('loaded');
        $('pose-draw-wrap').classList.add('loaded');
        $('pose-check-btn').disabled = false;

        renderReference();
        requestAnimationFrame(fitToViewport);
        setStatus('Поза распознана. Нарисуйте силуэт справа.', 'ready');
    }

    /* ---------- Отрисовка референса ---------- */
    function renderReference() {
        const ref = state.reference;
        if (!ref) return;
        const W = state.W, H = state.H;
        refCtx.clearRect(0, 0, W, H);
        refCtx.fillStyle = '#0f0f0f';
        refCtx.fillRect(0, 0, W, H);

        if ($('pose-show-image').checked) {
            refCtx.drawImage(ref.img, 0, 0, W, H);
        }
        if ($('pose-show-skeleton').checked && ref.landmarks) {
            drawSkeleton(refCtx, ref.landmarks, W, H);
        }
    }

    function drawSkeleton(ctx, landmarks, W, H) {
        ctx.save();
        ctx.lineWidth = 2;
        ctx.strokeStyle = 'rgba(123,108,246,0.95)';
        for (const [a, b] of POSE_CONNECTIONS) {
            const la = landmarks[a], lb = landmarks[b];
            if (!la || !lb) continue;
            if ((la.visibility ?? 1) < 0.5 || (lb.visibility ?? 1) < 0.5) continue;
            ctx.beginPath();
            ctx.moveTo(la.x * W, la.y * H);
            ctx.lineTo(lb.x * W, lb.y * H);
            ctx.stroke();
        }
        ctx.fillStyle = '#fc8c70';
        for (const lm of landmarks) {
            if ((lm.visibility ?? 1) < 0.5) continue;
            ctx.beginPath();
            ctx.arc(lm.x * W, lm.y * H, 3, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.restore();
    }

    /* ---------- Рисование ---------- */
    function getPos(e) {
        const rect = drawCanvas.getBoundingClientRect();
        const sx = drawCanvas.width / rect.width;
        const sy = drawCanvas.height / rect.height;
        return { x: (e.clientX - rect.left) * sx, y: (e.clientY - rect.top) * sy };
    }

    function drawDot(x, y) {
        drawCtx.save();
        if (state.mode === 'eraser') {
            drawCtx.globalCompositeOperation = 'destination-out';
            drawCtx.fillStyle = 'rgba(0,0,0,1)';
        } else {
            drawCtx.globalCompositeOperation = 'source-over';
            drawCtx.fillStyle = '#111';
        }
        drawCtx.beginPath();
        drawCtx.arc(x, y, state.size / 2, 0, Math.PI * 2);
        drawCtx.fill();
        drawCtx.restore();
    }

    function drawLine(x1, y1, x2, y2) {
        drawCtx.save();
        if (state.mode === 'eraser') {
            drawCtx.globalCompositeOperation = 'destination-out';
            drawCtx.strokeStyle = 'rgba(0,0,0,1)';
        } else {
            drawCtx.globalCompositeOperation = 'source-over';
            drawCtx.strokeStyle = '#111';
        }
        drawCtx.lineWidth = state.size;
        drawCtx.lineCap = 'round';
        drawCtx.lineJoin = 'round';
        drawCtx.beginPath();
        drawCtx.moveTo(x1, y1);
        drawCtx.lineTo(x2, y2);
        drawCtx.stroke();
        drawCtx.restore();
    }

    function onDrawDown(e) {
        if (!state.reference) return;
        if (state.spaceDown || state.panning) return;
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        e.preventDefault();
        drawCanvas.setPointerCapture(e.pointerId);
        state.drawing = true;
        const p = getPos(e);
        state.lastX = p.x; state.lastY = p.y;
        drawDot(p.x, p.y);
    }

    function onDrawMove(e) {
        if (!state.drawing) return;
        e.preventDefault();
        const p = getPos(e);
        drawLine(state.lastX, state.lastY, p.x, p.y);
        state.lastX = p.x; state.lastY = p.y;
    }

    function onDrawUp() { state.drawing = false; }

    function clearDrawing() {
        if (state.W && state.H) drawCtx.clearRect(0, 0, state.W, state.H);
        overlayCtx.clearRect(0, 0, state.W, state.H);
        overlayCanvas.classList.remove('show');
        state.hasOverlay = false;
        closeModal();
    }

    /* ---------- Оверлей ---------- */
    function buildOverlay(refMask, W, H) {
        overlayCanvas.width = W;
        overlayCanvas.height = H;
        const img = overlayCtx.createImageData(W, H);
        const data = img.data;
        const drawData = drawCtx.getImageData(0, 0, W, H).data;

        for (let y = 0; y < H; y++) {
            for (let x = 0; x < W; x++) {
                const idx = (y * W + x) * 4;
                const rOn = refMask[y * W + x] === 1;
                const dOn = drawData[idx + 3] > 128;
                if (rOn && dOn) {
                    data[idx] = 74; data[idx + 1] = 222; data[idx + 2] = 128; data[idx + 3] = 170;
                } else if (rOn) {
                    data[idx] = 248; data[idx + 1] = 113; data[idx + 2] = 113; data[idx + 3] = 150;
                } else if (dOn) {
                    data[idx] = 96; data[idx + 1] = 165; data[idx + 2] = 250; data[idx + 3] = 130;
                }
            }
        }
        overlayCtx.putImageData(img, 0, 0);
        overlayCanvas.classList.add('show');
        state.hasOverlay = true;
        $('pose-show-overlay').checked = true;
    }

    function updateOverlayVisibility() {
        if (!state.hasOverlay) return;
        overlayCanvas.classList.toggle('show', $('pose-show-overlay').checked);
    }

    /* ---------- Оценка ---------- */
    function evaluate() {
        const ref = state.reference;
        if (!ref || !ref.maskData) {
            setStatus('Нет данных о силуэте. Загрузите фото заново.', 'error');
            return;
        }
        const W = state.W, H = state.H;
        const drawData = drawCtx.getImageData(0, 0, W, H).data;
        const { maskData, maskW, maskH, landmarks } = ref;

        const refMaskCanvas = new Uint8Array(W * H);
        let intersection = 0, union = 0, refCount = 0, drawCount = 0;
        for (let y = 0; y < H; y++) {
            for (let x = 0; x < W; x++) {
                const mx = Math.min(maskW - 1, Math.floor(x * maskW / W));
                const my = Math.min(maskH - 1, Math.floor(y * maskH / H));
                const rOn = maskData[my * maskW + mx] > 0.5;
                const dOn = drawData[(y * W + x) * 4 + 3] > 128;
                if (rOn) { refCount++; refMaskCanvas[y * W + x] = 1; }
                if (dOn) drawCount++;
                if (rOn && dOn) intersection++;
                if (rOn || dOn) union++;
            }
        }

        if (drawCount === 0) {
            showResults({ score: 0, iou: 0, coverage: 0, precision: 0, recall: 0, misses: [], note: 'Вы ничего не нарисовали' });
            return;
        }

        const iou = union > 0 ? intersection / union : 0;
        const precision = drawCount > 0 ? intersection / drawCount : 0;
        const recall = refCount > 0 ? intersection / refCount : 0;

        const R = Math.max(14, Math.round(Math.min(W, H) * 0.05));
        const step = Math.max(2, Math.floor(R / 6));
        let covered = 0, total = 0;
        const misses = [];

        for (const idx of IMPORTANT_KPS) {
            const lm = landmarks[idx];
            if (!lm || (lm.visibility ?? 1) < 0.5) continue;
            total++;
            const kx = lm.x * W, ky = lm.y * H;
            let found = false;
            for (let dy = -R; dy <= R && !found; dy += step) {
                for (let dx = -R; dx <= R; dx += step) {
                    if (dx * dx + dy * dy > R * R) continue;
                    const px = Math.round(kx + dx), py = Math.round(ky + dy);
                    if (px < 0 || px >= W || py < 0 || py >= H) continue;
                    if (drawData[(py * W + px) * 4 + 3] > 128) { found = true; break; }
                }
            }
            if (found) covered++;
            else misses.push(idx);
        }

        const coverage = total > 0 ? covered / total : 0;
        const score = Math.round((0.6 * iou + 0.4 * coverage) * 100);

        buildOverlay(refMaskCanvas, W, H);
                buildOverlay(refMaskCanvas, W, H);

        // Проверяем, стоит ли галочка "Показать подробности"
        const showDetails = $('pose-show-details') ? $('pose-show-details').checked : true;

        if (showDetails) {
            // Если стоит — показываем всплывающее окно
            showResults({ score, iou, coverage, precision, recall, misses });
        } else {
            // Если не стоит — просто пишем результат в нижнюю строку статуса
            const statusKind = score >= 80 ? 'ready' : score >= 55 ? 'loading' : 'error';
            setStatus(`Результат: ${score}/100. Совпадение: ${(iou * 100).toFixed(1)}%`, statusKind);
        }

        
    }

    function showResults({ score, iou, coverage, precision, recall, misses, note }) {
        const color = score >= 80 ? '#6bcf7f' : score >= 55 ? '#ffd93d' : '#f08080';
        const verdict =
            score >= 90 ? 'Отлично! Форма очень точная.' :
            score >= 80 ? 'Хорошо! Небольшие отклонения.' :
            score >= 55 ? 'Неплохо, но есть что улучшить.' :
            score >= 30 ? 'Попробуйте ещё: форма заметно отличается.' :
            'Пока не совпадает. Обратите внимание на пропорции.';

        const tips = [];
        if (misses && misses.length > 0) {
            const names = misses.map(i => KP_NAMES[i] || `точка ${i}`).join(', ');
            tips.push(`<li>Не покрыты: <strong>${names}</strong></li>`);
        }
        if (iou < 0.5 && coverage > 0.7) tips.push('<li>Много лишних штрихов за пределами фигуры — точнее следуйте контуру.</li>');
        if (iou < 0.5 && coverage < 0.5) tips.push('<li>Кажется, силуэт не заполнен — закрасьте фигуру внутри контура целиком.</li>');
        if (precision < 0.5) tips.push('<li>Больше половины вашего рисунка выходит за границы человека.</li>');
        if (recall < 0.5) tips.push('<li>Вы закрасили менее половины фигуры.</li>');

        $('pose-modal-content').innerHTML = `
            <div class="pose-result-score-row">
                <span class="pose-result-score" style="color:${color}">${score}</span>
                <span class="pose-result-label">из 100</span>
                <span class="pose-result-verdict" style="color:${color}">${note || verdict}</span>
            </div>
            <div class="pose-metrics">
                <div class="pose-metric"><div class="pose-metric-label">Совпадение (IoU)</div><div class="pose-metric-val">${(iou*100).toFixed(1)}%</div></div>
                <div class="pose-metric"><div class="pose-metric-label">Ключевые точки</div><div class="pose-metric-val">${(coverage*100).toFixed(0)}%</div></div>
                <div class="pose-metric"><div class="pose-metric-label">Точность</div><div class="pose-metric-val">${(precision*100).toFixed(1)}%</div></div>
                <div class="pose-metric"><div class="pose-metric-label">Полнота</div><div class="pose-metric-val">${(recall*100).toFixed(1)}%</div></div>
            </div>
            ${tips.length ? `<div class="pose-feedback"><strong>Что улучшить:</strong><ul>${tips.join('')}</ul></div>` : ''}
            <div class="pose-legend">
                <span><i style="background:#6bcf7f"></i>Совпало</span>
                <span><i style="background:#f08080"></i>Пропущено</span>
                <span><i style="background:#60a5fa"></i>Лишнее</span>
            </div>
        `;
        $('pose-modal').classList.remove('hidden');
    }

    function closeModal() {
        $('pose-modal').classList.add('hidden');
    }

    /* ---------- Публичный API ---------- */
    function enter() {
        if (!initialized) {
            initElements();
            attachEvents();
            initialized = true;
        }
        if (!poseLandmarker) {
            setStatus('Загрузка модели распознавания позы...', 'loading');
            ensureModel().then(() => {
                if (state.reference) return;
                setStatus('Модель загружена. Загрузите фото с человеком.', 'ready');
            }).catch(err => {
                setStatus('Ошибка загрузки модели: ' + err.message, 'error');
            });
        } else if (!state.reference) {
            setStatus('Модель загружена. Загрузите фото с человеком.', 'ready');
        } else {
            setStatus('Поза распознана. Нарисуйте силуэт.', 'ready');
        }
        requestAnimationFrame(() => {
            if (state.reference) fitToViewport();
        });
    }

    function stop() {
        state.drawing = false;
        state.panning = false;
        state.spaceDown = false;
        const content = $('pose-content');
        if (content) content.classList.remove('pan-mode', 'panning');
        closeModal();
    }

    function resizeCanvas() {
        if (!state.reference) return;
        const ratio = state.fitZoom ? state.zoom / state.fitZoom : 1;
        const wrap = $('pose-ref-wrap');
        const vw = wrap.clientWidth, vh = wrap.clientHeight;
        if (vw === 0 || vh === 0) return;
        const pad = 0.94;
        const newFit = Math.min(vw / state.W, vh / state.H) * pad;
        state.fitZoom = newFit;
        state.zoom = newFit * ratio;
        state.panX = (vw - state.W * state.zoom) / 2;
        state.panY = (vh - state.H * state.zoom) / 2;
        applyTransform();
    }

    return { enter, stop, resizeCanvas };
})();