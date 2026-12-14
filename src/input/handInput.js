/*
 * Program:  PG semestrálne zadanie — téma 9: AI a počítačová grafika
 * Modul:    input/handInput.js — vstup rukou (kamera → príznaky → gestá → zámer)
 * Autor:    Vladyslav Krykun
 * Dátum:    11.12.2026
 * Verzia:   0.2 (V3)
 * Popis:    Celý reťazec rúk v jednej triede: detekcia (HandTracker, až dve ruky), pre každú ruku
 *           príznaky snímku, história pohybu a rozpoznávač gest; náhľad kamery s textom na ladenie,
 *           upozornenie na málo svetla, meranie detekcie. Navonok dáva len zámer castu a udalosti
 *           (zmena fázy), ako myš. Castuje vždy len jedna ruka (kúzelník); kým castuje, druhá nový
 *           cast nezačne (bude modifikátor — sila).
 *           Časti nastaví main.js, keď sú k dispozícii; bez nich (tracker = null) ruka nič nerobí.
 */
import { snapshotFeatures, HandMotion } from './handFeatures.js';
import { GestureRecognizer } from './gestures.js';
import { MAX_HANDS } from './hand.js';
import { RateMeter } from '../ui/fpsMeter.js';
import { LightHint } from '../ui/lightHint.js';

const CAST_RESULT_MS = 1000; // ako dlho ukazovať v náhľade výsledok castu (výstrel / zrušené)
const CAMERA_FRAME_MS = 1000 / 30; // trvanie jedného snímku kamery pri 30 snímkach/s
export const ELEMENT_ICON = { fire: '🔥', water: '💧' }; // živel v texte náhľadu a panela výkonu
const STATE_RANK = { tracking: 2, holding: 1, lost: 0 }; // rámik náhľadu podľa „najlepšej“ ruky
// Štipka druhej ruky → sila 0..1: pod CLOSED = 0, nad OPEN = 1 (pomer k veľkosti dlane, pinchRatio).
const PINCH = { closed: 0.3, open: 1.1 };
const POWER_SMOOTHING = 8; // 1/s — sila sa k štipke približuje plynulo (body ruky sa chvejú)

/** Údaje jednej ruky (rovnaký index ako HandTracker.hands): príznaky, história, gestá. */
/**
 * Štipka → sila: pod PINCH.closed = 0, nad PINCH.open = 1, medzi lineárne.
 * Vstup: pinch — pomer štipky (pinchRatio). Výstup: 0..1.
 */
function pinchPower(pinch) {
    return Math.min(1, Math.max(0, (pinch - PINCH.closed) / (PINCH.open - PINCH.closed)));
}

/**
 * Pásik z 5 dielikov, napr. „███░░“.
 * Vstup: value — 0..1. Výstup: reťazec.
 */
function bar(value) {
    const filled = Math.round(value * 5);
    return `${'█'.repeat(filled)}${'░'.repeat(5 - filled)}`;
}

/**
 * Sila ako pásik a číslo, napr. „███░░ 0.62“.
 * Vstup: power — 0..1. Výstup: reťazec.
 */
export function powerBar(power) {
    return `${bar(power)} ${power.toFixed(2)}`;
}

class HandSlot {
    constructor() {
        this.features = null;           // príznaky posledného snímku s rukou (snapshotFeatures); null = bez ruky
        this.motion = new HandMotion(); // história pohybu tejto ruky
        this.gestures = null;           // GestureRecognizer tejto ruky (zapne sa po zatvorení About)
        this.lastState = null;          // stav ruky v minulom snímku (na výpis zmeny)
    }

    /** Castuje táto ruka (zber alebo mierenie)? */
    get casting() {
        return Boolean(this.gestures) && this.gestures.state !== 'idle';
    }
}

