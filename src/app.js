/*
 * Program:  PG semestrálne zadanie — téma 9: AI a počítačová grafika
 * Modul:    app.js — trieda App
 * Autor:    Vladyslav Krykun
 * Dátum:    31.10.2026
 * Verzia:   0.1 (V0)
 * Popis:    Drží renderer, scénu, kameru a ovládanie kamery myšou;
 *           riadi vykresľovaciu slučku a zmenu veľkosti okna.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createRenderer, createCamera, createScene } from './world/sceneSetup.js';
import {
    createGround, createHeightSampler, normalAt, groundFuel, groundElevation, groundAbsorbency,
    GROUND_SIZE, FLAT_SEGMENTS,
} from './world/terrain.js';
import { GroundState } from './world/groundState.js';
import { GroundView } from './world/groundView.js';
import { WaterSurface } from './world/waterSurface.js';
import { AimCursor, TrajectoryLine, launchFromAim, computeTrajectory, trajectoryAt, velocityAt, handAnchor } from './cast/aim.js';
import { FireFx } from './fx/fire.js';
import { WaterFx } from './fx/water.js';
import { MouseInput } from './input/mouse.js';
import { RateMeter, PerfOverlay } from './ui/fpsMeter.js';
import { snapshotFeatures, HandMotion } from './input/handFeatures.js';
import { LightHint } from './ui/lightHint.js';

const CAST_RESULT_MS = 1000; // ako dlho ukazovať v náhľade výsledok castu (výstrel / zrušené)
const CAMERA_FRAME_MS = 1000 / 30; // trvanie jedného snímku kamery pri 30 snímkach/s
const ELEMENT_ICON = { fire: '🔥', water: '💧' }; // živel v texte náhľadu a panela výkonu
const MAX_DT = 0.1; // najdlhší krok simulácie (s) — po skrytí karty by inak stav „preskočil“ dlhý čas

export class App {
    /**
     * @param {HTMLElement} container  prvok, do ktorého sa vloží plátno (canvas)
     * @param {object|null} heightmap  výšková mapa (loadHeightmap); null = rovná zem
     */
    constructor(container, heightmap = null) {
        this.container = container;
        this.renderer = createRenderer();
        this.camera = createCamera(window.innerWidth / window.innerHeight);
        this.scene = createScene();
        this.ground = createGround(heightmap);   // zem: dopadajú na ňu živly
        this.scene.add(this.ground);
        this.heightAt = createHeightSampler(heightmap); // (x, z) → výška zeme (balistika, bunky)
        // Stav zeme: bunka = vrchol terénu (rovná zem má rovnako FLAT_SEGMENTS + 1 vrcholov).
        const cells = heightmap ?? { width: FLAT_SEGMENTS + 1, height: FLAT_SEGMENTS + 1 };
        const geometry = this.ground.geometry;
        this.groundState = new GroundState(cells.width, cells.height, GROUND_SIZE, {
            fuel: groundFuel(geometry),
            elevation: groundElevation(geometry),
            absorbency: groundAbsorbency(geometry),
        });
        this.groundView = new GroundView(this.ground, this.groundState);
        this.waterSurface = new WaterSurface(this.scene, this.groundState,
            this.scene.getObjectByName('sun').position, this.scene.background);
        this.aimCursor = new AimCursor(this.scene);       // kurzor na zemi = miesto dopadu
        this.trajectory = new TrajectoryLine(this.scene); // náhľad dráhy kúzla pri mierení
        this.fire = new FireFx(this.scene);               // efekt ohňa (častice)
        this.water = new WaterFx(this.scene, this.scene.getObjectByName('sun').position, this.scene.background);             // efekt vody (guľa + kvapky)
        this.timer = new THREE.Timer(); // čas medzi snímkami pre animácie (od V1)
        this.hand = null;               // HandTracker; null = bez kamery/modelu → len myš
        this.preview = null;            // HandPreview (náhľad kamery s bodmi); null = bez kamery
        this.lastHandState = null;      // stav ruky v minulom snímku (na výpis zmeny)
        this.handDelegate = null;       // 'GPU' | 'CPU' — kde beží model ruky (na zobrazenie)
        this.handFeatures = null;       // príznaky posledného snímku s rukou (snapshotFeatures); null = bez ruky
        this.handMotion = new HandMotion(); // história pohybu ruky (V1: jedna ruka → jedna inštancia)
        this.recorder = null;           // FeatureRecorder (len vo vývojovom režime, nastaví main.js)
        this.gestures = null;           // GestureRecognizer (nastaví main.js, keď je ruka); null = len myš
        this.castResult = null;         // { phase, until } — posledné uvoľnenie / zrušenie na zobrazenie
        this.lastShot = null;           // hod z posledného snímku mierenia { start, velocity, gravity, impact, time } alebo null
        this.projectiles = [];          // letiace kúzla { element, power, start, velocity, gravity, impact, time, t, ball (voda) }

        // Meranie výkonu: snímky vykreslenia a detekcie ruky za sekundu (cieľ ≥ 30).
        this.renderMeter = new RateMeter();
        this.detectMeter = new RateMeter();
        this.perf = new PerfOverlay(container);
        this.lightHint = new LightHint(container); // „málo svetla“, keď kamera dáva málo snímok

        container.appendChild(this.renderer.domElement);
        this.mouse = new MouseInput(this.renderer.domElement);

        // Ovládanie kamery myšou (ako na CV5): otáčanie, priblíženie, bez posunu pod zem.
        // Ľavé tlačidlo patrí castu → otáčanie pravým, priblíženie kolieskom (aj stredným).
        this.controls = new OrbitControls(this.camera, this.renderer.domElement);
        this.controls.mouseButtons = { LEFT: null, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE };
        this.controls.target.set(0, 0, 0);
        this.controls.enableDamping = true;
        this.controls.maxPolarAngle = Math.PI * 0.49;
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
        this.updateHand(timestamp);
        this.updateMouse(timestamp);
        // Počas castu kamera stojí: pravé tlačidlo vtedy len ruší cast, neotáča scénu.
        this.controls.enabled = !this.castIntent();
        this.controls.update();
        this.updateAim();
        // dt v rozsahu 0..MAX_DT: záporný krok (čas „dozadu“) by vyhasínanie obrátil na zahrievanie.
        const dt = THREE.MathUtils.clamp(this.timer.getDelta(), 0, MAX_DT);
        this.updateFx(dt);
        this.groundState.update(dt);
        this.groundView.update();
        this.waterSurface.update(dt);
        this.renderer.render(this.scene, this.camera);

        this.renderMeter.tick(timestamp);
        this.updatePerf();
    }

    /**
     * Efekty: oheň / voda v ruke počas castu, letiace kúzla, plamene horiacej zeme, pohyb častíc.
     * Vstup: dt — krok času (s). Výstup: žiadny.
     */
    updateFx(dt) {
        const intent = this.castIntent();
        if (intent?.element === 'fire') {
            this.fire.handFlame(handAnchor(this.camera), intent.power, dt);
        }
        if (intent?.element === 'water') {
            this.water.handWater(handAnchor(this.camera), intent.power);
        } else {
            this.water.hideHandWater();
        }
        this.updateProjectiles(dt);
        this.fire.groundFlames(this.groundState, this.heightAt, dt);
        const viewportHeight = this.renderer.domElement.height;
        this.fire.update(dt, this.camera, viewportHeight);
        this.water.update(dt, this.camera, viewportHeight);
    }

    /**
     * Let kúziel po dráhe: poloha z trajectoryAt (rovnaký vzorec ako náhľad); po čase letu
     * záblesk a dopad na zem (groundState.hit). Vstup: dt — krok času (s). Výstup: žiadny.
     */
    updateProjectiles(dt) {
        const pos = new THREE.Vector3();
        const vel = new THREE.Vector3();
        const normal = new THREE.Vector3();
        this.projectiles = this.projectiles.filter((p) => {
            p.t += dt;
            if (p.t < p.time) {
                trajectoryAt(p.start, p.velocity, p.gravity, p.t, pos);
                if (p.element === 'fire') {
                    this.fire.fireball(pos, p.power, dt);
                } else {
                    velocityAt(p.velocity, p.gravity, p.t, vel);
                    this.water.flyBall(p.ball, pos, vel, dt);
                }
                return true;
            }
            normalAt(this.heightAt, p.impact.x, p.impact.z, normal); // špliech od povrchu, nie vždy nahor
            const puddle = this.groundState.waterAt(p.impact.x, p.impact.z); // dopad do kaluže → väčší špliech
            if (p.element === 'fire') {
                this.fire.burst(p.impact, normal, p.power);
                this.water.splashDrops(p.impact, normal, 0, puddle); // len voda z kaluže
            } else {
                this.water.splash(p.ball, p.impact, normal, p.power, puddle);
            }
            this.groundState.hit(p.element, p.impact.x, p.impact.z, p.power);
            this.waterSurface.ripple(p.impact.x, p.impact.z, Math.max(p.power, 0.5)); // kruhy na kaluži
            return false; // dopadlo → zo zoznamu preč
        });
    }

    /**
     * Zámer práve prebiehajúceho castu (fáza charge / aim): prednosť má ruka, inak myš.
     * Výstup: zámer alebo null (nikto necastuje).
     */
    castIntent() {
        const hand = this.gestures?.intent;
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
        this.trajectory.show(points);
        if (impact) {
            this.aimCursor.moveTo(impact, normalAt(this.heightAt, impact.x, impact.z));
        } else {
            this.aimCursor.hide(); // kúzlo vyletí z terénu
        }
    }

    /** Zobrazí aktuálne merania výkonu v PerfOverlay. Vstup/výstup: žiadny. */
    updatePerf() {
        const lines = [`Render ${this.renderMeter.perSecond.toFixed(0)} FPS`];
        if (this.hand) {
            const d = this.detectMeter;
            lines.push(`Ruka   ${d.perSecond.toFixed(0)} FPS, ${d.avgDuration.toFixed(1)} ms (${this.handDelegate})`);
        } else {
            lines.push('Ruka   — (myš)');
        }
        lines.push(`Myš    ${ELEMENT_ICON[this.mouse.element]} (klávesy 1 / 2)`);
        this.perf.show(lines);
    }

    /**
     * Spustí detekciu ruky (ak je kamera aj model), prekreslí náhľad (stav + body)
     * a vypíše do konzoly zmenu stavu ruky.
     * Vstup: timestamp — čas snímku v ms. Výstup: žiadny.
     */
    updateHand(timestamp) {
        if (!this.hand) {
            return; // bez kamery/modelu → len myš
        }
        const changed = this.hand.update(timestamp);
        if (this.hand.ranDetection) {
            this.detectMeter.tick(timestamp, this.hand.detectDuration);
        }
        // Detekcia beží na každom novom snímku kamery → jej frekvencia = snímky kamery za sekundu.
        // Výnimka: pomalá detekcia (napr. CPU, > 33 ms) sama preskakuje snímky → vtedy frekvencia
        // nehovorí nič o svetle a upozornenie sa nemení (0 = „nevieme“).
        const d = this.detectMeter;
        this.lightHint.update(d.avgDuration > CAMERA_FRAME_MS ? 0 : d.perSecond, timestamp);
        this.updateHandFeatures(timestamp);
        this.updateGestures(timestamp);
        // Text sa skladá v každom snímku (mení sa aj bez nového snímku kamery: odpočet merania,
        // zobrazenie výsledku castu); HandPreview mení DOM len pri zmene textu.
        this.preview?.showInfo([this.castLine(timestamp), ...this.handFeatureLines()]);
        if (!changed) {
            return; // nezmenili sa body ani stav → body netreba prekresľovať
        }
        this.preview?.setState(this.hand.state);
        this.preview?.draw(this.hand.landmarks, this.hand.connections);

        if (this.hand.state !== this.lastHandState) {
            console.log(`Ruka: ${this.hand.state}`);
            this.lastHandState = this.hand.state;
        }
    }

    /**
     * Prepočíta príznaky ruky: pri novom snímku s rukou snímok príznakov + história pohybu;
     * pri strate ruky história preč (po návrate ruky nesmie vzniknúť „skok“ = falošný úder).
     * Pri 'holding' sa nič nemení — nové údaje nie sú.
     * Vstup: timestamp — čas snímku v ms. Výstup: žiadny.
     */
    updateHandFeatures(timestamp) {
        if (this.hand.state === 'lost') {
            this.handFeatures = null;
            this.handMotion.reset();
        } else if (this.hand.ranDetection && this.hand.state === 'tracking') {
            const { videoWidth, videoHeight } = this.hand.video;
            this.handFeatures = snapshotFeatures(this.hand.landmarks, videoWidth, videoHeight);
            this.handMotion.push(timestamp, this.handFeatures.center, this.handFeatures.size);
        }
        this.recorder?.update(timestamp, this.hand.ranDetection ? this.recorderSample() : null);
    }

    /**
     * Krok rozpoznávača gest; zmenu fázy castu vypíše do konzoly a zapamätá si koniec castu
     * (uvoľnenie / zrušenie trvá jediný snímok → v náhľade sa ukazuje ešte CAST_RESULT_MS).
     * Vstup: timestamp — čas snímku v ms. Výstup: žiadny.
     */
    updateGestures(timestamp) {
        if (!this.gestures) {
            return;
        }
        const event = this.gestures.update(timestamp, this.hand.state, this.handFeatures, this.handMotion);
        this.onCastEvent(event, timestamp);
    }

    /**
     * Krok castu myšou (záložný vstup). Vstup: timestamp — čas snímku v ms. Výstup: žiadny.
     */
    updateMouse(timestamp) {
        this.onCastEvent(this.mouse.update(timestamp), timestamp);
    }

    /**
     * Zmena fázy castu (z ruky aj z myši): výpis do konzoly; pri výstrele vypustí kúzlo na dráhu
     * (dopad v updateProjectiles); pri konci castu si zapamätá výsledok
     * (uvoľnenie / zrušenie trvá jediný snímok → v náhľade sa ukazuje ešte CAST_RESULT_MS).
     * Vstup: event — zámer pri zmene fázy alebo null, timestamp — čas v ms. Výstup: žiadny.
     */
    onCastEvent(event, timestamp) {
        if (!event) {
            return;
        }
        console.log(`Cast: ${event.phase} (${event.element}, ${event.hand})`);
        if (event.phase === 'release' && this.lastShot) {
            const shot = { ...this.lastShot, element: event.element, power: event.power, t: 0 };
            if (shot.element === 'water') {
                shot.ball = this.water.launchBall(); // guľa vody je vlastný mesh
            }
            this.projectiles.push(shot);
        }
        if (event.phase === 'release' || event.phase === 'cancel') {
            this.castResult = { phase: event.phase, element: event.element, until: timestamp + CAST_RESULT_MS };
        }
    }

    /**
     * Riadok so stavom castu do náhľadu kamery.
     * Vstup: timestamp — čas snímku v ms. Výstup: reťazec.
     */
    castLine(timestamp) {
        const intent = this.gestures?.intent;
        const icon = ELEMENT_ICON[intent?.element];
        if (intent?.phase === 'charge') {
            const bars = Math.round(intent.power * 5);
            return `cast  ${icon} zber ${'█'.repeat(bars)}${'░'.repeat(5 - bars)}`;
        }
        if (intent?.phase === 'aim') {
            return `cast  ${icon} mieri x${intent.aim.x.toFixed(2)} y${intent.aim.y.toFixed(2)}`;
        }
        if (this.castResult && timestamp < this.castResult.until) {
            return this.castResult.phase === 'release'
                ? `cast  ${ELEMENT_ICON[this.castResult.element]} VÝSTREL!`
                : 'cast  ✖ zrušené';
        }
        return 'cast  —';
    }

    /**
     * Príznaky aktuálneho snímku kamery pre FeatureRecorder (ploché čísla, ľahko sa porovnávajú).
     * Výstup: { state, open, speed, vx, vy, depth, nx, ny, nz }; bez ruky len { state }.
     */
    recorderSample() {
        const f = this.handFeatures;
        if (this.hand.state !== 'tracking' || !f) {
            return { state: this.hand.state };
        }
        const v = this.handMotion.velocity;
        return {
            state: 'tracking', open: f.openness, speed: v.speed, vx: v.x, vy: v.y,
            depth: this.handMotion.depthRate, nx: f.normal.x, ny: f.normal.y, nz: f.normal.z,
        };
    }

    /**
     * Príznaky ruky ako riadky textu na ladenie (zobrazuje HandPreview).
     * Výstup: pole reťazcov; bez ruky jeden riadok „ruka: —“.
     */
    handFeatureLines() {
        const status = this.recorder?.statusLine;
        const lines = status ? [status] : [];
        const f = this.handFeatures;
        if (!f) {
            return [...lines, 'ruka: —'];
        }
        const v = this.handMotion.velocity;
        const n = f.normal;
        const fmt = (x) => (x >= 0 ? '+' : '') + x.toFixed(2); // so znamienkom, rovnaká šírka
        return [
            ...lines,
            `open  ${f.openness.toFixed(2)}   dlaň ${f.size.toFixed(0)} px`,
            `norm  x${fmt(n.x)} y${fmt(n.y)} z${fmt(n.z)}`,
            `rýchl x${fmt(v.x)} y${fmt(v.y)} |${v.speed.toFixed(1)}|`,
            `hĺbka ${fmt(this.handMotion.depthRate)} /s`,
        ];
    }

    /** Prispôsobí pomer strán kamery a veľkosť plátna veľkosti okna. */
    onResize() {
        this.camera.aspect = window.innerWidth / window.innerHeight;
        this.camera.updateProjectionMatrix();
        this.renderer.setSize(window.innerWidth, window.innerHeight);
    }
}
