/*
 * Program:  PG semestrálne zadanie — téma 9: AI a počítačová grafika
 * Modul:    app.js — trieda App
 * Autor:    Vladyslav Krykun
 * Dátum:    31.10.2026
 * Verzia:   0.2 (V1)
 * Popis:    Poskladá aplikáciu (scéna, terén a jeho stav, efekty živlov, letiace kúzla, vstup
 *           rukou a myšou, ovládanie kamery) a riadi vykresľovaciu slučku a zmenu veľkosti okna.
 *           Živly nerozlišuje: efekty majú spoločné rozhranie (cast/projectiles.js).
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createRenderer, createCamera, createScene, createComposer, SKY_COLOR, SUN_POSITION } from './world/sceneSetup.js';
import {
    createGround, createHeightSampler, normalAt, groundFuel, groundElevation, groundAbsorbency,
    GROUND_SIZE, groundHardness, flatHeightmap,
} from './world/terrain.js';
import { GroundState } from './world/groundState.js';
import { GroundView } from './world/groundView.js';
import { WaterSurface } from './world/waterSurface.js';
import { Craters } from './world/craters.js';
import { AimCursor, TrajectoryLine, launchFromAim, computeTrajectory, handAnchor } from './cast/aim.js';
import { Projectiles } from './cast/projectiles.js';
import { FireFx } from './fx/fire.js';
import { WaterFx } from './fx/water.js';
import { SteamFx } from './fx/steam.js';
import { DebrisFx } from './fx/debris.js';
import { MouseInput } from './input/mouse.js';
import { HandInput, ELEMENT_ICON, powerBar } from './input/handInput.js';
import { DEFAULT_POWER } from './input/gestures.js';
import { RateMeter, PerfOverlay } from './ui/fpsMeter.js';

const MAX_DT = 0.1; // najdlhší krok simulácie (s) — po skrytí karty by inak stav „preskočil“ dlhý čas

// Presety kvality (GUI): pomer pixelov plátna, bloom, hustota častíc na zemi (plamene, dym, para).
// Cieľ ≥ 30 FPS: slabší počítač → nižší preset.
export const QUALITY = {
    nízka: { pixelRatio: 0.75, bloom: false, density: 0.4 },
    stredná: { pixelRatio: 1, bloom: true, density: 0.7 },
    vysoká: { pixelRatio: Math.min(window.devicePixelRatio, 2), bloom: true, density: 1 },
};

/**
 * Sila živlu v ruke: počas zberu rastie od 0 po predvolenú, pri mierení je to sila kúzla
 * (bez skoku na konci zberu). Vstup: intent — zámer castu. Výstup: 0..1.
 */
function shownPower(intent) {
    return intent.phase === 'charge' ? intent.power * DEFAULT_POWER : intent.power;
}

