/*
 * Program:  PG semestrálne zadanie — téma 9: AI a počítačová grafika
 * Modul:    world/waterWaves.js — vlny na hladine (vlnová rovnica na mriežke)
 * Autor:    Vladyslav Krykun
 * Dátum:    11.12.2026
 * Verzia:   0.1 (V1)
 * Popis:    Výška vlny a jej rýchlosť v každej bunke (rovnaká mriežka ako GroundState). Krok =
 *           vlnová rovnica metódou konečných rozdielov: bunka sa ťahá k priemeru susedov, vlna sa
 *           šíri a pomaly tlmí. Bunka bez vody je stena: sused-stena sa počíta s výškou bunky samej
 *           (nulový spád) → vlna sa od okraja kaluže odrazí. Dopad = vtlačenie hladiny okolo bodu.
 *           Nezávisí od Three.js.
 */
import { cellSquare } from './grid.js';

const WAVE_SPEED = 3.0;      // rýchlosť šírenia vlny (jednotky scény/s)
const DAMPING = 0.8;         // tlmenie (1/s): po ~3 s vlna takmer zmizne
const SETTLE = 0.4;          // pokles výšky k pokojnej hladine (1/s): vtlačenie z dopadu nezostane
const MAX_COURANT = 0.5;     // c·dt/dx najviac takto (stabilita); dlhší krok sa rozdelí na podkroky
const MIN_WATER = 0.001;     // menej vody = sucho = stena

export class WaterWaves {
    /**
     * @param {number} width     počet buniek v smere x
     * @param {number} height    počet buniek v smere z
     * @param {number} cellSize  vzdialenosť susedných buniek (jednotky scény)
     */
    constructor(width, height, cellSize) {
        this.width = width;
        this.height = height;
        this.cellSize = cellSize;
        this.wave = new Float32Array(width * height);     // výška vlny nad pokojnou hladinou
        this.velocity = new Float32Array(width * height); // ako rýchlo sa výška mení
    }

    /** Utíši hladinu (žiadne vlny). Vstup/výstup: žiadny. */
    reset() {
        this.wave.fill(0);
        this.velocity.fill(0);
    }

    /**
     * Dopad do vody: vtlačí hladinu v kruhu okolo bunky (v strede najviac); ďalej sa šíri sama.
     * Vstup: col, row — bunka (desatinné), radius — polomer (bunky), strength — hĺbka vtlačenia.
     * Výstup: žiadny.
     */
    impulse(col, row, radius, strength) {
        const { c0, c1, r0, r1 } = cellSquare(col, row, radius, this.width, this.height);
        for (let r = r0; r <= r1; r++) {
            for (let c = c0; c <= c1; c++) {
                const d = Math.hypot(c - col, r - row) / radius;
                if (d < 1) {
                    this.wave[r * this.width + c] -= strength * 0.5 * (1 + Math.cos(Math.PI * d));
                }
            }
        }
    }

    /**
     * Krok vlnovej rovnice: zrýchlenie = c² · (súčet susedov − 4 · bunka) / dx², tlmenie, posun výšky;
     * výška sa pomaly vracia k 0 (inak by po dopade hladina zostala natrvalo vtlačená).
     * Bunky bez vody sa vynulujú a pre susedov sú stenou (odraz).
     * Vstup: dt — krok času (s), water — Float32Array hĺbky vody (GroundState.water). Výstup: žiadny.
     */
    step(dt, water) {
        const steps = Math.max(1, Math.ceil((WAVE_SPEED * dt) / this.cellSize / MAX_COURANT));
        const h = dt / steps;
        const k = (WAVE_SPEED * WAVE_SPEED * h) / (this.cellSize * this.cellSize);
        const damp = Math.exp(-DAMPING * h);
        const settle = Math.exp(-SETTLE * h);
        const { width, height, wave, velocity } = this;
        for (let s = 0; s < steps; s++) {
            for (let row = 0; row < height; row++) {
                for (let col = 0; col < width; col++) {
                    const i = row * width + col;
                    if (water[i] < MIN_WATER) {
                        wave[i] = 0;
                        velocity[i] = 0;
                        continue;
                    }
                    const self = wave[i];
                    // Sused mimo mriežky alebo bez vody = stena → jeho výška = výška bunky (odraz).
                    const left = col > 0 && water[i - 1] >= MIN_WATER ? wave[i - 1] : self;
                    const right = col < width - 1 && water[i + 1] >= MIN_WATER ? wave[i + 1] : self;
                    const up = row > 0 && water[i - width] >= MIN_WATER ? wave[i - width] : self;
                    const down = row < height - 1 && water[i + width] >= MIN_WATER ? wave[i + width] : self;
                    velocity[i] = (velocity[i] + k * (left + right + up + down - 4 * self)) * damp;
                }
            }
            for (let i = 0; i < wave.length; i++) {
                wave[i] = (wave[i] + velocity[i] * h) * settle;
            }
        }
    }
}
