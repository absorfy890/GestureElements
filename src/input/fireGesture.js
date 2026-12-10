/*
 * Program:  PG semestrálne zadanie — téma 9: AI a počítačová grafika
 * Modul:    input/fireGesture.js — gesto ohňa
 * Autor:    Vladyslav Krykun
 * Dátum:    02.11.2026, samostatný modul 10.12.2026
 * Verzia:   0.2 (V1)
 * Popis:    Oheň (inšpirácia Northern Shaolin z „Avatara“ — priamy prudký úder):
 *           zber = päsť takmer nehybne; uvoľnenie = úder ku kamere s otvorením dlane;
 *           pomaly povolená päsť = vyhasnutie (zrušenie). Rozhranie gesta živlu opisuje gestures.js.
 */
import { isFist, isOpen, isStill } from './handPoses.js';

const CHARGE_MS = 400; // ako dlho držať päsť, kým je kúzlo zozbierané

// Úder = v krátkom okne (STRIKE_WINDOW_MS) nastane oboje: dlaň sa otvorí z päste
// a ruka prudko ide ku kamere. Namerané pri údere: hĺbka až +4,2, otvorenosť 0 → 0,94.
// Samotná zmena tvaru ruky hýbe hĺbkou len do ~1,2, pomalý push do ~1,0.
const STRIKE_FIST = 0.3;       // „ešte päsť“ (o niečo voľnejšie ako isFist — päsť sa pri údere uvoľňuje)
const STRIKE_DEPTH = 2.5;      // rast dlane (ln/s) = prudký pohyb ku kamere
const STRIKE_WINDOW_MS = 400;  // obe udalosti musia byť najviac takto ďaleko (≈ 6 snímok pri 16/s)

// Vyhasnutie: dlaň počas mierenia otvorená dlhšie ako FADE_MS bez úderu („oheň v pästi zhasol“).
// Nie hneď po otvorení: pri údere sa dlaň niekedy otvorí o snímku-dve skôr, než ruka
// vyrazí ku kamere → FADE_MS = STRIKE_WINDOW_MS, aby sa úder stihol rozpoznať.
const FADE_MS = STRIKE_WINDOW_MS;

export class FireGesture {
    constructor() {
        this.element = 'fire';
        // Pamäť úderu (len pri mierení): kedy bola ruka naposledy päsťou,
        // kedy naposledy prudko išla ku kamere a odkedy je dlaň otvorená (null = nie je).
        this.lastFistMs = -Infinity;
        this.lastPushMs = -Infinity;
        this.openSinceMs = null;
    }

    /** Začína zber? Päsť takmer nehybne. Vstup: features, motion. Výstup: true / false. */
    startsCharge(features, motion) {
        return isFist(features) && isStill(motion);
    }

    /**
     * Postup zberu: päsť treba držať CHARGE_MS.
     * Vstup: nowMs, startMs — začiatok zberu (ms), features, motion.
     * Výstup: 0..1, alebo null = päsť povolená skôr, než sa kúzlo zozbieralo (zrušenie).
     */
    chargeProgress(nowMs, startMs, features, motion) {
        if (!this.startsCharge(features, motion)) {
            return null;
        }
        return Math.min(1, (nowMs - startMs) / CHARGE_MS);
    }

    /** Začiatok mierenia: vynuluje pamäť úderu (mierenie začína v päsť). Vstup: nowMs. */
    startAim(nowMs) {
        this.lastFistMs = nowMs;
        this.lastPushMs = -Infinity;
        this.openSinceMs = null;
    }

    /**
     * Krok mierenia. Vstup: nowMs, aimStartMs, features, motion.
     * Výstup: 'release' (úder), 'cancel' (vyhasnutie), alebo null (mieri sa ďalej).
     */
    aimResult(nowMs, aimStartMs, features, motion) {
        this.rememberStrikeParts(nowMs, features, motion);
        if (this.isStrike(nowMs, features)) {
            return 'release';
        }
        if (this.isFaded(nowMs)) {
            return 'cancel';
        }
        return null;
    }

    /**
     * Zapamätá si časti úderu z aktuálneho snímku: či je ruka ešte päsť a či prudko ide ku kamere.
     * Obe časti nastávajú v rôznych snímkach (poradie sa líši podľa človeka) → pamätá sa čas každej.
     * Vstup: nowMs, features, motion. Výstup: žiadny.
     */
    rememberStrikeParts(nowMs, features, motion) {
        if (features.openness < STRIKE_FIST) {
            this.lastFistMs = nowMs;
        }
        if (motion.depthRate > STRIKE_DEPTH) {
            this.lastPushMs = nowMs;
        }
        // Otvorená dlaň: zapamätať začiatok (??= nastaví len prvýkrát); inak vynulovať.
        if (isOpen(features)) {
            this.openSinceMs ??= nowMs;
        } else {
            this.openSinceMs = null;
        }
    }

    /**
     * Úder: dlaň je teraz otvorená a v posledných STRIKE_WINDOW_MS bola ruka ešte päsťou
     * aj prudko išla ku kamere. Samotné otvorenie (bez pohybu) ani samotný pohyb ku kamere
     * (bez päste, napr. push vody) úder nie sú.
     */
    isStrike(nowMs, features) {
        return isOpen(features)
            && nowMs - this.lastFistMs <= STRIKE_WINDOW_MS
            && nowMs - this.lastPushMs <= STRIKE_WINDOW_MS;
    }

    /** Vyhasnutie: dlaň je pri mierení otvorená dlhšie ako FADE_MS (a úder neprišiel). */
    isFaded(nowMs) {
        return this.openSinceMs !== null && nowMs - this.openSinceMs > FADE_MS;
    }
}
