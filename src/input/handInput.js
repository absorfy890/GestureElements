/*
 * Program:  PG semestrálne zadanie — téma 9: AI a počítačová grafika
 * Modul:    input/handInput.js — vstup rukou (kamera → príznaky → gestá → zámer)
 * Autor:    Vladyslav Krykun
 * Dátum:    11.12.2026
 * Verzia:   0.1 (V1)
 * Popis:    Celý reťazec ruky v jednej triede: detekcia (HandTracker), príznaky snímku a história
 *           pohybu, rozpoznávač gest, náhľad kamery s textom na ladenie, upozornenie na málo svetla,
 *           meranie detekcie. Navonok dáva len zámer castu a udalosti (zmena fázy), ako myš.
 *           Časti nastaví main.js, keď sú k dispozícii; bez nich (tracker = null) ruka nič nerobí.
 */
import { snapshotFeatures, HandMotion } from './handFeatures.js';
import { RateMeter } from '../ui/fpsMeter.js';
import { LightHint } from '../ui/lightHint.js';

const CAST_RESULT_MS = 1000; // ako dlho ukazovať v náhľade výsledok castu (výstrel / zrušené)
const CAMERA_FRAME_MS = 1000 / 30; // trvanie jedného snímku kamery pri 30 snímkach/s
export const ELEMENT_ICON = { fire: '🔥', water: '💧' }; // živel v texte náhľadu a panela výkonu

export class HandInput {
    /** @param {HTMLElement} container  prvok pre upozornenie na málo svetla */
    constructor(container) {
        this.tracker = null;       // HandTracker; null = bez kamery/modelu → len myš
        this.delegate = null;      // 'GPU' | 'CPU' — kde beží model ruky (na zobrazenie)
        this.preview = null;       // HandPreview (náhľad kamery s bodmi); null = bez kamery
        this.previewVisible = true; // náhľad zobraziť (prepínač v GUI)
        this.gestures = null;      // GestureRecognizer (zapne sa po zatvorení About)
        this.recorder = null;      // FeatureRecorder (len vo vývojovom režime)
        this.features = null;      // príznaky posledného snímku s rukou (snapshotFeatures); null = bez ruky
        this.motion = new HandMotion(); // história pohybu ruky (V1: jedna ruka → jedna inštancia)
        this.lastState = null;     // stav ruky v minulom snímku (na výpis zmeny)
        this.castResult = null;    // { phase, element, until } — posledný výstrel / zrušenie na zobrazenie
        this.detectMeter = new RateMeter(); // detekcie za sekundu a ich trvanie
        this.lightHint = new LightHint(container); // „málo svetla“, keď kamera dáva málo snímok
    }

    /** Zámer ruky z rozpoznávača gest (aj mimo castu) alebo null. */
    get intent() {
        return this.gestures?.intent ?? null;
    }

    /**
     * Krok ruky: detekcia, príznaky, gestá, náhľad; zmenu stavu ruky vypíše do konzoly.
     * Vstup: timestamp — čas snímku v ms. Výstup: udalosť castu (zámer pri zmene fázy) alebo null.
     */
    update(timestamp) {
        if (!this.tracker) {
            return null; // bez kamery/modelu → len myš
        }
        const changed = this.tracker.update(timestamp);
        if (this.tracker.ranDetection) {
            this.detectMeter.tick(timestamp, this.tracker.detectDuration);
        }
        // Detekcia beží na každom novom snímku kamery → jej frekvencia = snímky kamery za sekundu.
        // Výnimka: pomalá detekcia (napr. CPU, > 33 ms) sama preskakuje snímky → vtedy frekvencia
        // nehovorí nič o svetle a upozornenie sa nemení (0 = „nevieme“).
        const d = this.detectMeter;
        this.lightHint.update(d.avgDuration > CAMERA_FRAME_MS ? 0 : d.perSecond, timestamp);
        this.updateFeatures(timestamp);
        const event = this.gestures?.update(timestamp, this.tracker.state, this.features, this.motion) ?? null;
        // Text sa skladá v každom snímku (mení sa aj bez nového snímku kamery: odpočet merania,
        // zobrazenie výsledku castu); HandPreview mení DOM len pri zmene textu.
        if (this.preview) {
            this.preview.root.hidden = !this.previewVisible;
        }
        this.preview?.showInfo([this.castLine(timestamp), ...this.featureLines()]);
        if (changed) {
            this.preview?.setState(this.tracker.state);
            this.preview?.draw(this.tracker.landmarks, this.tracker.connections);
            if (this.tracker.state !== this.lastState) {
                console.log(`Ruka: ${this.tracker.state}`);
                this.lastState = this.tracker.state;
            }
        }
        return event;
    }

