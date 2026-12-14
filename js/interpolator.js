window.InterpolatorTool = (function () {
    'use strict';

    const iframe = document.getElementById('interpolator-frame');
    let loaded = false;

    function enter() {
        // Тяжёлые OpenCV.js загружаем лениво — только при первом открытии инструмента
        if (!loaded) {
            iframe.src = 'interpolator.html';
            loaded = true;
        }
    }

    function stop() {
        // Просим страницу инструмента закрыть плеер анимации, если он открыт
        try {
            if (loaded && iframe.contentWindow) {
                iframe.contentWindow.postMessage({ type: 'interp-pause' }, '*');
            }
        } catch (e) { /* iframe ещё не загрузился — не страшно */ }
    }

    return { enter, stop };
})();