export class HandInput {
    /** @param {HTMLElement} container  prvok pre upozornenie na málo svetla */
    constructor(container) {
        this.tracker = null;       // HandTracker; null = bez kamery/modelu → len myš
        this.delegate = null;      // 'GPU' | 'CPU' — kde beží model ruky (na zobrazenie)
        this.preview = null;       // HandPreview (náhľad kamery s bodmi); null = bez kamery
        this.previewVisible = true; // náhľad zobraziť (prepínač v GUI)
        this.recorder = null;      // FeatureRecorder (len vo vývojovom režime)
        this.slots = Array.from({ length: MAX_HANDS }, () => new HandSlot());
        this.lastTimestamp = null; // čas minulého update (ms) — krok vyhladenia sily
        this.castResult = null;    // { phase, element, until } — posledný výstrel / zrušenie na zobrazenie
        this.detectMeter = new RateMeter(); // detekcie za sekundu a ich trvanie
        this.lightHint = new LightHint(container); // „málo svetla“, keď kamera dáva málo snímok
    }

    /**
     * Zapne rozpoznávanie gest: každá ruka dostane vlastný rozpoznávač.
     * Vstup: frameWidth, frameHeight — rozmery obrazu kamery (px). Výstup: žiadny.
     */
    enableGestures(frameWidth, frameHeight) {
        for (const slot of this.slots) {
            slot.gestures = new GestureRecognizer('right', frameWidth, frameHeight);
        }
    }

    /** Index ruky, ktorá práve castuje (kúzelník), alebo −1. */
    get casterIndex() {
        return this.slots.findIndex((s) => s.casting);
    }

    /** Zámer kúzelníka (aj udalosť release / cancel v jej snímku) alebo null. */
    get intent() {
        return this.slots.find((s) => s.gestures?.intent)?.gestures.intent ?? null;
    }

    /** Ruka na ladiace výpisy: kúzelník, inak prvá ruka v zábere, inak prvá. Výstup: index. */
    get mainIndex() {
        const caster = this.casterIndex;
        if (caster >= 0) {
            return caster;
        }
        return Math.max(0, this.tracker?.hands.findIndex((h) => h.state !== 'lost') ?? 0);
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
        this.updateModifierPower(timestamp);
        const event = this.updateGestures(timestamp);
        // Text sa skladá v každom snímku (mení sa aj bez nového snímku kamery: odpočet merania,
        // zobrazenie výsledku castu); HandPreview mení DOM len pri zmene textu.
        if (this.preview) {
            this.preview.root.hidden = !this.previewVisible;
        }
        this.preview?.showInfo([this.castLine(timestamp), ...this.featureLines()]);
        if (changed) {
            this.updatePreview();
        }
        this.tracker.hands.forEach((hand, i) => {
            if (hand.state !== this.slots[i].lastState) {
                if (import.meta.env.DEV) {
                    console.log(`Ruka ${i + 1}: ${hand.state}`); // ladenie
                }
                this.slots[i].lastState = hand.state;
            }
        });
        return event;
    }

    /**
     * Prepočíta príznaky každej ruky: pri novom snímku s rukou snímok príznakov + história pohybu;
     * pri strate ruky história preč (po návrate ruky nesmie vzniknúť „skok“ = falošný úder).
     * Pri 'holding' sa nič nemení — nové údaje nie sú.
     * Vstup: timestamp — čas snímku v ms. Výstup: žiadny.
     */
    updateFeatures(timestamp) {
        const t = this.tracker;
        const { videoWidth, videoHeight } = t.video;
        t.hands.forEach((hand, i) => {
            const slot = this.slots[i];
            if (hand.state === 'lost') {
                slot.features = null;
                slot.motion.reset();
            } else if (t.ranDetection && hand.state === 'tracking') {
                slot.features = snapshotFeatures(hand.landmarks, videoWidth, videoHeight, hand.handedness);
                slot.motion.push(timestamp, slot.features.center, slot.features.size);
            }
        });
        this.recorder?.update(timestamp, t.ranDetection ? this.recorderSample() : null);
    }

