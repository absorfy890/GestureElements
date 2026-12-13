/*
 * Program:  PG semestrálne zadanie — téma 9: AI a počítačová grafika
 * Modul:    world/grid.js — pomocné funkcie mriežky buniek
 * Autor:    Vladyslav Krykun
 * Dátum:    11.12.2026
 * Verzia:   0.1 (V1)
 * Popis:    Spoločné výpočty nad mriežkou buniek (GroundState, WaterWaves, Craters). Nezávisí od Three.js.
 */

/**
 * Štvorec buniek, ktorý obsahuje kruh okolo bodu, orezaný na okraje mriežky — stačí prejsť len
 * tieto bunky, nie celú mriežku.
 * Vstup: col, row — stred kruhu (bunky, desatinné), radius — polomer (bunky),
 *        width, height — rozmery mriežky.
 * Výstup: { c0, c1, r0, r1 } — prvý a posledný stĺpec a riadok (vrátane).
 */
export function cellSquare(col, row, radius, width, height) {
    return {
        c0: Math.max(0, Math.ceil(col - radius)),
        c1: Math.min(width - 1, Math.floor(col + radius)),
        r0: Math.max(0, Math.ceil(row - radius)),
        r1: Math.min(height - 1, Math.floor(row + radius)),
    };
}

/**
 * Susedia bunky (vľavo, vpravo, hore, dole); za okrajom mriežky sused nie je.
 * Vstup: i — index bunky, width, height — rozmery mriežky, out — pole na indexy susedov (dĺžka 4).
 * Výstup: počet susedov (2..4); out[0 .. počet − 1] = ich indexy.
 */
export function cellNeighbors(i, width, height, out) {
    const col = i % width;
    const row = (i - col) / width;
    let count = 0;
    if (col > 0) out[count++] = i - 1;
    if (col < width - 1) out[count++] = i + 1;
    if (row > 0) out[count++] = i - width;
    if (row < height - 1) out[count++] = i + width;
    return count;
}
