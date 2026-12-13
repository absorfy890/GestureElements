/*
 * Program:  PG semestrálne zadanie — téma 9: AI a počítačová grafika
 * Modul:    input/gestures.js — rozpoznávanie gest castu (stavový automat)
 * Autor:    Vladyslav Krykun
 * Dátum:    02.11.2026, gestá živlov oddelené 10.12.2026
 * Verzia:   0.3 (V1)
 * Popis:    Z príznakov jednej ruky (handFeatures.js) rozpoznáva cast kúzla:
 *           zber → mierenie → uvoľnenie, alebo zrušenie. Výstupom je „zámer“ (intent),
 *           nie gesto — efekty a terén nevedia nič o rukách, myš môže dávať tie isté zámery.
 *           Inštancia na ruku (pri dvoch rukách dve inštancie). Nezávisí od Three.js ani MediaPipe.
 *           Automat pozná len spoločnú gramatiku castu; čo je zber a uvoľnenie pre konkrétny
 *           živel, rozhoduje gesto živlu (fireGesture.js, waterGesture.js). Živel určuje pohyb zberu.
 *
 * Rozhranie gesta živlu (nový živel = nová trieda s týmito metódami + zápis do this.gestures):
 *   element                                          — 'fire' | 'water' | …
 *   startsCharge(features, motion)                   → true, ak sa začína zber tohto živlu
 *   chargeProgress(nowMs, startMs, features, motion) → 0..1 (1 = zozbierané), null = zrušenie
 *   startAim(nowMs)                                  — začiatok mierenia (vynulovať pamäť gesta)
 *   aimResult(nowMs, aimStartMs, features, motion)   → 'release' | 'cancel' | null (mieri sa ďalej)
 */
import { isSwipe } from './handPoses.js';
import { FireGesture } from './fireGesture.js';
import { WaterGesture } from './waterGesture.js';

const COOLDOWN_MS = 500; // po uvoľnení / zrušení sa chvíľu nový zber nezačne (ruka ešte doznieva)

/**
 * Stavy automatu (this.state):
 *   'idle'     — nič sa nedeje (aj počas COOLDOWN_MS po konci castu);
 *   'charging' — ruka robí gesto zberu niektorého živlu, power rastie 0 → 1;
 *   'aiming'   — kúzlo je pripravené, ruka mieri; čaká sa na uvoľnenie alebo zrušenie.
 * Zámer (this.intent), alebo null v stave 'idle':
 *   { hand, element, variant, phase: 'charge'|'aim'|'release'|'cancel', aim: { x, y }, power }
 *   aim — stred dlane v zrkadlovom obraze 0..1 (ako ho vidí používateľ); power — 0..1:
 *   pri zbere postup zberu, pri mierení a výstrele sila kúzla (aimPower).
 *   'release' a 'cancel' trvajú jediný snímok (udalosť), potom sa automat vráti do 'idle'.
 */
// Sila kúzla pri mierení a výstrele, kým ju nezmení modifikátor (štipka druhej ruky, koliesko myši).
export const DEFAULT_POWER = 0.5;

export class GestureRecognizer {
    /**
     * @param {'right'|'left'} hand         ktorá ruka (do zámeru; V1 len 'right')
     * @param {number}         frameWidth   šírka obrazu kamery v px (na prepočet aim na 0..1)
     * @param {number}         frameHeight  výška obrazu kamery v px
     */
    constructor(hand, frameWidth, frameHeight) {
        this.hand = hand;
        this.frameWidth = frameWidth;
        this.frameHeight = frameHeight;

        // Gestá živlov — vlastné inštancie pre túto ruku (pamäť gesta nie je zdieľaná medzi rukami).
        // Poradie = prednosť, ak by sa naraz začali dva zbery.
        this.gestures = [new FireGesture(), new WaterGesture()];
        this.active = null;            // gesto práve prebiehajúceho castu

        this.state = 'idle';
        this.power = 0;                // ako ďaleko je zber (0..1)
        this.aimPower = DEFAULT_POWER; // sila pri mierení a výstrele (nastavuje HandInput zo štipky)
        this.intent = null;
        this.stateStart = 0;           // kedy (ms) začal aktuálny stav
        this.cooldownUntil = -Infinity; // do kedy (ms) sa nový zber nezačne
    }

