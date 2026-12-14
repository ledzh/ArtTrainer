window.App = (function () {
    'use strict';

    const screenMenu = document.getElementById('screen-menu');
    const screenExercise = document.getElementById('screen-exercise');
    const screenColorExercise = document.getElementById('screen-color');
    const screenVectorExercise = document.getElementById('screen-vector');
    const screenPressureExercise = document.getElementById('screen-pressure');
    const screenTemperatureExercise = document.getElementById('screen-temperature');
    const screenBlindExercise = document.getElementById('screen-blind');
    const screenTonalExercise = document.getElementById('screen-tonal');
    const screenLightDragExercise = document.getElementById('screen-lightdrag');
    const screenPoseExercise = document.getElementById('screen-pose');
    const screenLoomisExercise = document.getElementById('screen-loomis');
    const screenShaderExercise = document.getElementById('screen-shader');
    const screenInterpolatorExercise = document.getElementById('screen-interpolator');

    const sections = {
        line: { el: screenExercise, mod: () => window.Line },
        color: { el: screenColorExercise, mod: () => window.Color },
        vector: { el: screenVectorExercise, mod: () => window.Vector },
        pressure: { el: screenPressureExercise, mod: () => window.Pressure },
        temperature: { el: screenTemperatureExercise, mod: () => window.Temperature },
        blind: { el: screenBlindExercise, mod: () => window.Blind },
        tonal: { el: screenTonalExercise, mod: () => window.Tonal },
        lightdrag: { el: screenLightDragExercise, mod: () => window.LightDrag },
        pose: { el: screenPoseExercise, mod: () => window.Pose },
        loomis: { el: screenLoomisExercise, mod: () => window.Loomis },
        shader: { el: screenShaderExercise, mod: () => window.ShaderTool },
        interpolator: { el: screenInterpolatorExercise, mod: () => window.InterpolatorTool }
    };

    const allScreens = [
        screenExercise, screenColorExercise, screenVectorExercise,
        screenPressureExercise, screenTemperatureExercise, screenBlindExercise,
        screenTonalExercise, screenLightDragExercise, screenPoseExercise,
        screenLoomisExercise, screenShaderExercise, screenInterpolatorExercise
    ];



    function stopAllActive() {
    if (screenPressureExercise.style.display === 'flex' && window.Pressure) window.Pressure.stop();
    if (screenTemperatureExercise.style.display === 'flex' && window.Temperature) window.Temperature.stop();
    if (screenBlindExercise.style.display === 'flex' && window.Blind) window.Blind.stop();
    if (screenPoseExercise.style.display === 'flex' && window.Pose) window.Pose.stop();
    if (screenLoomisExercise.style.display === 'flex' && window.Loomis) window.Loomis.stop();
    if (screenShaderExercise.style.display === 'flex' && window.ShaderTool) window.ShaderTool.stop();
    if (screenInterpolatorExercise.style.display === 'flex' && window.InterpolatorTool) window.InterpolatorTool.stop();
}

function startExercise(type, opts) {
    const section = sections[type];
    if (!section) return;

    stopAllActive();

    if (!opts || !opts.skipHash) {
        const targetHash = '#' + type;
        if (location.hash !== targetHash) {
            history.pushState({ type: 'exercise', exercise: type }, '', targetHash);
        }
    }

    allScreens.forEach(s => s.style.display = 'none');
    screenMenu.classList.add('hidden');
    section.el.style.display = 'flex';
    section.mod().enter();
}

function backToMenu(opts) {
    stopAllActive();

    document.getElementById('dev-panel').classList.add('hidden');
    document.getElementById('color-dev-panel').classList.add('hidden');
    document.getElementById('vector-dev-panel').classList.add('hidden');

    allScreens.forEach(s => s.style.display = 'none');
    screenMenu.classList.remove('hidden');

    if (!opts || !opts.skipHash) {
        if (location.hash) {
            history.pushState({ type: 'menu' }, '', location.pathname + location.search);
        }
    }
}

function handleRoute() {
    const hash = (location.hash || '').replace(/^#/, '');
    const target = hash && sections[hash] ? hash : null;

    if (target) {
        startExercise(target, { skipHash: true });
    } else {
        // Неизвестный хэш — очищаем его, чтобы не засорять URL
        if (hash) {
            history.replaceState({ type: 'menu' }, '', location.pathname + location.search);
        }
        backToMenu({ skipHash: true });
    }
}

window.addEventListener('popstate', handleRoute);
window.addEventListener('hashchange', handleRoute);

    /* === ПЕРЕКЛЮЧАТЕЛЬ УПРАЖНЕНИЯ / ИНСТРУМЕНТЫ === */
    function setCategory(cat) {
        if (cat !== 'exercise' && cat !== 'tool') cat = 'exercise';
        screenMenu.dataset.show = cat;
        document.querySelectorAll('#screen-menu .cat-btn').forEach(b => {
            b.classList.toggle('active', b.dataset.category === cat);
        });
        const subtitle = screenMenu.querySelector('.header p');
        if (subtitle) {
            subtitle.textContent = cat === 'tool'
                ? 'Выберите инструмент'
                : 'Выберите упражнение, чтобы начать практику';
        }
        const menuNav = screenMenu.querySelector('.menu');
        if (menuNav) menuNav.scrollLeft = 0;
    }
    document.querySelectorAll('#screen-menu .cat-btn').forEach(btn => {
        btn.addEventListener('click', () => setCategory(btn.dataset.category));
    });

    /* --- Dev-панель --- */
    const pressedKeys = new Set();
    let devToggleArmed = true;

    window.addEventListener('keydown', e => {
        if (e.repeat) return;
        pressedKeys.add(e.code);
        const lineOpen = screenExercise.style.display === 'flex';
        const colorOpen = screenColorExercise.style.display === 'flex';
        const vectorOpen = screenVectorExercise.style.display === 'flex';
        if ((lineOpen || colorOpen || vectorOpen) && pressedKeys.has('KeyD') && pressedKeys.has('KeyV') && devToggleArmed) {
            devToggleArmed = false;
            if (lineOpen) window.Line.toggleDevPanel();
            else if (colorOpen) window.Color.toggleColorDevPanel();
            else if (vectorOpen) window.Vector.toggleVectorDevPanel();
        }
    });
    window.addEventListener('keyup', e => {
        pressedKeys.delete(e.code);
        if (!pressedKeys.has('KeyD') || !pressedKeys.has('KeyV')) devToggleArmed = true;
    });

    window.addEventListener('resize', () => {
        if (screenExercise.style.display === 'flex') window.Line.resizeCanvas();
        if (screenVectorExercise.style.display === 'flex') window.Vector.resizeVectorCanvas();
        if (screenPressureExercise.style.display === 'flex') window.Pressure.resizeCanvas();
        if (screenPoseExercise.style.display === 'flex') window.Pose.resizeCanvas();
    });
    window.addEventListener('orientationchange', () => setTimeout(() => {
        if (screenExercise.style.display === 'flex') window.Line.resizeCanvas();
        if (screenVectorExercise.style.display === 'flex') window.Vector.resizeVectorCanvas();
        if (screenPressureExercise.style.display === 'flex') window.Pressure.resizeCanvas();
        if (screenPoseExercise.style.display === 'flex') window.Pose.resizeCanvas();
    }, 200));

    /* --- Скролл колесиком в меню --- */
    let snapTimeout;
    screenMenu.addEventListener('wheel', (e) => {
        if (screenMenu.classList.contains('hidden') || screenMenu.style.display === 'none') return;
        const menuNav = document.querySelector('#screen-menu .menu');
        if (!menuNav) return;
        if (menuNav.scrollWidth <= menuNav.clientWidth) return;
        e.preventDefault();
        menuNav.style.scrollSnapType = 'none';
        menuNav.scrollBy({ left: e.deltaY * 2, behavior: 'smooth' });
        clearTimeout(snapTimeout);
        snapTimeout = setTimeout(() => { menuNav.style.scrollSnapType = ''; }, 200);
    }, { passive: false });

    /* --- Пиннинг --- */
    const PIN_KEY = 'artist_helper_pinned_sections_v1';
    let pinnedSections = [];
    try { pinnedSections = JSON.parse(localStorage.getItem(PIN_KEY)) || []; }
    catch (e) { pinnedSections = []; }

    const menuContainer = document.querySelector('#screen-menu .menu');
    const cardElements = Array.from(menuContainer.querySelectorAll('a'));

    const originalOrder = cardElements.map(card => {
        const match = card.getAttribute('onclick').match(/'([^']+)'/);
        return match ? match[1] : null;
    }).filter(Boolean);

    cardElements.forEach(card => {
        const match = card.getAttribute('onclick').match(/'([^']+)'/);
        if (!match) return;
        const id = match[1];
        const pinBtn = document.createElement('div');
        pinBtn.className = 'card-pin';
        pinBtn.title = "Закрепить";
        pinBtn.innerHTML = `<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="M12 2 L15 9 L22 9 L16.5 13.5 L18.5 21 L12 16.5 L5.5 21 L7.5 13.5 L2 9 L9 9 Z" /></svg>`;
        pinBtn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            togglePin(id);
        });
        card.appendChild(pinBtn);
    });

    function togglePin(id) {
        if (pinnedSections.includes(id)) pinnedSections = pinnedSections.filter(p => p !== id);
        else pinnedSections.unshift(id);
        localStorage.setItem(PIN_KEY, JSON.stringify(pinnedSections));
        applyReorder(true);
    }

    function applyReorder(animate = false) {
        const positions = new Map();
        if (animate) {
            cardElements.forEach(card => positions.set(card, card.getBoundingClientRect()));
            menuContainer.style.scrollSnapType = 'none';
        }
        const sortedCards = [...cardElements].sort((a, b) => {
            const idA = a.getAttribute('onclick').match(/'([^']+)'/)[1];
            const idB = b.getAttribute('onclick').match(/'([^']+)'/)[1];
            const idxA = pinnedSections.indexOf(idA);
            const idxB = pinnedSections.indexOf(idB);
            if (idxA !== -1 && idxB !== -1) return idxA - idxB;
            if (idxA !== -1) return -1;
            if (idxB !== -1) return 1;
            return originalOrder.indexOf(idA) - originalOrder.indexOf(idB);
        });
        sortedCards.forEach(card => {
            const id = card.getAttribute('onclick').match(/'([^']+)'/)[1];
            const pinBtn = card.querySelector('.card-pin');
            if (pinnedSections.includes(id)) {
                card.classList.add('is-pinned');
                pinBtn.classList.add('active');
                pinBtn.title = "Открепить";
            } else {
                card.classList.remove('is-pinned');
                pinBtn.classList.remove('active');
                pinBtn.title = "Закрепить";
            }
            menuContainer.appendChild(card);
        });
        if (animate) {
            sortedCards.forEach(card => {
                const firstRect = positions.get(card);
                const lastRect = card.getBoundingClientRect();
                const deltaX = firstRect.left - lastRect.left;
                const deltaY = firstRect.top - lastRect.top;
                if (deltaX !== 0 || deltaY !== 0) {
                    card.style.transition = 'none';
                    card.style.transform = `translate(${deltaX}px, ${deltaY}px)`;
                    requestAnimationFrame(() => {
                        card.style.transition = 'transform 0.4s cubic-bezier(0.2, 0.8, 0.2, 1)';
                        card.style.transform = '';
                    });
                }
            });
            setTimeout(() => {
                menuContainer.style.scrollSnapType = '';
                sortedCards.forEach(card => { card.style.transition = ''; card.style.transform = ''; });
            }, 450);
        }
    }
    applyReorder(false);
    setTimeout(() => {
        menuContainer.scrollLeft = 0;
        if (typeof targetScroll !== 'undefined') targetScroll = 0;
    }, 50);

    // Стартовая категория
    setCategory('exercise');
    handleRoute();

    return { startExercise, backToMenu, setCategory };
})();
