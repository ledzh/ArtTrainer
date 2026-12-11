window.ShaderTool = (function () {
    'use strict';

    const iframe = document.getElementById('shader-frame');
    const SHADER_URL = 'shaderplay.html';

    let state = 'idle'; // 'idle' | 'loading' | 'ready'

    iframe.addEventListener('load', () => {
        if (state === 'loading' && iframe.getAttribute('src') === SHADER_URL) {
            state = 'ready';
            try { iframe.contentWindow.postMessage({ cmd: 'resume' }, '*'); } catch (e) {}
        }
    });

    function enter() {
        if (state === 'ready') {
            try { iframe.contentWindow.postMessage({ cmd: 'resume' }, '*'); } catch (e) {}
        } else if (state === 'idle') {
            state = 'loading';
            iframe.src = SHADER_URL;
        }
        // 'loading' — уже грузится, ничего не делаем
    }

    function stop() {
        if (state === 'ready') {
            try { iframe.contentWindow.postMessage({ cmd: 'pause' }, '*'); } catch (e) {}
        } else if (state === 'loading') {
            // если вышли до загрузки — просто абортим iframe,
            // чтобы не запустился RAF-цикл в фоне
            state = 'idle';
            iframe.src = 'about:blank';
        }
    }

    return { enter, stop };
})();