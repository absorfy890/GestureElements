/*
 * Program:  PG semestrálne zadanie — téma 9: AI a počítačová grafika
 * Modul:    fx/steam.js — para
 * Autor:    Vladyslav Krykun
 * Dátum:    11.12.2026
 * Verzia:   0.1 (V2)
 * Popis:    Para nad bunkami, kde stav zeme hlási paru (voda, ktorá zobrala teplo ohňa): mäkké
 *           sivobiele chumáče (fx/puffs.js) stúpajú, rastú a rozplývajú sa.
 */
import * as THREE from 'three';
import { ParticleSystem } from './particles.js';
import { createPuffMaterial } from './puffs.js';
import { rand } from './fxMath.js';

const CAPACITY = 1500;
const RATE_PER_STEAM = 5;  // chumáčov/s na bunku s parou 1
const RATE_MAX = 400;       // chumáčov/s spolu (strop pre výkon)
const MIN_STEAM = 0.03;     // menej pary sa nekreslí
const SIZE = { min: 0.4, max: 0.8 };
const JITTER = 0.15;        // rozptyl v rámci bunky

export class SteamFx {
    /**
     * @param {THREE.Scene} scene        scéna
     * @param {GroundState} groundState  stav zeme (veličina steam)
     */
    constructor(scene, groundState) {
        this.state = groundState;
        const material = createPuffMaterial(0xedf2f7, 0.32, 4.3); // sivobiela para
        this.particles = new ParticleSystem(scene, material, CAPACITY, { buoyancy: 1.0, drag: 1.2 });
        this.cells = new Uint32Array(groundState.steam.length); // bunky s parou (prvých count platí)
        this.debt = 0;
        this.density = 1; // násobok počtu chumáčov (preset kvality)
    }

    /**
     * Vypustí chumáče z buniek s parou a pohne časticami.
     * Vstup: dt — krok času (s), camera, viewportHeight — ako ParticleSystem.update. Výstup: žiadny.
     */
    update(dt, camera, viewportHeight) {
        const { steam } = this.state;
        let count = 0;
        let total = 0;
        for (let i = 0; i < steam.length; i++) {
            if (steam[i] > MIN_STEAM) {
                this.cells[count++] = i;
                total += steam[i];
            }
        }
        if (count === 0) {
            this.debt = 0;
        } else {
            this.debt += Math.min(RATE_MAX, total * RATE_PER_STEAM) * this.density * dt;
            const p = new THREE.Vector3();
            while (this.debt >= 1) {
                this.debt -= 1;
                const i = this.cells[Math.floor(Math.random() * count)];
                this.state.pointInCell(i, JITTER, p);
                p.y += this.state.water[i] + 0.1; // nad hladinou
                const v = { x: rand(-0.3, 0.3), y: rand(0.8, 1.6), z: rand(-0.3, 0.3) };
                this.particles.emit(p, v, rand(1.4, 3.4), rand(SIZE.min, SIZE.max));
            }
        }
        this.particles.update(dt, camera, viewportHeight);
    }
}