export class App {
    /**
     * @param {HTMLElement} container  prvok, do ktorého sa vloží plátno (canvas)
     * @param {object|null} heightmap  výšková mapa (loadHeightmap); null = rovná zem
     */
    constructor(container, heightmap = null) {
        heightmap ??= flatHeightmap(); // aj rovná zem má mapu → krátery menia výšku pre balistiku
        this.container = container;
        this.renderer = createRenderer();
        this.camera = createCamera(window.innerWidth / window.innerHeight);
        this.scene = createScene();
        ({ composer: this.composer, bloom: this.bloom } = createComposer(this.renderer, this.scene, this.camera));
        this.ground = createGround(heightmap);   // zem: dopadajú na ňu živly
        this.scene.add(this.ground);
        this.heightAt = createHeightSampler(heightmap); // (x, z) → výška zeme (balistika, bunky)
        // Stav zeme: bunka = vrchol terénu = pixel výškovej mapy.
        const geometry = this.ground.geometry;
        this.groundState = new GroundState(heightmap.width, heightmap.height, GROUND_SIZE, {
            fuel: groundFuel(geometry),
            elevation: groundElevation(geometry),
            absorbency: groundAbsorbency(geometry),
        });
        this.groundView = new GroundView(this.ground, this.groundState);
        this.waterSurface = new WaterSurface(this.scene, this.groundState, SUN_POSITION, SKY_COLOR);
        this.aimCursor = new AimCursor(this.scene);       // kurzor na zemi = miesto dopadu
        this.trajectory = new TrajectoryLine(this.scene); // náhľad dráhy kúzla pri mierení
        // Efekty živlov podľa názvu živlu v zámere (spoločné rozhranie, cast/projectiles.js).
        this.effects = {
            fire: new FireFx(this.scene, this.groundState),
            water: new WaterFx(this.scene, SUN_POSITION, SKY_COLOR),
        };
        // Reakcie zeme (nie živly): para nad horúcou vodou, krátery a úlomky pri dopade.
        this.steam = new SteamFx(this.scene, this.groundState);
        this.debris = new DebrisFx(this.scene, this.heightAt);
        this.craters = new Craters(this.ground, heightmap, this.groundState, groundHardness(geometry));
        this.projectiles = new Projectiles(this.effects, {
            groundState: this.groundState, waterSurface: this.waterSurface, heightAt: this.heightAt,
            craters: this.craters, debris: this.debris,
        });
        this.timer = new THREE.Timer(); // čas medzi snímkami pre animácie (od V1)
        this.lastShot = null;           // hod z posledného snímku mierenia { start, velocity, gravity, impact, time } alebo null
        // Nastavenia z GUI (ui/settingsPanel.js).
        this.timeScale = 1;          // rýchlosť simulácie (0,25 = spomalenie, 2 = zrýchlenie)
        this.paused = false;         // zastavený čas: kúzla, oheň, voda stoja; kamera a cast idú ďalej
        this.showTrajectory = true;  // náhľad dráhy pri mierení

        // Meranie výkonu: snímky vykreslenia za sekundu (cieľ ≥ 30); detekciu ruky meria HandInput.
        this.renderMeter = new RateMeter();
        this.perf = new PerfOverlay(container);

        container.appendChild(this.renderer.domElement);
        this.mouse = new MouseInput(this.renderer.domElement);
        this.handInput = new HandInput(container); // časti ruky nastaví main.js (kamera, model, gestá)

        // Ovládanie kamery myšou (ako na CV5): otáčanie, priblíženie, bez posunu pod zem.
        // Ľavé tlačidlo patrí castu → otáčanie pravým, priblíženie kolieskom (aj stredným).
        this.controls = new OrbitControls(this.camera, this.renderer.domElement);
        this.controls.mouseButtons = { LEFT: null, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE };
        this.controls.target.set(0, 0, 0);
        this.controls.enableDamping = true;
        this.controls.maxPolarAngle = Math.PI * 0.69;
        this.controls.update();

        this.onResize = this.onResize.bind(this);
        this.renderFrame = this.renderFrame.bind(this);
        window.addEventListener('resize', this.onResize);
    }

    /** Spustí vykresľovaciu slučku. Vstup: žiadny. Výstup: žiadny. */
    start() {
        this.renderer.setAnimationLoop(this.renderFrame);
    }

    // ====================================================================
    // Slučka a udalosti
    // ====================================================================

    /**
     * Jeden snímok: aktualizácia stavu a vykreslenie scény.
     * Vstup: timestamp — čas snímku v ms (dodáva setAnimationLoop).
     */
    renderFrame(timestamp) {
        this.timer.update(timestamp);
        this.onCastEvent(this.handInput.update(timestamp), timestamp);
        this.onCastEvent(this.mouse.update(timestamp), timestamp);
        // Počas castu kamera stojí: pravé tlačidlo vtedy len ruší cast, neotáča scénu.
        this.controls.enabled = !this.castIntent();
        this.controls.update();
        this.updateAim();
        // dt v rozsahu 0..MAX_DT: záporný krok (čas „dozadu“) by vyhasínanie obrátil na zahrievanie.
        // Krok sa obmedzí až po násobení rýchlosťou → zrýchlenie nerozbije stekanie ani vlny.
        const scale = this.paused ? 0 : this.timeScale;
        const dt = THREE.MathUtils.clamp(this.timer.getDelta() * scale, 0, MAX_DT);
        this.updateFx(dt);
        this.groundState.update(dt);
        this.groundView.update();
        this.waterSurface.update(dt);
        this.composer.render(dt);

        this.renderMeter.tick(timestamp);
        this.updatePerf();
    }

    /**
     * Efekty: živel v ruke počas castu (ostatné skryté), letiace kúzla, krok efektov, para a úlomky.
     * Vstup: dt — krok času (s). Výstup: žiadny.
     */
    updateFx(dt) {
        const intent = this.castIntent();
        const anchor = handAnchor(this.camera);
        for (const fx of Object.values(this.effects)) {
            if (intent?.element === fx.element) {
                fx.showInHand(anchor, shownPower(intent), dt);
            } else {
                fx.hideInHand();
            }
        }
        this.projectiles.update(dt);
        const viewportHeight = this.renderer.domElement.height;
        for (const fx of Object.values(this.effects)) {
            fx.update(dt, this.camera, viewportHeight);
        }
        this.steam.update(dt, this.camera, viewportHeight);
        this.debris.update(dt);
    }

