window.Blend = (function () {
    'use strict';

    const $ = id => document.getElementById('blend-' + id);

    // Режимы с описаниями для новичков
    const MODES = [
        { id: 'multiply',     label: 'Умножение (Multiply)', hint: 'Затемняет изображение. Отлично подходит для создания теней или цветных стекол.' },
        { id: 'screen',       label: 'Экран (Screen)', hint: 'Осветляет изображение. Идеально для бликов, света и дыма.' },
        { id: 'overlay',      label: 'Перекрытие (Overlay)', hint: 'Усиливает контраст. Тени становятся темнее, а света — ярче.' },
        { id: 'soft-light',   label: 'Мягкий свет (Soft Light)', hint: 'Мягко усиливает контраст и цвет, как рассеянный свет. Хорошо для тонирования.' },
        { id: 'hard-light',   label: 'Жёсткий свет (Hard Light)', hint: 'Мощный контраст. Похоже на направленный яркий прожектор.' },
        { id: 'color-dodge',  label: 'Осветление основы (Color Dodge)', hint: 'Сильно осветляет и повышает насыщенность.' },
        { id: 'color-burn',   label: 'Затемнение основы (Color Burn)', hint: 'Сильно затемняет и повышает насыщенность.' },
        { id: 'darken',       label: 'Замена тёмным (Darken)', hint: 'Оставляет только самые тёмные пиксели из фото и слоя.' },
        { id: 'lighten',      label: 'Замена светлым (Lighten)', hint: 'Оставляет только самые светлые пиксели из фото и слоя.' },
        { id: 'difference',   label: 'Разница (Difference)', hint: 'Вычитает цвета друг из друга. Создает инверсию и психоделические эффекты.' },
        { id: 'exclusion',    label: 'Исключение (Exclusion)', hint: 'Похоже на "Разницу", но с меньшим контрастом.' },
        { id: 'hue',          label: 'Цветовой тон (Hue)', hint: 'Берёт только цвет (оттенок), сохраняя яркость и контраст фото.' },
        { id: 'saturation',   label: 'Насыщенность (Saturation)', hint: 'Меняет только насыщенность цвета, сохраняя яркость фото.' },
        { id: 'color',        label: 'Цвет (Color)', hint: 'Переносит цвет и насыщенность, сохраняя свет и тени фотографии.' },
        { id: 'luminosity',   label: 'Яркость (Luminosity)', hint: 'Переносит только яркость, сохраняя цвета фотографии.' },
    ];

    // Состояние
    const S = {
        mode: 'multiply',
        color: '#ac72cc',
        opacity: 100,
        // Целевые (эталонные) значения
        targetMode: 'multiply',
        targetColor: '#ac72cc',
        targetOpacity: 100
    };

    let initialized = false;
    let keyP = false, keyO = false;
    let fitPending = false;

    const els = {};
    let stageCtx = null;

    const baseCanvas = document.createElement('canvas');
    const baseCanvasCtx = baseCanvas.getContext('2d');
    const left  = document.createElement('canvas');
    const right = document.createElement('canvas');
    const leftCtx  = left.getContext('2d', { willReadFrequently: true });
    const rightCtx = right.getContext('2d', { willReadFrequently: true });

    let W = 0, H = 0;
    let baseData = null;

    function isActive() {
        const el = document.getElementById('screen-blend');
        return el && el.style.display === 'flex';
    }

    function hexToRgb(hex) {
        hex = String(hex || '').replace('#', '');
        if (hex.length === 3) hex = hex[0]+hex[0]+hex[1]+hex[1]+hex[2]+hex[2];
        const n = parseInt(hex, 16);
        if (!isFinite(n)) return { r: 0, g: 0, b: 0 };
        return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
    }

    function updateColorReadout() {
        const { r, g, b } = hexToRgb(S.color);
        els.colorChannels.innerHTML =
            `<span class="cr-r">R ${r}</span>` +
            `<span class="cr-g">G ${g}</span>` +
            `<span class="cr-b">B ${b}</span>`;
    }

    function setSource(src, sw, sh) {
        const MAX = 900;
        const scale = Math.min(1, MAX / Math.max(sw, sh));
        W = Math.max(1, Math.round(sw * scale));
        H = Math.max(1, Math.round(sh * scale));

        for (const c of [left, right, els.stage, baseCanvas]) {
            c.width = W; c.height = H;
        }

        baseCanvasCtx.fillStyle = '#fff';
        baseCanvasCtx.fillRect(0, 0, W, H);
        baseCanvasCtx.drawImage(src, 0, 0, W, H);

        baseData = baseCanvasCtx.getImageData(0, 0, W, H);
        render();
        requestAnimationFrame(fitStage);
    }

    function fitStage() {
        if (!isActive() || !W || !H) return;
        const col = document.querySelector('#screen-blend .blend-stage-col');
        if (!col) return;

        const rect = col.getBoundingClientRect();
        const availW = Math.max(140, col.clientWidth);
        const narrow = window.innerWidth <= 880;
        const availH = Math.max(160,
            narrow ? window.innerHeight * 0.6 : window.innerHeight - rect.top - 24
        );

        const s = Math.min(1, availW / W, availH / H);
        els.stage.style.width  = Math.max(1, Math.round(W * s)) + 'px';
        els.stage.style.height = Math.max(1, Math.round(H * s)) + 'px';
    }

    // Генерация случайного эталона
    function generateTarget() {
        // Выбираем случайный режим (для новичков лучше брать из первой половины списка)
        const randomModeIndex = Math.floor(Math.random() * 6); 
        S.targetMode = MODES[randomModeIndex].id;

        // Генерируем случайный насыщенный цвет
        const h = Math.floor(Math.random() * 360);
        const s = 60 + Math.floor(Math.random() * 40); // 60-100%
        const l = 40 + Math.floor(Math.random() * 30); // 40-70%
        
        // Конвертация HSL в HEX
        const hue2rgb = (p, q, t) => {
            if (t < 0) t += 1;
            if (t > 1) t -= 1;
            if (t < 1/6) return p + (q - p) * 6 * t;
            if (t < 1/2) return q;
            if (t < 2/3) return p + (q - p) * (2/3 - t) * 6;
            return p;
        };
        const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
        const p = 2 * l - q;
        const r = Math.round(hue2rgb(p, q, h/360 + 1/3) * 255);
        const g = Math.round(hue2rgb(p, q, h/360) * 255);
        const b = Math.round(hue2rgb(p, q, h/360 - 1/3) * 255);
        
        S.targetColor = "#" + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
        
        // Случайная непрозрачность
        S.targetOpacity = 50 + Math.floor(Math.random() * 50); // 50-100%

        // Сбрасываем выбор игрока на дефолт
        S.mode = 'multiply';
        S.color = '#ffffff';
        S.opacity = 100;

        updateUI();
    }

    function updateUI() {
        els.mode.value = S.mode;
        els.color.value = S.color;
        els.opacity.value = S.opacity;
        els.numOpacity.value = S.opacity;
        
        const modeInfo = MODES.find(m => m.id === S.mode);
        els.modeHint.textContent = modeInfo ? modeInfo.hint : '';

        updateColorReadout();
        scheduleRender();
    }

    function render() {
        if (!baseData) return;

        // --- Рендер ЭТАЛОНА (Левая часть) ---
        leftCtx.globalCompositeOperation = 'source-over';
        leftCtx.putImageData(baseData, 0, 0);
        leftCtx.globalCompositeOperation = S.targetMode;
        leftCtx.fillStyle = S.targetColor;
        leftCtx.globalAlpha = S.targetOpacity / 100;
        leftCtx.fillRect(0, 0, W, H);
        leftCtx.globalAlpha = 1.0;
        leftCtx.globalCompositeOperation = 'source-over';

        // --- Рендер ВАШЕГО ВАРИАНТА (Правая часть) ---
        rightCtx.putImageData(baseData, 0, 0);
        rightCtx.globalCompositeOperation = S.mode;
        rightCtx.fillStyle = S.color;
        rightCtx.globalAlpha = S.opacity / 100;
        rightCtx.fillRect(0, 0, W, H);
        rightCtx.globalAlpha = 1.0;
        rightCtx.globalCompositeOperation = 'source-over';
        
        compose();
        updateScore();
    }

    function compose() {
        const half = Math.floor(W / 2);
        stageCtx.globalCompositeOperation = 'source-over';
        stageCtx.clearRect(0, 0, W, H);
        if (half) stageCtx.drawImage(left, 0, 0, half, H, 0, 0, half, H);
        stageCtx.drawImage(right, half, 0, W - half, H, half, 0, W - half, H);
    }

    function updateScore() {
        if (!baseData) return;
        const a = leftCtx.getImageData(0, 0, W, H).data;
        const b = rightCtx.getImageData(0, 0, W, H).data;
        let sum = 0;
        for (let i = 0; i < a.length; i += 4)
            sum += Math.abs(a[i]-b[i]) + Math.abs(a[i+1]-b[i+1]) + Math.abs(a[i+2]-b[i+2]);
        
        const maxDiff = W * H * 3 * 255;
        const pct = 100 * (1 - sum / maxDiff);
        
        els.score.textContent = sum === 0 ? '100%' : pct > 99.95 ? '>99,9%' : pct.toFixed(1).replace('.', ',') + '%';
        els.score.style.color = pct > 97 ? '#4ddb6b' : pct > 90 ? '#e8c84d' : '#e86a6a';
    }

    let pending = false;
    function scheduleRender() {
        if (pending) return;
        pending = true;
        requestAnimationFrame(() => { pending = false; render(); });
    }

    function solve() {
        if (!baseData || !W || !H) return;
        S.mode = S.targetMode;
        S.color = S.targetColor;
        S.opacity = S.targetOpacity;
        updateUI();
        
        const modeLabel = MODES.find(m => m.id === S.targetMode)?.label || S.targetMode;
        els.status.textContent = `Ответ: Режим «${modeLabel}», цвет ${S.targetColor}, непрозрачность ${S.targetOpacity}%.`;
    }

    function makeDemo() {
        const w = 900, h = 600;
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        const x = c.getContext('2d');

        const hues = [0, 30, 60, 120, 180, 220, 280, 320, 360];
        const g = x.createLinearGradient(0, 0, w, 0);
        hues.forEach((hh, i) => g.addColorStop(i / (hues.length - 1), `hsl(${hh}, 85%, 55%)`));
        x.fillStyle = g;
        x.fillRect(0, 0, w, h);

        const g2 = x.createLinearGradient(0, 0, 0, h);
        g2.addColorStop(0,    'rgba(255,255,255,1)');
        g2.addColorStop(0.45, 'rgba(255,255,255,0)');
        g2.addColorStop(0.55, 'rgba(0,0,0,0)');
        g2.addColorStop(1,    'rgba(0,0,0,1)');
        x.fillStyle = g2;
        x.fillRect(0, 0, w, h);

        const grays = [0, 32, 64, 96, 128, 160, 192, 224, 255];
        const bw = w / grays.length;
        const stripH = 96;
        grays.forEach((v, i) => {
            x.fillStyle = `rgb(${v},${v},${v})`;
            x.fillRect(i * bw, h - stripH, bw + 1, stripH);
        });

        for (let i = 0; i < 5; i++) {
            x.beginPath();
            x.arc(110 + i * 170, 200 + Math.sin(i * 1.7) * 55, 52, 0, Math.PI * 2);
            x.fillStyle = `hsl(${i * 72 + 20}, 90%, ${28 + i * 9}%)`;
            x.fill();
        }
        return c;
    }

    function initElements() {
        els.file          = $('file');
        els.mode          = $('mode');
        els.color         = $('color');
        els.opacity       = $('opacity');
        els.numOpacity    = $('v-opacity');
        els.new           = $('new');
        els.stage         = $('stage');
        els.score         = $('score');
        els.colorChannels = $('colorChannels');
        els.modeHint      = $('mode-hint');
        els.eyedropper    = $('eyedropper');

        stageCtx = els.stage.getContext('2d');

        MODES.forEach((m, i) => {
            const o = document.createElement('option');
            o.value = m.id; o.textContent = m.label;
            els.mode.appendChild(o);
        });

        // Слушатели
        els.mode.addEventListener('change', () => {
            S.mode = els.mode.value;
            const modeInfo = MODES.find(m => m.id === S.mode);
            els.modeHint.textContent = modeInfo ? modeInfo.hint : '';
            scheduleRender();
        });

        els.color.addEventListener('input', () => {
            S.color = els.color.value;
            updateColorReadout();
            scheduleRender();
        });

        els.opacity.addEventListener('input', () => {
            S.opacity = +els.opacity.value;
            els.numOpacity.value = S.opacity;
            scheduleRender();
        });

        els.numOpacity.addEventListener('change', () => {
            let v = parseFloat(els.numOpacity.value);
            if (!isFinite(v)) v = S.opacity;
            v = Math.max(0, Math.min(100, Math.round(v)));
            S.opacity = v;
            els.opacity.value = v;
            els.numOpacity.value = v;
            scheduleRender();
        });

        els.numOpacity.addEventListener('keydown', e => {
            if (e.key === 'Enter') { els.numOpacity.blur(); }
        });

        els.new.addEventListener('click', () => {
            generateTarget();
            els.status.textContent = '';
        });

        els.file.addEventListener('change', e => {
            const f = e.target.files && e.target.files[0];
            if (!f) return;
            const url = URL.createObjectURL(f);
            const im = new Image();
            im.onload = () => {
                setSource(im, im.naturalWidth, im.naturalHeight);
                URL.revokeObjectURL(url);
                generateTarget(); // При загрузке нового фото тоже генерируем новый эталон
            };
            im.onerror = () => {
                URL.revokeObjectURL(url);
                els.status.textContent = 'Не удалось открыть изображение.';
            };
            im.src = url;
            e.target.value = '';
        });

        els.solveBtn = $('solveBtn');
        els.status = $('status');
        els.solveBtn.addEventListener('click', solve);

        // Пипетка (EyeDropper API)
        if (window.EyeDropper) {
            els.eyedropper.addEventListener('click', async () => {
                try {
                    const eyeDropper = new EyeDropper();
                    // Берем цвет с левой половины (эталона)
                    const result = await eyeDropper.open();
                    S.color = result.sRGBHex;
                    els.color.value = S.color;
                    updateColorReadout();
                    scheduleRender();
                } catch (e) {
                    console.log('Пипетка отменена');
                }
            });
        } else {
            els.eyedropper.style.display = 'none'; // Прячем, если браузер не поддерживает
        }

        window.addEventListener('keydown', e => {
            if (!isActive()) return;
            if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
            if (e.code === 'KeyP') keyP = true;
            if (e.code === 'KeyO') keyO = true;
            if (keyP && keyO) { keyP = false; keyO = false; solve(); }
        });
        window.addEventListener('keyup', e => {
            if (e.code === 'KeyP') keyP = false;
            if (e.code === 'KeyO') keyO = false;
        });

        function scheduleFit() {
            if (fitPending) return;
            fitPending = true;
            requestAnimationFrame(() => { fitPending = false; fitStage(); });
        }
        window.addEventListener('resize', scheduleFit);
        window.addEventListener('orientationchange', scheduleFit);
    }

    function enter() {
        if (!initialized) {
            initElements();
            initialized = true;
            setSource(makeDemo(), 900, 600);
            generateTarget(); // Создаем первый случайный эталон
        } else {
            requestAnimationFrame(fitStage);
        }
    }

    function stop() {
        keyP = false;
        keyO = false;
    }

    function resizeCanvas() { fitStage(); }

    return { enter, stop, resizeCanvas };
})();