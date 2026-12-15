window.App = (function () {
    'use strict';

    const screenMenu = document.getElementById('screen-menu');

    const sections = {
        line: { el: document.getElementById('screen-exercise'), mod: () => window.Line },
        color: { el: document.getElementById('screen-color'), mod: () => window.Color },
        vector: { el: document.getElementById('screen-vector'), mod: () => window.Vector },
        pressure: { el: document.getElementById('screen-pressure'), mod: () => window.Pressure },
        temperature: { el: document.getElementById('screen-temperature'), mod: () => window.Temperature },
        blind: { el: document.getElementById('screen-blind'), mod: () => window.Blind },
        tonal: { el: document.getElementById('screen-tonal'), mod: () => window.Tonal },
        lightdrag: { el: document.getElementById('screen-lightdrag'), mod: () => window.LightDrag },
        pose: { el: document.getElementById('screen-pose'), mod: () => window.Pose },
        loomis: { el: document.getElementById('screen-loomis'), mod: () => window.Loomis },
        shader: { el: document.getElementById('screen-shader'), mod: () => window.ShaderTool },
        interpolator: { el: document.getElementById('screen-interpolator'), mod: () => window.InterpolatorTool }
    };

    const allScreens = Object.values(sections).map(s => s.el).filter(Boolean);

    const callableModules = {
        Line: () => sections.line.mod(),
        Color: () => sections.color.mod(),
        Vector: () => sections.vector.mod(),
        Pressure: () => sections.pressure.mod()
    };

    let lastRouteKey = null;

    function routeKey() {
        return location.pathname + location.search + location.hash;
    }

    function getActiveSection() {
        return Object.values(sections).find(s => s.el && s.el.style.display === 'flex') || null;
    }

    function stopAllActive() {
        Object.values(sections).forEach(({ el, mod }) => {
            if (!el || el.style.display !== 'flex') return;
            const m = mod();
            if (m && typeof m.stop === 'function') m.stop();
        });
    }

    function hideDevPanels() {
        ['dev-panel', 'color-dev-panel', 'vector-dev-panel'].forEach(id => {
            const panel = document.getElementById(id);
            if (panel) panel.classList.add('hidden');
        });
        Object.values(sections).forEach(({ mod }) => {
            const m = mod();
            if (m && typeof m.hideDevPanel === 'function') m.hideDevPanel();
        });
    }

    function showSection(sectionEl) {
        allScreens.forEach(s => { s.style.display = 'none'; });
        screenMenu.classList.add('hidden');
        if (sectionEl) sectionEl.style.display = 'flex';
    }

    function showMenu() {
        allScreens.forEach(s => { s.style.display = 'none'; });
        screenMenu.classList.remove('hidden');
    }

    function startExercise(type, opts) {
        const section = sections[type];
        if (!section || !section.el) return;

        stopAllActive();

        if (!opts || !opts.skipHash) {
            const targetHash = '#' + type;
            if (location.hash !== targetHash) {
                history.pushState({ type: 'exercise', exercise: type }, '', targetHash);
                lastRouteKey = routeKey();
            }
        }

        showSection(section.el);
        section.mod().enter();
    }

    function backToMenu(opts) {
        stopAllActive();
        hideDevPanels();
        showMenu();

        if (!opts || !opts.skipHash) {
            if (location.hash) {
                history.pushState({ type: 'menu' }, '', location.pathname + location.search);
                lastRouteKey = routeKey();
            }
        }
    }

    function handleRoute() {
        const key = routeKey();
        if (key === lastRouteKey) return;
        lastRouteKey = key;

        const hash = (location.hash || '').replace(/^#/, '');
        const target = hash && sections[hash] ? hash : null;

        if (target) {
            startExercise(target, { skipHash: true });
        } else {
            // Неизвестный хэш — очищаем его, чтобы не засорять URL
            if (hash) {
                history.replaceState({ type: 'menu' }, '', location.pathname + location.search);
                lastRouteKey = routeKey();
            }
            backToMenu({ skipHash: true });
        }
    }

    window.addEventListener('popstate', handleRoute);
    window.addEventListener('hashchange', handleRoute);

    /* === Делегированные действия из разметки === */
    document.addEventListener('click', e => {
        const actionEl = e.target.closest('[data-action]');
        if (!actionEl) return;

        if (actionEl.tagName === 'A') e.preventDefault();

        switch (actionEl.dataset.action) {
            case 'start-exercise':
                startExercise(actionEl.dataset.exercise);
                break;
            case 'back-to-menu':
                backToMenu();
                break;
            case 'call-module': {
                const moduleGetter = callableModules[actionEl.dataset.module];
                const method = actionEl.dataset.method;
                if (!moduleGetter || !/^[A-Za-z][A-Za-z0-9]*$/.test(method)) break;
                const mod = moduleGetter();
                if (mod && typeof mod[method] === 'function') mod[method]();
                break;
            }
        }
    });

    /* === ПЕРЕКЛЮЧАТЕЛЬ УПРАЖНЕНИЯ / ИНСТРУМЕНТЫ === */
    function setCategory(cat) {
        if (cat !== 'exercise' && cat !== 'tool') cat = 'exercise';
        screenMenu.dataset.show = cat;
        document.querySelectorAll('#screen-menu .cat-btn').forEach(b => {
            const isActive = b.dataset.category === cat;
            b.classList.toggle('active', isActive);
            b.setAttribute('aria-pressed', isActive ? 'true' : 'false');
        });
        const subtitle = screenMenu.querySelector('.header p');
        if (subtitle) {
            subtitle.textContent = cat === 'tool'
                ? 'Выберите инструмент'
                : 'Выберите упражнение, чтобы начать практику';
        }
        if (menuContainer) menuContainer.scrollLeft = 0;
    }
    document.querySelectorAll('#screen-menu .cat-btn').forEach(btn => {
        if (!btn.hasAttribute('type')) btn.type = 'button';
        btn.addEventListener('click', () => setCategory(btn.dataset.category));
    });

    /* --- Dev-панель --- */
    const pressedKeys = new Set();
    let devToggleArmed = true;

    function toggleActiveDevPanel() {
        const section = getActiveSection();
        if (!section) return;
        const m = section.mod();
        if (m && typeof m.toggleDevPanel === 'function') m.toggleDevPanel();
    }

    window.addEventListener('keydown', e => {
        if (e.key === 'Escape' && !e.repeat && !isTypingTarget(e.target)) {
            if (getActiveSection()) {
                e.preventDefault();
                backToMenu();
            }
            return;
        }

        if (e.repeat || isTypingTarget(e.target)) return;
        pressedKeys.add(e.code);
        if (!pressedKeys.has('KeyD') || !pressedKeys.has('KeyV') || !devToggleArmed) return;
        devToggleArmed = false;
        toggleActiveDevPanel();
    });
    window.addEventListener('keyup', e => {
        pressedKeys.delete(e.code);
        if (!pressedKeys.has('KeyD') || !pressedKeys.has('KeyV')) devToggleArmed = true;
    });

    function resizeActive() {
        Object.values(sections).forEach(({ el, mod }) => {
            if (!el || el.style.display !== 'flex') return;
            const m = mod();
            if (!m) return;
            const resize = m.resize || m.resizeCanvas || m.resizeVectorCanvas;
            if (typeof resize === 'function') resize.call(m);
        });
    }
    window.addEventListener('resize', resizeActive);
    window.addEventListener('orientationchange', () => setTimeout(resizeActive, 200));

    /* --- Скролл колесиком в меню --- */
    let snapTimeout;
    screenMenu.addEventListener('wheel', e => {
        if (screenMenu.classList.contains('hidden') || screenMenu.style.display === 'none') return;
        const menuNav = menuContainer || screenMenu.querySelector('.menu');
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

    function loadPinnedSections() {
        try {
            const data = JSON.parse(localStorage.getItem(PIN_KEY));
            return Array.isArray(data) ? data.filter(id => typeof id === 'string') : [];
        } catch (e) {
            return [];
        }
    }

    function savePinnedSections() {
        try { localStorage.setItem(PIN_KEY, JSON.stringify(pinnedSections)); }
        catch (e) { }
    }

    let pinnedSections = loadPinnedSections();
    const menuContainer = document.querySelector('#screen-menu .menu');
    const cardElements = menuContainer ? Array.from(menuContainer.querySelectorAll('a[data-exercise]')) : [];

    function exerciseId(card) {
        return card.dataset.exercise || null;
    }

    const originalOrder = cardElements.map(exerciseId).filter(Boolean);

    cardElements.forEach(card => {
        const id = exerciseId(card);
        if (!id) return;
        const pinBtn = document.createElement('button');
        pinBtn.type = 'button';
        pinBtn.className = 'card-pin';
        pinBtn.dataset.action = 'toggle-pin';
        pinBtn.dataset.exercise = id;
        pinBtn.setAttribute('aria-pressed', pinnedSections.includes(id) ? 'true' : 'false');
        pinBtn.setAttribute('aria-label', pinnedSections.includes(id) ? 'Открепить' : 'Закрепить');
        pinBtn.title = pinnedSections.includes(id) ? 'Открепить' : 'Закрепить';
        pinBtn.innerHTML = `<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="M12 2 L15 9 L22 9 L16.5 13.5 L18.5 21 L12 16.5 L5.5 21 L7.5 13.5 L2 9 L9 9 Z" /></svg>`;
        pinBtn.addEventListener('click', e => {
            e.preventDefault();
            e.stopPropagation();
            togglePin(id);
        });
        card.appendChild(pinBtn);
    });

    function togglePin(id) {
        if (pinnedSections.includes(id)) pinnedSections = pinnedSections.filter(p => p !== id);
        else pinnedSections.unshift(id);
        savePinnedSections();
        applyReorder(true);
    }

    function applyReorder(animate = false) {
        const positions = new Map();
        if (animate && menuContainer) {
            cardElements.forEach(card => positions.set(card, card.getBoundingClientRect()));
            menuContainer.style.scrollSnapType = 'none';
        }

        const sortedCards = [...cardElements].sort((a, b) => {
            const idA = exerciseId(a);
            const idB = exerciseId(b);
            if (!idA || !idB) return 0;
            const idxA = pinnedSections.indexOf(idA);
            const idxB = pinnedSections.indexOf(idB);
            if (idxA !== -1 && idxB !== -1) return idxA - idxB;
            if (idxA !== -1) return -1;
            if (idxB !== -1) return 1;
            return originalOrder.indexOf(idA) - originalOrder.indexOf(idB);
        });

        sortedCards.forEach(card => {
            const id = exerciseId(card);
            const pinBtn = card.querySelector('.card-pin');
            if (id && pinnedSections.includes(id)) {
                card.classList.add('is-pinned');
                if (pinBtn) {
                    pinBtn.classList.add('active');
                    pinBtn.title = 'Открепить';
                    pinBtn.setAttribute('aria-pressed', 'true');
                    pinBtn.setAttribute('aria-label', 'Открепить');
                }
            } else {
                card.classList.remove('is-pinned');
                if (pinBtn) {
                    pinBtn.classList.remove('active');
                    pinBtn.title = 'Закрепить';
                    pinBtn.setAttribute('aria-pressed', 'false');
                    pinBtn.setAttribute('aria-label', 'Закрепить');
                }
            }
            if (menuContainer) menuContainer.appendChild(card);
        });

        if (animate) {
            sortedCards.forEach(card => {
                const firstRect = positions.get(card);
                if (!firstRect) return;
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
                if (menuContainer) menuContainer.style.scrollSnapType = '';
                sortedCards.forEach(card => { card.style.transition = ''; card.style.transform = ''; });
            }, 450);
        }
    }
    applyReorder(false);
    setTimeout(() => {
        if (menuContainer) menuContainer.scrollLeft = 0;
    }, 50);

    // Стартовая категория
    setCategory('exercise');
    handleRoute();

    return { startExercise, backToMenu, setCategory };
})();
