window.InterpolatorTool = (function () {
    'use strict';

    const iframe = document.getElementById('interpolator-frame');
    let loaded = false;

    function enter() {
        // Тяжёлые OpenCV.js загружаем лениво — только при первом открытии инструмента
        if (!loaded) {
            iframe.src = 'interpolator.html';
            loaded = true;
            return;
        }

        // При повторном входе возобновляем плеер, если он был поставлен на паузу.
        try {
            if (iframe.contentWindow) {
                iframe.contentWindow.postMessage({ type: 'interp-resume' }, '*');
            }
        } catch (e) { /* iframe недоступен — игнорируем */ }
    }

    function stop() {
        // Просим страницу инструмента поставить плеер на паузу перед уходом.
        try {
            if (loaded && iframe.contentWindow) {
                iframe.contentWindow.postMessage({ type: 'interp-pause' }, '*');
            }
        } catch (e) { /* iframe ещё не загрузился — не страшно */ }
    }

    return { enter, stop };
})();