    /**
     * Zámer práve prebiehajúceho castu (fáza charge / aim): prednosť má ruka, inak myš.
     * Výstup: zámer alebo null (nikto necastuje).
     */
    castIntent() {
        const hand = this.handInput.intent;
        if (hand && (hand.phase === 'charge' || hand.phase === 'aim')) {
            return hand;
        }
        return this.mouse.casting ? this.mouse.intent : null;
    }

    /**
     * Náhľad hodu počas castu: dráha od kotvy ruky po dopad a kurzor v mieste dopadu;
     * mimo castu (alebo bez dopadu) skryté. Vstup/výstup: žiadny.
     */
    updateAim() {
        const intent = this.castIntent();
        if (!intent) {
            this.lastShot = null;
            this.trajectory.hide();
            this.aimCursor.hide();
            return;
        }
        const { start, velocity, gravity } = launchFromAim(intent.aim, this.camera, intent.element);
        const { points, impact, time } = computeTrajectory(start, velocity, gravity, this.heightAt);
        // Výstrel (release) príde v ďalšom snímku, keď sa už nemieri → zapamätať hod.
        this.lastShot = impact ? { start, velocity, gravity, impact, time } : null;
        if (this.showTrajectory) {
            this.trajectory.show(points);
        } else {
            this.trajectory.hide();
        }
        if (impact) {
            this.aimCursor.moveTo(impact, normalAt(this.heightAt, impact.x, impact.z));
        } else {
            this.aimCursor.hide(); // kúzlo vyletí z terénu
        }
    }

    /**
     * Zmena fázy castu (z ruky aj z myši): výpis do konzoly; pri výstrele vypustí kúzlo na dráhu;
     * koniec castu ukáže náhľad ruky.
     * Vstup: event — zámer pri zmene fázy alebo null, timestamp — čas v ms. Výstup: žiadny.
     */
    onCastEvent(event, timestamp) {
        if (!event) {
            return;
        }
        if (import.meta.env.DEV) {
            console.log(`Cast: ${event.phase} (${event.element}, ${event.hand})`); // ladenie
        }
        if (event.phase === 'release' && this.lastShot) {
            this.projectiles.launch(this.lastShot, event.element, event.power);
        }
        this.handInput.showCastResult(event, timestamp);
    }

    /**
     * Nastaví preset kvality: rozlíšenie plátna, bloom, hustotu častíc.
     * Vstup: name — kľúč QUALITY. Výstup: žiadny.
     */
    setQuality(name) {
        const { pixelRatio, bloom, density } = QUALITY[name];
        this.renderer.setPixelRatio(pixelRatio);
        this.composer.setPixelRatio(pixelRatio);
        this.bloom.enabled = bloom;
        this.effects.fire.density = density;
        this.steam.density = density;
    }

    /**
     * Vráti terén do pôvodného stavu: bez kráterov, ohňa, vody, pary a vĺn. Nevratné → potvrdzuje GUI.
     * Vstup/výstup: žiadny.
     */
    resetTerrain() {
        this.craters.reset();
        this.groundState.reset();
        this.waterSurface.reset();
    }

    /** Zobrazí aktuálne merania výkonu v PerfOverlay. Vstup/výstup: žiadny. */
    updatePerf() {
        const intent = this.castIntent();
        this.perf.show([
            `Render ${this.renderMeter.perSecond.toFixed(0)} FPS`,
            this.handInput.perfLine(),
            `Myš    ${ELEMENT_ICON[this.mouse.element]} (klávesy 1 / 2)`,
            ...(intent?.phase === 'aim' ? [`Sila   ${powerBar(intent.power)}`] : []),
        ]);
    }

    /** Prispôsobí pomer strán kamery a veľkosť plátna veľkosti okna. */
    onResize() {
        this.camera.aspect = window.innerWidth / window.innerHeight;
        this.camera.updateProjectionMatrix();
        this.renderer.setSize(window.innerWidth, window.innerHeight);
        this.composer.setSize(window.innerWidth, window.innerHeight);
    }
}