    /**
     * Prepočíta príznaky ruky: pri novom snímku s rukou snímok príznakov + história pohybu;
     * pri strate ruky história preč (po návrate ruky nesmie vzniknúť „skok“ = falošný úder).
     * Pri 'holding' sa nič nemení — nové údaje nie sú.
     * Vstup: timestamp — čas snímku v ms. Výstup: žiadny.
     */
    updateFeatures(timestamp) {
        const t = this.tracker;
        if (t.state === 'lost') {
            this.features = null;
            this.motion.reset();
        } else if (t.ranDetection && t.state === 'tracking') {
            const { videoWidth, videoHeight } = t.video;
            this.features = snapshotFeatures(t.landmarks, videoWidth, videoHeight);
            this.motion.push(timestamp, this.features.center, this.features.size);
        }
        this.recorder?.update(timestamp, t.ranDetection ? this.recorderSample() : null);
    }

    /**
     * Zapamätá si koniec castu (ruka aj myš) — výstrel / zrušenie trvá jediný snímok, v náhľade
     * sa ukazuje ešte CAST_RESULT_MS.
     * Vstup: event — udalosť castu, timestamp — čas v ms. Výstup: žiadny.
     */
    showCastResult(event, timestamp) {
        if (event.phase === 'release' || event.phase === 'cancel') {
            this.castResult = { phase: event.phase, element: event.element, until: timestamp + CAST_RESULT_MS };
        }
    }

    /** Riadok o ruke do panela výkonu. Výstup: reťazec. */
    perfLine() {
        if (!this.tracker) {
            return 'Ruka   — (myš)';
        }
        const d = this.detectMeter;
        return `Ruka   ${d.perSecond.toFixed(0)} FPS, ${d.avgDuration.toFixed(1)} ms (${this.delegate})`;
    }

    /**
     * Riadok so stavom castu do náhľadu kamery.
     * Vstup: timestamp — čas snímku v ms. Výstup: reťazec.
     */
    castLine(timestamp) {
        const intent = this.intent;
        const icon = ELEMENT_ICON[intent?.element];
        if (intent?.phase === 'charge') {
            const bars = Math.round(intent.power * 5);
            return `cast  ${icon} zber ${'█'.repeat(bars)}${'░'.repeat(5 - bars)}`;
        }
        if (intent?.phase === 'aim') {
            return `cast  ${icon} mieri x${intent.aim.x.toFixed(2)} y${intent.aim.y.toFixed(2)}`;
        }
        if (this.castResult && timestamp < this.castResult.until) {
            return this.castResult.phase === 'release'
                ? `cast  ${ELEMENT_ICON[this.castResult.element]} VÝSTREL!`
                : 'cast  ✖ zrušené';
        }
        return 'cast  —';
    }

    /**
     * Príznaky aktuálneho snímku kamery pre FeatureRecorder (ploché čísla, ľahko sa porovnávajú).
     * Výstup: { state, open, speed, vx, vy, depth, nx, ny, nz }; bez ruky len { state }.
     */
    recorderSample() {
        const f = this.features;
        if (this.tracker.state !== 'tracking' || !f) {
            return { state: this.tracker.state };
        }
        const v = this.motion.velocity;
        return {
            state: 'tracking', open: f.openness, speed: v.speed, vx: v.x, vy: v.y,
            depth: this.motion.depthRate, nx: f.normal.x, ny: f.normal.y, nz: f.normal.z,
        };
    }

    /**
     * Príznaky ruky ako riadky textu na ladenie (zobrazuje HandPreview).
     * Výstup: pole reťazcov; bez ruky jeden riadok „ruka: —“.
     */
    featureLines() {
        const status = this.recorder?.statusLine;
        const lines = status ? [status] : [];
        const f = this.features;
        if (!f) {
            return [...lines, 'ruka: —'];
        }
        const v = this.motion.velocity;
        const n = f.normal;
        const fmt = (x) => (x >= 0 ? '+' : '') + x.toFixed(2); // so znamienkom, rovnaká šírka
        return [
            ...lines,
            `open  ${f.openness.toFixed(2)}   dlaň ${f.size.toFixed(0)} px`,
            `norm  x${fmt(n.x)} y${fmt(n.y)} z${fmt(n.z)}`,
            `rýchl x${fmt(v.x)} y${fmt(v.y)} |${v.speed.toFixed(1)}|`,
            `hĺbka ${fmt(this.motion.depthRate)} /s`,
        ];
    }
}
