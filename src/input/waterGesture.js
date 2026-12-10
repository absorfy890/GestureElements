/*
 * Program:  PG semestrálne zadanie — téma 9: AI a počítačová grafika
 * Modul:    input/waterGesture.js — gesto vody
 * Autor:    Vladyslav Krykun
 * Dátum:    10.12.2026
 * Verzia:   0.1 (V1)
 * Popis:    Voda (inšpirácia tai-chi z „Avatara“ — plynulý pohyb): zber = kruh otvorenou dlaňou
 *           (HandMotion.turning), uvoľnenie = push ku kamere, zovretá päsť = „rozdrvená“ voda
 *           (zrušenie). Rozhranie gesta živlu opisuje gestures.js.
 */
import { isFist, isOpen, isStill } from './handPoses.js';

// Kruh. Namerané (3b): kruh dlaňou rýchlosť do 3,4, otvorenosť 0,85–0,92; pokoj ≤ 0,15.
const CIRCLE_MIN_SPEED = 0.8;              // pomalší pohyb sa za krúženie nepočíta (dlane/s)
const CIRCLE_WINDOW_MS = 2000;             // celý kruh najviac za 2 s
const CIRCLE_START = Math.PI / 2;          // od 90° oblúka začína zber (kratší = bežný pohyb ruky)
const CIRCLE_FULL = Math.PI * 300 / 180;   // pri 300° je voda zozbieraná

// Push: dlaň za PUSH_WINDOW_MS narastie aspoň PUSH_GROWTH-krát (ruka prudko ku kamere) a do strany
// sa takmer nehýbe. Kruh mení veľkosť dlane podobne (hĺbka ±1,0 ako pri pushi), ale ide do strany
// až 3,4 → rýchlosť do strany ich rozlíši. Prvých AIM_SETTLE_MS mierenia sa push nehľadá:
// ruka ešte dobieha z kruhu. Zmena tvaru ruky by tiež hýbala veľkosťou, ale dlaň je stále otvorená.
const PUSH_GROWTH = 1.2;
const PUSH_WINDOW_MS = 250;
const AIM_SETTLE_MS = 300;

export class WaterGesture {
    constructor() {
        this.element = 'water';
    }

    /** Začína zber? Otvorená dlaň už krúži aspoň CIRCLE_START. Vstup: features, motion. */
    startsCharge(features, motion) {
        return isOpen(features) && this.isCircleStarted(motion);
    }

    /**
     * Postup zberu = dokrúžený oblúk / CIRCLE_FULL.
     * Vstup: nowMs, startMs, features, motion.
     * Výstup: 0..1, alebo null = kruh prerušený (ruka zastala, obrátila sa) alebo päsť (zrušenie).
     */
    chargeProgress(nowMs, startMs, features, motion) {
        if (isFist(features) || !this.isCircleStarted(motion)) {
            return null;
        }
        return Math.min(1, this.circle(motion) / CIRCLE_FULL);
    }

    /** Začiatok mierenia: voda si nič nepamätá. */
    startAim() {}

    /**
     * Krok mierenia. Vstup: nowMs, aimStartMs — začiatok mierenia (ms), features, motion.
     * Výstup: 'release' (push), 'cancel' (päsť), alebo null (mieri sa ďalej).
     */
    aimResult(nowMs, aimStartMs, features, motion) {
        if (isFist(features)) {
            return 'cancel';
        }
        if (nowMs - aimStartMs > AIM_SETTLE_MS && this.isPush(features, motion)) {
            return 'release';
        }
        return null;
    }

    /** Dokrúžený oblúk (radiány, bez ohľadu na smer krúženia) za posledných CIRCLE_WINDOW_MS. */
    circle(motion) {
        return Math.abs(motion.turning(CIRCLE_WINDOW_MS, CIRCLE_MIN_SPEED));
    }

    /** Ruka krúži aspoň CIRCLE_START. */
    isCircleStarted(motion) {
        return this.circle(motion) >= CIRCLE_START;
    }

    /** Push: otvorená dlaň rýchlo rastie (ku kamere) a takmer sa nehýbe do strany. */
    isPush(features, motion) {
        return isOpen(features)
            && isStill(motion)
            && motion.sizeGrowth(PUSH_WINDOW_MS) >= PUSH_GROWTH;
    }
}
