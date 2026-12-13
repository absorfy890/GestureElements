/*
 * Program:  PG semestrálne zadanie — téma 9: AI a počítačová grafika
 * Modul:    cast/projectiles.js — letiace kúzla (let po dráhe a dopad)
 * Autor:    Vladyslav Krykun
 * Dátum:    11.12.2026
 * Verzia:   0.1 (V1)
 * Popis:    Kúzlo po výstrele letí po balistickej dráhe (rovnaký vzorec ako náhľad, cast/aim.js);
 *           po čase letu dopadne: efekt dopadu, špliech z kaluže, zmena zeme (GroundState.hit),
 *           kruhy na hladine. Živly nerozlišuje — všetko robí cez efekt živlu so spoločným rozhraním.
 *
 * Rozhranie efektu živlu (FireFx, WaterFx; nový živel = nová trieda s týmito metódami):
 *   element                          — názov živlu ('fire', 'water'), rovnaký ako v zámere
 *   showInHand(anchor, power, dt)    — živel v ruke počas zberu a mierenia (každý snímok)
 *   hideInHand()                     — necastuje sa tento živel
 *   launch(power) → ball             — začiatok letu; ball = údaje efektu o tejto guli
 *   fly(ball, position, velocity, dt)— guľa za letu (každý snímok)
 *   impact(ball, point, normal, hardness) — dopad gule na zem (tvrdosť zeme 0..1)
 *   update(dt, camera, viewportHeight) — krok efektu (častice, animácie)
 */
import * as THREE from 'three';
import { trajectoryAt, velocityAt } from './aim.js';
import { normalAt } from '../world/terrain.js';
import { powerScale } from '../fx/fxMath.js';

const MIN_RIPPLE = 0.5; // aj slabé kúzlo urobí na kaluži viditeľné kruhy
const STRENGTH_BY_POWER = { atZero: 0.6, atOne: 1.4 }; // úlomky a vlny podľa sily (0,5 = 1)
const DEBRIS_MAX_PUDDLE = 0.04; // hlbšia kaluž: zem pod vodou nevyletí, len voda vystrekne
const CRATER_MAX_PUDDLE = 0.15; // hlboká voda náraz utlmí: kráter plytší, od tejto hĺbky žiadny

export class Projectiles {
    /**
     * @param {object}       effects       efekty živlov podľa názvu ({ fire: FireFx, water: WaterFx })
     * @param {object}       world         svet, do ktorého kúzla dopadajú:
     *                                      { groundState, waterSurface, heightAt, craters, debris }
     */
    constructor(effects, { groundState, waterSurface, heightAt, craters, debris }) {
        this.effects = effects;
        this.groundState = groundState;
        this.waterSurface = waterSurface;
        this.heightAt = heightAt;
        this.craters = craters;
        this.debris = debris;
        this.flying = []; // { element, power, start, velocity, gravity, impact, time, t, ball }
        this.position = new THREE.Vector3();
        this.velocity = new THREE.Vector3();
        this.normal = new THREE.Vector3();
    }

    /**
     * Vypustí kúzlo na dráhu.
     * Vstup: shot — hod { start, velocity, gravity, impact, time } (z náhľadu dráhy),
     *        element — živel, power — sila 0..1. Výstup: žiadny.
     */
    launch(shot, element, power) {
        const ball = this.effects[element].launch(power);
        this.flying.push({ ...shot, element, power, t: 0, ball });
    }

    /**
     * Krok letu všetkých kúziel; dopadnuté zo zoznamu vypadnú.
     * Vstup: dt — krok času (s). Výstup: žiadny.
     */
    update(dt) {
        this.flying = this.flying.filter((p) => {
            p.t += dt;
            const fx = this.effects[p.element];
            if (p.t < p.time) {
                trajectoryAt(p.start, p.velocity, p.gravity, p.t, this.position);
                velocityAt(p.velocity, p.gravity, p.t, this.velocity);
                fx.fly(p.ball, this.position, this.velocity, dt);
                return true;
            }
            this.hit(p, fx);
            return false; // dopadlo → zo zoznamu preč
        });
    }

    /**
     * Dopad kúzla: efekt dopadu (od povrchu, nie vždy nahor), špliech vody z kaluže (efekt vody —
     * kaluž je voda, nech dopadne čokoľvek), kráter a úlomky (ak živel kope), zmena stavu zeme,
     * kruhy na hladine.
     * Vstup: p — letiace kúzlo, fx — efekt jeho živlu. Výstup: žiadny.
     */
    hit(p, fx) {
        const { x, z } = p.impact;
        normalAt(this.heightAt, x, z, this.normal);
        fx.impact(p.ball, p.impact, this.normal, this.craters.hardnessAt(x, z));
        const puddle = this.groundState.valueAt('water', x, z);
        if (puddle > 0) {
            this.effects.water.puddleSplash(p.impact, this.normal, puddle);
        }
        const damping = Math.max(0, 1 - puddle / CRATER_MAX_PUDDLE);
        const soil = damping > 0 ? this.craters.dig(p.element, x, z, p.power, damping) : null;
        this.groundState.hit(p.element, x, z, p.power);
        const strength = powerScale(p.power, STRENGTH_BY_POWER.atZero, STRENGTH_BY_POWER.atOne);
        if (soil !== null && puddle < DEBRIS_MAX_PUDDLE) {
            // Úlomky nesú teplo zeme po dopade a zotrvačnosť gule (rýchlosť v čase dopadu).
            const heat = this.groundState.valueAt('heat', x, z);
            velocityAt(p.velocity, p.gravity, p.time, this.velocity);
            this.debris.burst(p.impact, this.normal, this.velocity, soil, heat, Math.min(1, strength));
        }
        this.waterSurface.ripple(x, z, Math.max(strength, MIN_RIPPLE));
    }
}
