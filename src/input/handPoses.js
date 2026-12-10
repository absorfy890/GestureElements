/*
 * Program:  PG semestrálne zadanie — téma 9: AI a počítačová grafika
 * Modul:    input/handPoses.js — pomenované pózy a pohyby ruky pre gestá
 * Autor:    Vladyslav Krykun
 * Dátum:    10.12.2026
 * Verzia:   0.1 (V1)
 * Popis:    Spoločné prahy a otázky „je ruka päsť / otvorená / takmer nehybná / švihla?“
 *           z príznakov ruky (handFeatures.js), aby im gestá všetkých živlov rozumeli rovnako.
 *           Nezávisí od Three.js ani MediaPipe.
 */

// Prahy podľa meraní 3b (PROGRES.md → Poznámky), s rezervou voči nameranému šumu.
const FIST_OPEN = 0.25;  // otvorenosť pod touto hodnotou = päsť (namerané 0,00–0,03)
const OPEN_HAND = 0.6;   // otvorenosť nad touto hodnotou = otvorená dlaň (namerané 0,85–0,94)
const STILL_SPEED = 1.5; // „takmer nehybne“ (dlane/s; pokoj ≤ 0,15, pomalý pohyb až 4)
// Švih do strany: pomalý pohyb do strán dával až 4 dlane/s, rýchly švih 10–14 → prah 8 je
// v strede medzery. Úder ohňa mal do strany najviac 1,7, kruh vody 3,4.
const SWIPE_SPEED = 8;

/** Päsť. Vstup: features — príznaky snímku (snapshotFeatures). Výstup: true / false. */
export function isFist(features) {
    return features.openness < FIST_OPEN;
}

/** Otvorená dlaň. Vstup: features — príznaky snímku. Výstup: true / false. */
export function isOpen(features) {
    return features.openness > OPEN_HAND;
}

/** Ruka sa takmer nehýbe (do strán). Vstup: motion — HandMotion. Výstup: true / false. */
export function isStill(motion) {
    return motion.velocity.speed < STILL_SPEED;
}

/** Prudký švih do strany (doľava aj doprava). Vstup: motion — HandMotion. Výstup: true / false. */
export function isSwipe(motion) {
    return Math.abs(motion.velocity.x) > SWIPE_SPEED;
}
