/*
 * Program:  PG semestrálne zadanie — téma 9: AI a počítačová grafika
 * Modul:    ui/settingsPanel.js — panel nastavení (lil-gui)
 * Autor:    Vladyslav Krykun
 * Dátum:    13.12.2026
 * Verzia:   0.1 (V3)
 * Popis:    Panel v pravom hornom rohu (na začiatku zbalený): rýchlosť času a pauza, preset kvality,
 *           živel myši, zobrazenie dráhy a náhľadu kamery, reset terénu (nevratné → potvrdenie).
 */
import GUI from 'lil-gui';
import { QUALITY } from '../app.js';

const START_QUALITY = 'vysoká';

/**
 * Vytvorí panel nastavení napojený na aplikáciu.
 * Vstup: app — App. Výstup: GUI (lil-gui).
 */
export function createSettingsPanel(app) {
    const gui = new GUI({ title: 'Nastavenia' });
    // Hodnoty, ktoré App nemá ako vlastnosť (preset, prepínač náhľadu) alebo ich treba prekladať.
    const settings = {
        quality: START_QUALITY,
        preview: true,
        resetTerrain() {
            if (window.confirm('Obnoviť terén? Krátery, spáleniská, voda a oheň zmiznú (nedá sa vrátiť).')) {
                app.resetTerrain();
            }
        },
    };

    const time = gui.addFolder('Čas');
    time.add(app, 'timeScale', 0.1, 3, 0.05).name('rýchlosť');
    time.add(app, 'paused').name('pauza');

    const view = gui.addFolder('Zobrazenie');
    view.add(settings, 'quality', Object.keys(QUALITY)).name('kvalita')
        .onChange((name) => app.setQuality(name));
    view.add(app, 'showTrajectory').name('dráha kúzla');
    view.add(settings, 'preview').name('náhľad kamery')
        .onChange((visible) => { app.handInput.previewVisible = visible; });

    gui.add(app.mouse, 'element', { 'oheň 🔥': 'fire', 'voda 💧': 'water' }).name('živel myši').listen();
    gui.add(settings, 'resetTerrain').name('obnoviť terén…');

    app.setQuality(START_QUALITY);
    gui.close();
    return gui;
}
