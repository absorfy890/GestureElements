/*
 * Program:  PG semestrálne zadanie — téma 9: AI a počítačová grafika
 * Modul:    fx/fxMath.js — spoločné pomocné výpočty efektov
 * Autor:    Vladyslav Krykun
 * Dátum:    11.12.2026
 * Verzia:   0.1 (V1)
 * Popis:    Náhodné číslo v rozsahu, násobok podľa sily kúzla a natočenie „nahor“ do smeru normály
 *           povrchu (špliechy, záblesk).
 */
import * as THREE from 'three';

const UP = new THREE.Vector3(0, 1, 0);

/**
 * Náhodné číslo v rozsahu.
 * Vstup: a, b — hranice. Výstup: číslo z [a, b).
 */
export function rand(a, b) {
    return a + Math.random() * (b - a);
}

/**
 * Násobok podľa sily kúzla: sila 0,5 (predvolená) = 1 → stredná sila vyzerá ako doteraz;
 * k sile 0 lineárne do atZero, k sile 1 do atOne.
 * Vstup: power — sila 0..1, range — { atZero, atOne } násobok pri sile 0 a 1. Výstup: číslo.
 */
export function powerScale(power, { atZero, atOne }) {
    return power < 0.5
        ? THREE.MathUtils.lerp(atZero, 1, power * 2)
        : THREE.MathUtils.lerp(1, atOne, power * 2 - 1);
}

/**
 * Otočenie, ktoré os y natočí do smeru normály povrchu: kužeľ častíc postavený okolo osi y
 * po ňom mieri od povrchu (zo zeme nahor, zo skaly do strany).
 * Vstup: normal — THREE.Vector3 jednotková normála. Výstup: THREE.Quaternion.
 */
export function upToNormal(normal) {
    return new THREE.Quaternion().setFromUnitVectors(UP, normal);
}
