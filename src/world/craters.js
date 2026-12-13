/*
 * Program:  PG semestrálne zadanie — téma 9: AI a počítačová grafika
 * Modul:    world/craters.js — krátery (deformácia terénu)
 * Autor:    Vladyslav Krykun
 * Dátum:    11.12.2026
 * Verzia:   0.1 (V2)
 * Popis:    Dopad kúzla vyhĺbi kráter s valom okolo: zníži vrcholy zeme, výškovú mapu (balistika,
 *           heightAt) aj výšku buniek stavu zeme (voda steká do krátera). Hĺbka podľa živlu
 *           a tvrdosti zeme: piesok najhlbšie, skala len plytká jamka.
 */
import { MAX_HEIGHT } from './terrain.js';
import { cellSquare } from './grid.js';

// Najväčšia hĺbka krátera (jednotky scény) pri sile 1 na piesku podľa živlu; voda nekope.
const DEPTH = { fire: 0.6 };
const HARD_SHALLOW = 0.85;   // skala (tvrdosť 1) má hĺbku · (1 − HARD_SHALLOW)
const RADIUS = 1.3;          // polomer jamy (jednotky scény)
const RIM_WIDTH = 0.5;       // val za okrajom jamy: šírka ako podiel polomeru
const RIM_HEIGHT = 0.25;     // výška valu ako podiel hĺbky
const LOWEST = -1;           // dno nesmie klesnúť pod túto výšku (jednotky scény)

export class Craters {
    /**
     * @param {THREE.Mesh}  ground       zem (createGround) — jej vrcholy sa posúvajú
     * @param {object}      heightmap    výšková mapa { width, height, heights } (z nej číta heightAt)
     * @param {GroundState} groundState  stav zeme (elevation = výška buniek)
     * @param {Float32Array} hardness    tvrdosť zeme na bunku 0..1 (groundHardness)
     */
    constructor(ground, heightmap, groundState, hardness) {
        this.geometry = ground.geometry;
        this.heightmap = heightmap;
        this.state = groundState;
        this.hardness = hardness;
        this.originalElevation = groundState.elevation.slice(); // pre reset (krátery sú trvalé)
    }

    /**
     * Zahladí všetky krátery: výšky buniek, výškovej mapy aj vrcholov terénu ako na začiatku.
     * Vstup/výstup: žiadny.
     */
    reset() {
        const { state, heightmap, originalElevation } = this;
        const pos = this.geometry.attributes.position;
        for (let i = 0; i < originalElevation.length; i++) {
            const y = originalElevation[i];
            state.elevation[i] = y;
            heightmap.heights[i] = y / MAX_HEIGHT;
            pos.setY(i, y);
        }
        pos.needsUpdate = true;
        this.geometry.computeVertexNormals();
    }

    /**
     * Vyhĺbi kráter v mieste dopadu (ak živel kope).
     * Vstup: element — živel, x, z — miesto dopadu (svet), power — sila 0..1.
     * Výstup: tvrdosť zeme v strede dopadu 0..1 (pre úlomky), alebo null, ak sa nekopalo.
     */
    /**
     * Tvrdosť zeme v bode (piesok 0 … skala 1); mimo terénu ako skala.
     * Vstup: x, z — súradnice sveta. Výstup: číslo 0..1.
     */
    hardnessAt(x, z) {
        const i = this.state.cellAt(x, z);
        return i < 0 ? 1 : this.hardness[i];
    }

    dig(element, x, z, power) {
        const depthMax = DEPTH[element];
        if (!depthMax) {
            return null;
        }
        const { state, heightmap, hardness } = this;
        const { col, row } = state.toGrid(x, z);
        const soil = this.hardnessAt(x, z);
        const depth = depthMax * power * (1 - HARD_SHALLOW * soil);
        const outer = RADIUS * (1 + RIM_WIDTH);
        const cell = state.cellSize;
        const { c0, c1, r0, r1 } = cellSquare(col, row, outer / cell, state.width, state.height);
        const pos = this.geometry.attributes.position;
        for (let r = r0; r <= r1; r++) {
            for (let c = c0; c <= c1; c++) {
                const d = Math.hypot(c - col, r - row) * cell; // vzdialenosť od stredu (jednotky)
                if (d >= outer) {
                    continue;
                }
                const t = d / RADIUS;
                const dy = t < 1
                    ? -depth * (1 - t * t)                                          // miska jamy
                    : depth * RIM_HEIGHT * Math.sin((Math.PI * (t - 1)) / RIM_WIDTH); // val
                const i = r * state.width + c;
                const y = Math.max(LOWEST, state.elevation[i] + dy);
                state.elevation[i] = y;
                heightmap.heights[i] = y / MAX_HEIGHT;
                pos.setY(i, y);
            }
        }
        pos.needsUpdate = true;
        this.geometry.computeVertexNormals(); // nové svahy → správne svetlo
        return soil;
    }
}
