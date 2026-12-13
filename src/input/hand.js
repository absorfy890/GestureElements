/*
 * Program:  PG semestrálne zadanie — téma 9: AI a počítačová grafika
 * Modul:    input/hand.js — sledovanie ruky (MediaPipe HandLandmarker)
 * Autor:    Vladyslav Krykun
 * Dátum:    01.11.2026
 * Verzia:   0.2 (V3)
 * Popis:    Načíta model sledovania rúk z lokálnych súborov (public/mediapipe/) a sleduje až dve
 *           ruky v čase. Nezávisí od Three.js — vracia len údaje o rukách.
 */
import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';

// Cesty k lokálnym súborom (BASE_URL = koreň aplikácie, aby fungoval aj build v podpriečinku).
const WASM_PATH = `${import.meta.env.BASE_URL}mediapipe/wasm`;
const MODEL_PATH = `${import.meta.env.BASE_URL}mediapipe/hand_landmarker.task`;

export const MAX_HANDS = 2;

/**
 * Načíta model HandLandmarker v režime VIDEO pre MAX_HANDS rúk.
 * Najprv skúsi výpočet na GPU (rýchlejší); ak zlyhá, použije CPU.
 * Vstup:  žiadny.
 * Výstup: Promise<{ landmarker: HandLandmarker|null, delegate: 'GPU'|'CPU'|null, error: string|null }>
 */
export async function loadHandLandmarker() {
    let fileset;
    try {
        fileset = await FilesetResolver.forVisionTasks(WASM_PATH);
    } catch (err) {
        return { landmarker: null, delegate: null, error: `Wasm MediaPipe sa nenačítal (${err.message}).` };
    }

    for (const delegate of ['GPU', 'CPU']) {
        try {
            const landmarker = await HandLandmarker.createFromOptions(fileset, {
                baseOptions: { modelAssetPath: MODEL_PATH, delegate },
                runningMode: 'VIDEO', // snímky idú za sebou → model sleduje ruku medzi snímkami
                numHands: MAX_HANDS,
            });
            return { landmarker, delegate, error: null };
        } catch (err) {
            console.warn(`HandLandmarker (${delegate}) zlyhal:`, err);
        }
    }
    return { landmarker: null, delegate: null, error: 'Model ruky sa nepodarilo načítať.' };
}

// Ako dlho (ms) po poslednom videní ruky ešte držať jej posledné body, kým ju vyhlásime za stratenú.
// Prekryje krátke výpadky detekcie (rozmazanie, okraj záberu) — gestá sa kvôli nim nesmú prerušiť.
const HOLD_MS = 300;
// Nová ruka sa priradí k miestu (slotu), ktoré ruka nemala, s touto „cenou“ (vzdialenosť zápästí
// v jednotkách obrazu 0..1): bližšia známa ruka má prednosť, ďalej ako NEW_HAND_COST = iná ruka.
const NEW_HAND_COST = 0.25;

/**
 * Jedna sledovaná ruka (miesto v trackeri): stav, body a označenie.
 *   state      — 'tracking' | 'holding' | 'lost' (ako pri jednej ruke, pozri HandTracker);
 *   landmarks  — 21 bodov { x, y, z } v 0..1 obrazu, alebo null;
 *   handedness — 'right' | 'left' (z pohľadu používateľa), alebo null.
 */
class TrackedHand {
    constructor() {
        this.state = 'lost';
        this.landmarks = null;
        this.handedness = null;
        this.lastSeenMs = -Infinity;   // kedy bola ruka naposledy detegovaná (ms)
        this.lastFrameHadHand = false; // bola v naposledy spracovanom snímku?
    }

    /**
     * Stav podľa času od poslednej detekcie (pozri HandTracker.update).
     * Vstup: timestampMs — čas v ms. Výstup: true, ak sa stav zmenil.
     */
    updateState(timestampMs) {
        const prev = this.state;
        const fresh = timestampMs - this.lastSeenMs < HOLD_MS;
        if (this.lastFrameHadHand && fresh) {
            this.state = 'tracking';
        } else if (fresh) {
            this.state = 'holding'; // landmarks ostávajú posledné známe
        } else {
            this.state = 'lost';
            this.landmarks = null;
            this.handedness = null;
        }
        return this.state !== prev;
    }
}

/**
 * Cena priradenia detekcie k miestu: vzdialenosť zápästí, miesto bez ruky = NEW_HAND_COST.
 * Vstup: hand — TrackedHand, landmarks — body detekcie. Výstup: číslo.
 */