    /**
     * Druhá ruka (modifikátor) počas mierenia: štipka → sila kúzla kúzelníka, plynulo.
     * Bez druhej ruky sila ostáva (na začiatku castu DEFAULT_POWER).
     * Vstup: timestamp — čas v ms. Výstup: žiadny (mení aimPower rozpoznávača kúzelníka).
     */
    updateModifierPower(timestamp) {
        const dt = this.lastTimestamp === null ? 0 : (timestamp - this.lastTimestamp) / 1000;
        this.lastTimestamp = timestamp;
        const caster = this.casterIndex;
        const modifier = this.slots.find((s, i) => i !== caster && s.features);
        if (caster < 0 || !modifier) {
            return;
        }
        const target = pinchPower(modifier.features.pinch);
        const g = this.slots[caster].gestures;
        g.aimPower += (target - g.aimPower) * Math.min(1, POWER_SMOOTHING * dt);
    }

    /**
     * Krok rozpoznávačov gest. Kým jedna ruka castuje, ostatné sa nepýtajú (nezačnú druhý cast).
     * Vstup: timestamp — čas v ms. Výstup: udalosť castu (zmena fázy) alebo null.
     */
    updateGestures(timestamp) {
        let event = null;
        this.tracker.hands.forEach((hand, i) => {
            const slot = this.slots[i];
            const caster = this.casterIndex;
            if (!slot.gestures || (caster >= 0 && caster !== i)) {
                return;
            }
            slot.gestures.hand = hand.handedness ?? slot.gestures.hand;
            event = slot.gestures.update(timestamp, hand.state, slot.features, slot.motion) ?? event;
        });
        return event;
    }

    /** Prekreslí náhľad: rámik podľa najlepšej ruky, body všetkých rúk (kúzelník zvýraznený). */
    updatePreview() {
        const hands = this.tracker.hands;
        const best = hands.reduce((a, h) => (STATE_RANK[h.state] > STATE_RANK[a] ? h.state : a), 'lost');
        this.preview?.setState(best);
        const caster = this.casterIndex;
        this.preview?.draw(
            hands.map((h, i) => ({ landmarks: h.landmarks, holding: h.state === 'holding', caster: i === caster })),
            this.tracker.connections,
        );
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
            return `cast  ${icon} zber ${bar(intent.power)}`;
        }
        if (intent?.phase === 'aim') {
            return `cast  ${icon} mieri, sila ${powerBar(intent.power)}`;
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
     * Výstup: { state, open, speed, vx, vy, depth, nx, ny, nz, pinch }; bez ruky len { state }.
     */
    recorderSample() {
        const i = this.mainIndex;
        const { features: f, motion } = this.slots[i];
        const state = this.tracker.hands[i].state;
        if (state !== 'tracking' || !f) {
            return { state };
        }
        const v = motion.velocity;
        return {
            state: 'tracking', open: f.openness, speed: v.speed, vx: v.x, vy: v.y,
            depth: motion.depthRate, nx: f.normal.x, ny: f.normal.y, nz: f.normal.z, pinch: f.pinch,
        };
    }

    /**
     * Príznaky hlavnej ruky (mainIndex) ako riadky textu na ladenie (zobrazuje HandPreview).
     * Výstup: pole reťazcov; bez ruky jeden riadok „ruka: —“.
     */
    featureLines() {
        const status = this.recorder?.statusLine;
        const lines = status ? [status] : [];
        const { features: f, motion } = this.slots[this.mainIndex];
        if (!f) {
            return [...lines, 'ruka: —'];
        }
        const v = motion.velocity;
        const n = f.normal;
        const fmt = (x) => (x >= 0 ? '+' : '') + x.toFixed(2); // so znamienkom, rovnaká šírka
        return [
            ...lines,
            `open  ${f.openness.toFixed(2)}   dlaň ${f.size.toFixed(0)} px   štipka ${f.pinch.toFixed(2)}`,
            `norm  x${fmt(n.x)} y${fmt(n.y)} z${fmt(n.z)}`,
            `rýchl x${fmt(v.x)} y${fmt(v.y)} |${v.speed.toFixed(1)}|`,
            `hĺbka ${fmt(motion.depthRate)} /s`,
        ];
    }
}