    /**
     * Jeden krok automatu; volá sa v každom snímku vykreslenia.
     * Vstup:  nowMs      — čas v ms;
     *         trackState — 'tracking' | 'holding' | 'lost' (HandTracker.state);
     *         features   — príznaky posledného snímku s rukou (snapshotFeatures), alebo null;
     *         motion     — HandMotion tejto ruky (rýchlosť, hĺbka, krúženie).
     * Výstup: zámer, ak sa v tomto kroku zmenila fáza (na výpis / efekty), inak null.
     *         Aktuálny zámer je vždy v this.intent.
     */
    update(nowMs, trackState, features, motion) {
        const prevPhase = this.intent?.phase ?? null;

        // Udalosti 'release' / 'cancel' trvajú jeden snímok.
        if (prevPhase === 'release' || prevPhase === 'cancel') {
            this.intent = null;
        }

        if (trackState === 'lost' || !features) {
            // Strata ruky vždy ruší rozbehnutý cast (nikdy nevystrelí omylom).
            if (this.state !== 'idle') {
                this.finish(nowMs, 'cancel');
            }
        } else if (trackState === 'tracking') {
            this.step(nowMs, features, motion);
        }
        // 'holding': ruka na chvíľu vypadla (napr. rozmazanie pri údere) → nič nemeníme, čakáme.

        const phase = this.intent?.phase ?? null;
        return phase !== prevPhase && this.intent ? this.intent : null;
    }

    /**
     * Prechody automatu pri ruke v zábere.
     * Vstup: nowMs, features, motion — ako pri update(). Výstup: žiadny.
     */
    step(nowMs, features, motion) {
        switch (this.state) {
            case 'idle':
                if (nowMs >= this.cooldownUntil) {
                    this.tryStartCharge(nowMs, features, motion);
                }
                break;
            case 'charging':
                this.stepCharge(nowMs, features, motion);
                break;
            case 'aiming':
                this.stepAim(nowMs, features, motion);
                break;
        }
        if (this.state !== 'idle') {
            this.updateIntent(features);
        }
    }

    /** Idle: ak niektoré gesto živlu začína zber, stane sa aktívnym → 'charging'. */
    tryStartCharge(nowMs, features, motion) {
        const gesture = this.gestures.find((g) => g.startsCharge(features, motion));
        if (gesture) {
            this.active = gesture;
            this.power = 0;
            this.aimPower = DEFAULT_POWER; // každý cast začína od predvolenej sily
            this.enter(nowMs, 'charging');
        }
    }

    /** Zber: postup podľa gesta; null = zrušenie, 1 = zozbierané → 'aiming'. */
    stepCharge(nowMs, features, motion) {
        const progress = this.active.chargeProgress(nowMs, this.stateStart, features, motion);
        if (progress === null) {
            this.finish(nowMs, 'cancel');
            return;
        }
        this.power = progress;
        if (progress >= 1) {
            this.enter(nowMs, 'aiming');
            this.active.startAim(nowMs);
        }
    }

    /** Mierenie: švih do strany ruší cast každého živlu; inak rozhodne gesto živlu. */
    stepAim(nowMs, features, motion) {
        const result = isSwipe(motion)
            ? 'cancel'
            : this.active.aimResult(nowMs, this.stateStart, features, motion);
        if (result) {
            this.finish(nowMs, result);
        }
    }

    /** Prejde do stavu state (začína sa mu merať čas). */
    enter(nowMs, state) {
        this.state = state;
        this.stateStart = nowMs;
    }

    /**
     * Ukončí cast: zámer dostane fázu 'release' alebo 'cancel' (na jeden snímok),
     * automat sa vráti do 'idle' a chvíľu nezačne nový zber.
     */
    finish(nowMs, phase) {
        if (this.intent) {
            this.intent = { ...this.intent, phase };
        }
        this.enter(nowMs, 'idle');
        this.cooldownUntil = nowMs + COOLDOWN_MS;
    }

    /**
     * Zámer podľa aktuálneho stavu: živel, fáza, kam sa mieri, sila.
     * Vstup: features — príznaky snímku. Výstup: žiadny (nastaví this.intent).
     */
    updateIntent(features) {
        const charging = this.state === 'charging';
        this.intent = {
            hand: this.hand,
            element: this.active.element,
            variant: 'default',
            phase: charging ? 'charge' : 'aim',
            // Zrkadlenie x → 1 − x: používateľ vidí seba ako v zrkadle, ruka doprava = mieri doprava.
            aim: { x: 1 - features.center.x / this.frameWidth, y: features.center.y / this.frameHeight },
            power: charging ? this.power : this.aimPower, // zber = len prah, silu dáva modifikátor
        };
    }
}