function matchCost(hand, landmarks) {
    if (!hand.landmarks) {
        return NEW_HAND_COST;
    }
    const a = hand.landmarks[0];
    const b = landmarks[0];
    return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * Sledovanie rúk v čase: volá model na každý nový snímok videa a drží posledný výsledok.
 * Ruky sú v pevných miestach this.hands[0..MAX_HANDS-1]; detekcia sa priradí k miestu podľa blízkosti
 * zápästia k minulej polohe → ruka si drží miesto (aj gesto), aj keď MediaPipe zamení ľavú a pravú.
 * Stavy každej ruky (hand.state):
 *   'tracking' — ruka je v aktuálnom snímku;
 *   'holding'  — ruka práve zmizla, posledné body sa držia ešte HOLD_MS;
 *   'lost'     — ruka nie je (aj na začiatku), landmarks = null.
 * Použitie: tracker.update(čas) v každom snímku vykresľovania, potom čítať hands[i].state / landmarks / handedness.
 */
export class HandTracker {
    /**
     * @param {HandLandmarker}   landmarker  načítaný model (z loadHandLandmarker)
     * @param {HTMLVideoElement} video       prehrávajúce sa video z kamery (zo startCamera)
     */
    constructor(landmarker, video) {
        this.landmarker = landmarker;
        this.video = video;
        this.lastVideoTime = -1; // čas posledného spracovaného snímku videa (s) — len záložný spôsob

        // Nový snímok kamery: prehliadač zavolá callback presne pri každom novom snímku videa.
        // (video.currentTime pri živej kamere plynie stále, nie po snímkach → nedá sa podľa neho.)
        this.newFrame = false;
        this.useFrameCallback = typeof video.requestVideoFrameCallback === 'function';
        if (this.useFrameCallback) {
            const onFrame = () => {
                this.newFrame = true;
                video.requestVideoFrameCallback(onFrame); // callback platí len raz → znova sa prihlásiť
            };
            video.requestVideoFrameCallback(onFrame);
        }
        this.hands = Array.from({ length: MAX_HANDS }, () => new TrackedHand());

        // Na meranie výkonu: bežal model v poslednom update() a ako dlho (ms)?
        this.ranDetection = false;
        this.detectDuration = 0;

        // „Kosti“ ruky — dvojice indexov bodov { start, end }; na kreslenie (bez importu MediaPipe inde).
        this.connections = HandLandmarker.HAND_CONNECTIONS;
    }

    /** Je aspoň jedna ruka v zábere (alebo len na chvíľu vypadla)? */
    get present() {
        return this.hands.some((h) => h.state !== 'lost');
    }

    /**
     * Ak kamera dodala nový snímok, spustí na ňom detekciu; potom podľa času určí stav ruky.
     * Vstup:  timestampMs — čas v ms, ktorý stále rastie (napr. z setAnimationLoop).
     * Výstup: true, ak sa zmenili body alebo stav (treba prekresliť); inak false.
     */
    update(timestampMs) {
        let detected = false;

        // Kamera dáva ~30 snímok/s, obrazovka 60+ → ten istý snímok nespracovať dvakrát.
        this.ranDetection = this.useFrameCallback
            ? this.newFrame
            : this.video.currentTime !== this.lastVideoTime; // záloha pre staré prehliadače
        if (this.ranDetection) {
            this.newFrame = false;
            this.lastVideoTime = this.video.currentTime;
            const start = performance.now();
            detected = this.detect(timestampMs);
            this.detectDuration = performance.now() - start;
        }

        // Stav sa vyhodnocuje v každom volaní, nielen pri novom snímku:
        // ak kamera prestane posielať snímky (odpojená), ruka aj tak po HOLD_MS „vyprší“.
        // Medzi dvoma snímkami kamery sa riadi posledným spracovaným snímkom (nie „detected“),
        // inak by stav pri 60 Hz obrazovke a 30 Hz kamere blikal tracking ↔ holding.
        let changed = false;
        for (const hand of this.hands) {
            changed = hand.updateState(timestampMs) || changed;
        }
        return detected || changed;
    }

    /**
     * Spustí model na aktuálnom snímku videa. Chybu modelu zachytí (aplikácia nespadne).
     * Vstup:  timestampMs — čas snímku v ms.
     * Výstup: true, ak bola nájdená aspoň jedna ruka (priradí ich k miestam — assign).
     */
    detect(timestampMs) {
        let result;
        try {
            result = this.landmarker.detectForVideo(this.video, timestampMs);
        } catch (err) {
            console.warn('Detekcia ruky zlyhala:', err);
            return false;
        }
        this.assign(result, timestampMs);
        return result.landmarks.length > 0;
    }

    /**
     * Priradí detekcie k miestam rúk: vyskúša obe poradia a vyberie lacnejšie (súčet matchCost).
     * Označenie Left/Right z MediaPipe predpokladá zrkadlený obraz, náš nie je → prehodiť.
     * Vstup: result — výsledok detectForVideo, timestampMs — čas v ms. Výstup: žiadny.
     */
    assign(result, timestampMs) {
        const found = result.landmarks.map((landmarks, i) => ({
            landmarks,
            handedness: result.handedness[i]?.[0]?.categoryName === 'Left' ? 'right' : 'left',
        }));
        const [a, b] = this.hands;
        let order; // order[k] = index detekcie pre miesto k, alebo -1
        if (found.length === 0) {
            order = [-1, -1];
        } else if (found.length === 1) {
            order = matchCost(a, found[0].landmarks) <= matchCost(b, found[0].landmarks) ? [0, -1] : [-1, 0];
        } else {
            const straight = matchCost(a, found[0].landmarks) + matchCost(b, found[1].landmarks);
            const swapped = matchCost(a, found[1].landmarks) + matchCost(b, found[0].landmarks);
            order = straight <= swapped ? [0, 1] : [1, 0];
        }
        this.hands.forEach((hand, k) => {
            const f = found[order[k]];
            hand.lastFrameHadHand = Boolean(f);
            if (f) {
                hand.landmarks = f.landmarks;
                hand.handedness = f.handedness;
                hand.lastSeenMs = timestampMs;
            }
        });
    }
}
