/*
 * Program:  PG semestrálne zadanie — téma 9: AI a počítačová grafika
 * Modul:    world/groundState.js — stav zeme (bunkový automat)
 * Autor:    Vladyslav Krykun
 * Dátum:    22.11.2026
 * Verzia:   0.4 (V2)
 * Popis:    Mriežka buniek nad terénom (bunka = vrchol terénu). Každá bunka drží nezávislé
 *           veličiny (teplo, vlhkosť pôdy, palivo, spálenina, voda na povrchu, para); živly ich
 *           menia pri dopade, pravidlá v update(): horenie a jeho šírenie (perkolácia), voda
 *           hasí a teplo ju vyparuje na paru, stekanie a vsakovanie vody, vysychanie.
 *           Nový živel = nová veličina. Nezávisí od Three.js.
 */
import { cellSquare, cellNeighbors } from './grid.js';
import { powerScale } from '../fx/fxMath.js';

// Dopad podľa živlu: ktorú veličinu mení, polomer (jednotky scény) a koľko pridá v strede.
// Voda pridá vodu na povrch (hĺbka v jednotkách scény), nie priamo vlhkosť pôdy.
// Násobky podľa sily kúzla (sila 0,5 = násobok 1, ako bez sily): amountByPower — množstvo,
// radiusByPower — polomer (väčšia guľa vody zmočí väčší kruh).
const HIT = {
    fire: { field: 'heat', radius: 1.5, amount: 1,
        amountByPower: { atZero: 0.5, atOne: 1.6 }, radiusByPower: { atZero: 0.8, atOne: 1.3 } },
    water: { field: 'water', radius: 0.8, amount: 0.3,
        amountByPower: { atZero: 0.5, atOne: 1.6 }, radiusByPower: { atZero: 0.7, atOne: 1.3 } },
};
// Rozšplechnutie: každý dopad vytlačí z kruhu SPLASH_RADIUS · polomer dopadu podiel vody
// SPLASH_PUSH (· sila) do medzikružia až po SPLASH_RING-násobok polomeru; späť ju vráti stekanie.
const SPLASH_RADIUS = 0.8;
const SPLASH_RING = 1.8;
const SPLASH_PUSH = 0.7;
// Voda na povrchu: steká k susedovi s nižšou hladinou (zem + voda), FLOW_RATE = podiel rozdielu
// hladín za sekundu; FLOW_STEP_MAX drží výpočet stabilný (4 susedia · 0,12 < 0,5 → bez kmitania).
const FLOW_RATE = 2;
const FLOW_STEP_MAX = 0.12;
// Na strmom svahu je rozdiel hladín veľký a bunka by za snímok poslala všetku vodu nad vrstvou
// (voda by preskočila bunku za snímok bez ohľadu na FLOW_RATE a na FPS). OUTFLOW_MAX = najviac
// takýto podiel vody nad vrstvou za sekundu → rýchlosť na strmine, rovnaká pri každom FPS.
const OUTFLOW_MAX = 12;
// Tenká vrstva vody ostane „prilepená“ na povrchu; ďalej tečie len to, čo je nad ňou. Bunka sa
// teda musí najprv namočiť, až potom voda postúpi → čelo potoka sa plazí, neskočí cez celý svah.
const WET_FILM = 0.005;
const WATER_MAX = 1;          // najväčšia hĺbka vody v bunke (jednotky scény)
// Prúd (na zobrazenie potoka): kam a koľko vody z bunky odteká, vyhladené v čase (FLOW_SMOOTH/s),
// aby smer a sila nepreskakovali zo snímky na snímku.
const FLOW_SMOOTH = 6;
// Vsakovanie: z vody na povrchu do vlhkosti pôdy podľa nasiakavosti bunky (piesok 1, skala 0).
const ABSORB_RATE = 0.006;    // hĺbka vody/s pri nasiakavosti 1 (tenká vrstva po celej stope vsiakne rýchlo)
const ABSORB_TO_MOISTURE = 100; // hĺbka 0,01 vsiaknutej vody = plne mokrá pôda
const EVAPORATE_RATE = 0.002; // hĺbka vody/s (neskôr rýchlejšie od tepla)
// Pravidlá: o koľko veličina klesne za sekundu.
const COOL_RATE = 0.1; // teplo: z 1 na 0 za 10 s
const DRY_RATE = 0.02;  // vlhkosť: z 1 na 0 za 50 s
// Horenie: bunka s palivom sa pri dostatočnom teple zapáli, palivo postupne zhorí na spáleninu;
// kým horí, oheň ju sám udržuje horúcu.
const IGNITE_HEAT = 0.3; // od tohto tepla suchá bunka s palivom horí
const WET_IGNITE = 0.6;  // mokrá pôda potrebuje viac tepla: prah = IGNITE_HEAT + vlhkosť · WET_IGNITE
const BURN_TIME = 6;     // s — za koľko zhorí plné palivo
const BURN_HEAT = 0.75;  // teplo horiacej bunky neklesne pod túto hodnotu
const HEAT_DRY = 0.5;    // horúca pôda vysychá rýchlejšie: + teplo · HEAT_DRY vlhkosti/s
// Šírenie ohňa (perkolácia): kým bunka horí plným palivom (BURN_TIME), zapáli každého zo 4 susedov
// s pravdepodobnosťou SPREAD_CHANCE · palivo · (1 − vlhkosť) · sklon. Na štvorcovej mriežke je prah
// perkolácie ≈ 0,5: pod ním požiar po pár bunkách sám zhasne, nad ním sa šíri ďalej.
const SPREAD_CHANCE = 0.48; // rovina, plné palivo, sucho → tesne pod prahom (malé nepravidelné škvrny)
const SPREAD_UPHILL = 0.6;  // sklon: · (1 + SPREAD_UPHILL · stúpanie k susedovi), oheň ide hore svahom
// Voda a oheň: stojaca voda bunku nenechá horieť a odoberá jej teplo; odobraté teplo vodu vyparí
// na paru (čím viac tepla voda zobrala, tým viac pary a tým menej vody ostane).
const QUENCH_DEPTH = 0.01;  // od tejto hĺbky vody bunka nehorí
const QUENCH_RATE = 40;     // voda berie teplo: hĺbka · QUENCH_RATE tepla za sekundu
const BOIL_PER_HEAT = 0.03; // hĺbka vody odparená jednou jednotkou odobratého tepla
const STEAM_PER_HEAT = 1.5; // para (0..1) z jednej jednotky odobratého tepla
const STEAM_FADE = 0.4;     // para sa rozplynie: −STEAM_FADE/s
// Kúdol (sadze): aj nehoriaca horúca bunka (okraj požiaru, skala) trochu sčernie → spálenina má
// plynulý okraj namiesto skoku 1 → 0 medzi susednými bunkami.
const SCORCH_FROM = 0.1; // od tohto tepla začína černieť
const SCORCH_MAX = 0.5;  // najviac takto (pri teple IGNITE_HEAT a vyššom)

/**
 * Plynulý prechod 0 → 1 medzi hranicami edge0 a edge1 (ako GLSL smoothstep).
 * Vstup: x, edge0, edge1 — čísla. Výstup: 0..1.
 */
function smoothstep(x, edge0, edge1) {
    const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
    return t * t * (3 - 2 * t);
}

export class GroundState {
    /**
     * @param {number} width   počet buniek v smere x (= vrcholov terénu v riadku)
     * @param {number} height  počet buniek v smere z
     * @param {number} size    strana terénu v jednotkách scény (stred v 0, 0)
     * @param {object} ground  vlastnosti zeme na bunku (Float32Array, napr. z terrain.js; null = predvolené):
     *                         { fuel — palivo 0..1 (všade 1), elevation — výška zeme (všade 0),
     *                           absorbency — nasiakavosť 0..1 (všade 1) }
     */
    constructor(width, height, size, { fuel = null, elevation = null, absorbency = null } = {}) {
        this.width = width;
        this.height = height;
        this.size = size;
        this.cellSize = size / (width - 1); // vzdialenosť susedných buniek (jednotky scény)
        const n = width * height;
        this.heat = new Float32Array(n);     // 0 = studené, 1 = rozpálené
        this.moisture = new Float32Array(n); // 0 = suché, 1 = mokré
        this.fuel = fuel ?? new Float32Array(n).fill(1); // čo môže zhorieť (tráva, les); skala 0
        this.burnt = new Float32Array(n);    // 0 = nedotknuté, 1 = úplne spálené (ostáva natrvalo)
        this.water = new Float32Array(n);    // hĺbka vody na povrchu (jednotky scény), 0 = sucho
        this.elevation = elevation ?? new Float32Array(n);                // výška zeme (jednotky scény)
        this.absorbency = absorbency ?? new Float32Array(n).fill(1);    // piesok 1, skala 0
        this.flowDelta = new Float32Array(n); // pomocné pole stekania (zmena vody v jednom kroku)
        this.flowX = new Float32Array(n);     // čistý prúd vody cez bunku (hĺbka/s · smer), x zložka
        this.flowZ = new Float32Array(n);     // z zložka
        this.stepFlowX = new Float32Array(n); // pomocné: prúd v jednom kroku
        this.stepFlowZ = new Float32Array(n);
        this.steam = new Float32Array(n);    // para nad bunkou 0..1 (z vody odparenej teplom)
        this.burning = new Uint32Array(n);   // indexy horiacich buniek (prvých burningCount platí)
        this.burningCount = 0;
        this.random = Math.random;           // zdroj náhody šírenia ohňa (testy ho môžu nahradiť)
    }

    /**
     * Vráti zem do pôvodného stavu: bez tepla, vody, pary, spálenísk a ohňa (výšky obnoví Craters).
     * Vstup/výstup: žiadny.
     */
    reset() {
        for (const a of [this.heat, this.moisture, this.burnt, this.water, this.flowX, this.flowZ, this.steam]) {
            a.fill(0);
        }
        this.burningCount = 0;
    }

    /**
     * Stred bunky vo svete.
     * Vstup: i — index bunky, out — objekt na výsledok. Výstup: out = { x, z }.
     */
    cellCenter(i, out = { x: 0, z: 0 }) {
        const col = i % this.width;
        const row = (i - col) / this.width;
        out.x = (col / (this.width - 1) - 0.5) * this.size;
        out.z = (row / (this.height - 1) - 0.5) * this.size;
        return out;
    }

    /**
     * Stĺpec a riadok bunky (desatinné) pre bod sveta; rovnaký prepočet ako createHeightSampler.
     * Vstup: x, z — bod sveta. Výstup: { col, row } (môže byť mimo mriežky).
     */
    toGrid(x, z) {
        return {
            col: (x / this.size + 0.5) * (this.width - 1),
            row: (z / this.size + 0.5) * (this.height - 1),
        };
    }

    /**
     * Pridá hodnotu do veličiny v kruhu okolo bodu; v strede amount, k okraju plynulo klesá na 0.
     * Vstup: field — Float32Array veličiny (napr. this.heat), x, z — stred (svet),
     *        radius — polomer (jednotky scény), amount — prírastok v strede. Výstup: žiadny.
     */
    addAround(field, x, z, radius, amount) {
        const { col, row } = this.toGrid(x, z);
        const r = radius / this.cellSize; // polomer v bunkách
        const { c0, c1, r0, r1 } = cellSquare(col, row, r, this.width, this.height);
        for (let rr = r0; rr <= r1; rr++) {
            for (let cc = c0; cc <= c1; cc++) {
                const d = Math.hypot(cc - col, rr - row);
                const weight = 1 - smoothstep(d, 0, r); // stred 1, okraj 0
                if (weight > 0) {
                    const i = rr * this.width + cc;
                    field[i] = Math.min(1, field[i] + amount * weight);
                }
            }
        }
    }

    /**
     * Hodnota veličiny v bunke najbližšej k bodu.
     * Vstup: field — názov veličiny ('water', 'heat', …), x, z — bod sveta.
     * Výstup: hodnota bunky, mimo terénu 0.
     */
    valueAt(field, x, z) {
        const i = this.cellAt(x, z);
        return i < 0 ? 0 : this[field][i];
    }

    /**
     * Index bunky najbližšej k bodu.
     * Vstup: x, z — bod sveta. Výstup: index bunky, mimo terénu −1.
     */
    cellAt(x, z) {
        const { col, row } = this.toGrid(x, z);
        const c = Math.round(col);
        const r = Math.round(row);
        if (c < 0 || r < 0 || c >= this.width || r >= this.height) {
            return -1;
        }
        return r * this.width + c;
    }

    /**
     * Náhodný bod nad bunkou (pre častice z buniek: plamene, para).
     * Vstup: i — index bunky, jitter — rozptyl okolo stredu (jednotky scény), out — {x, y, z}.
     * Výstup: out; y = výška zeme v bunke.
     */
    pointInCell(i, jitter, out) {
        this.cellCenter(i, out);
        out.x += (Math.random() * 2 - 1) * jitter;
        out.z += (Math.random() * 2 - 1) * jitter;
        out.y = this.elevation[i];
        return out;
    }

    /**
     * Dopad kúzla na zem.
     * Vstup: element — živel ('fire' | 'water'), x, z — miesto dopadu (svet),
     *        power — sila kúzla 0..1 (intent.power). Výstup: žiadny.
     */
    hit(element, x, z, power = 0.5) {
        const rule = HIT[element];
        if (rule) {
            const amount = powerScale(power, rule.amountByPower.atZero, rule.amountByPower.atOne);
            const radius = rule.radius * powerScale(power, rule.radiusByPower.atZero, rule.radiusByPower.atOne);
            this.splashWater(x, z, radius, SPLASH_PUSH * Math.min(1, amount));
            this.addAround(this[rule.field], x, z, radius, rule.amount * amount);
        }
    }

    /**
     * Rozšplechnutie vody dopadom: z vnútorného kruhu vezme podiel vody (v strede najviac) a rozdelí
     * ho rovnomerne do medzikružia okolo; celkové množstvo vody sa nemení.
     * Vstup: x, z — miesto dopadu (svet), radius — polomer dopadu (jednotky scény),
     *        push — aký podiel vody zo stredu vytlačiť (0..1). Výstup: žiadny.
     */
    splashWater(x, z, radius, push) {
        const { col, row } = this.toGrid(x, z);
        const inner = (radius * SPLASH_RADIUS) / this.cellSize; // polomery v bunkách
        const outer = (radius * SPLASH_RING) / this.cellSize;
        const { c0, c1, r0, r1 } = cellSquare(col, row, outer, this.width, this.height);
        let taken = 0;
        let ringCells = 0;
        for (let rr = r0; rr <= r1; rr++) {
            for (let cc = c0; cc <= c1; cc++) {
                const d = Math.hypot(cc - col, rr - row);
                const i = rr * this.width + cc;
                if (d < inner) {
                    const take = this.water[i] * push * (1 - smoothstep(d, 0, inner));
                    this.water[i] -= take;
                    taken += take;
                } else if (d < outer) {
                    ringCells++;
                }
            }
        }
        if (ringCells === 0 || taken === 0) {
            return;
        }
        const add = taken / ringCells;
        for (let rr = r0; rr <= r1; rr++) {
            for (let cc = c0; cc <= c1; cc++) {
                const d = Math.hypot(cc - col, rr - row);
                if (d >= inner && d < outer) {
                    this.water[rr * this.width + cc] += add;
                }
            }
        }
    }

    /**
     * Stekanie vody: každá bunka pošle časť vody susedom (4-okolie), ktorých hladina (zem + voda) je
     * nižšia, úmerne rozdielu hladín; viac, než má, poslať nemôže. Zmeny sa zbierajú vo flowDelta
     * a použijú naraz (výsledok nezávisí od poradia buniek). Okraj terénu je stena. Zároveň zapíše
     * vyhladený čistý prúd cez bunku (flowX, flowZ) na zobrazenie potoka: každý presun vody sa
     * pripočíta odosielateľovi aj príjemcovi v smere pohybu → v pokojnej kaluži sa výmena tam a späť
     * vyruší (0), v potoku sa prítok zhora a odtok dole sčítajú.
     * Vstup: dt — krok času (s). Výstup: žiadny.
     */
    flowWater(dt) {
        const { width, height, water, elevation, flowDelta, flowX, flowZ, stepFlowX, stepFlowZ } = this;
        const k = Math.min(FLOW_RATE * dt, FLOW_STEP_MAX);
        const outflow = Math.min(1, OUTFLOW_MAX * dt); // podiel vody nad vrstvou, ktorý smie bunka poslať
        const smooth = 1 - Math.exp(-FLOW_SMOOTH * dt);
        const neighbors = [0, 0, 0, 0];
        const drops = [0, 0, 0, 0];
        flowDelta.fill(0);
        stepFlowX.fill(0);
        stepFlowZ.fill(0);
        for (let i = 0; i < water.length; i++) {
            const movable = water[i] - WET_FILM;
            if (movable <= 0) {
                continue;
            }
            const level = elevation[i] + water[i];
            const count = cellNeighbors(i, width, height, neighbors); // za okrajom sused nie je → stena
            let total = 0;
            for (let n = 0; n < count; n++) {
                const j = neighbors[n];
                drops[n] = Math.max(0, level - elevation[j] - water[j]);
                total += drops[n];
            }
            if (total > 0) {
                // Poslať k · rozdiel každému nižšiemu susedovi, spolu najviac podiel vody nad vrstvou.
                const scale = Math.min(k, (movable * outflow) / total);
                for (let n = 0; n < count; n++) {
                    const j = neighbors[n];
                    const flow = drops[n] * scale;
                    flowDelta[j] += flow;
                    flowDelta[i] -= flow;
                    // Smer pohybu (sused vľavo/vpravo = ∓x, hore/dole = ∓z) sa pripočíta
                    // odosielateľovi aj príjemcovi.
                    const dx = j === i + 1 ? 1 : j === i - 1 ? -1 : 0;
                    const dz = j === i + width ? 1 : j === i - width ? -1 : 0;
                    stepFlowX[i] += dx * flow;
                    stepFlowZ[i] += dz * flow;
                    stepFlowX[j] += dx * flow;
                    stepFlowZ[j] += dz * flow;
                }
            }
        }
        const rate = dt > 0 ? 0.5 / dt : 0; // množstvo za krok → za sekundu (každý presun 2× → ½)
        for (let i = 0; i < flowX.length; i++) {
            flowX[i] += (stepFlowX[i] * rate - flowX[i]) * smooth;
            flowZ[i] += (stepFlowZ[i] * rate - flowZ[i]) * smooth;
        }
        for (let i = 0; i < water.length; i++) {
            water[i] = Math.min(WATER_MAX, Math.max(0, water[i] + flowDelta[i]));
        }
    }

    /**
     * Krok pravidiel automatu: stekanie vody, voda proti ohňu (chladenie, var → para), horenie
     * (prah podľa vlhkosti, spotreba paliva, spálenina), kúdol horúcich buniek, vyhasínanie,
     * vsakovanie a vyparovanie vody, vysychanie pôdy (rýchlejšie v teple), šírenie ohňa na susedov;
     * zároveň zoznam horiacich buniek (burning, burningCount).
     * Vstup: dt — čas od minulého kroku v sekundách. Výstup: žiadny.
     */
    update(dt) {
        this.flowWater(dt);
        const { heat, steam, burning } = this;
        const cool = COOL_RATE * dt;
        const steamFade = STEAM_FADE * dt;
        let count = 0;
        for (let i = 0; i < heat.length; i++) {
            heat[i] = Math.max(0, heat[i] - cool);
            steam[i] = Math.max(0, steam[i] - steamFade);
            this.quench(i, dt);
            if (this.burn(i, dt)) {
                burning[count++] = i;
            }
            this.soakAndDry(i, dt);
        }
        this.burningCount = count;
        this.spreadFire(dt);
    }

    /**
     * Pravidlo „voda proti ohňu“: stojaca voda berie bunke teplo, odobraté teplo ju vyparí na paru.
     * Vstup: i — index bunky, dt — krok času (s). Výstup: žiadny.
     */
    quench(i, dt) {
        const { heat, water, steam } = this;
        if (water[i] > 0 && heat[i] > 0) {
            const taken = Math.min(heat[i], water[i] * QUENCH_RATE * dt);
            heat[i] -= taken;
            water[i] = Math.max(0, water[i] - taken * BOIL_PER_HEAT);
            steam[i] = Math.min(1, steam[i] + taken * STEAM_PER_HEAT);
        }
    }

    /**
     * Pravidlo horenia: kúdol horúcej bunky; bunka s palivom horí, ak je dosť horúca na svoju
     * vlhkosť a nestojí v nej voda — palivo sa mení na spáleninu a oheň ju drží horúcu.
     * Vstup: i — index bunky, dt — krok času (s). Výstup: true, ak bunka horí.
     */
    burn(i, dt) {
        const { heat, moisture, fuel, burnt, water } = this;
        if (heat[i] > SCORCH_FROM) {
            burnt[i] = Math.max(burnt[i], SCORCH_MAX * smoothstep(heat[i], SCORCH_FROM, IGNITE_HEAT));
        }
        const ignite = IGNITE_HEAT + moisture[i] * WET_IGNITE;
        if (fuel[i] <= 0 || heat[i] < ignite || water[i] >= QUENCH_DEPTH) {
            return false;
        }
        const used = Math.min(fuel[i], dt / BURN_TIME);
        fuel[i] -= used;
        burnt[i] = Math.min(1, burnt[i] + used);
        heat[i] = Math.max(heat[i], BURN_HEAT);
        return true;
    }

    /**
     * Pravidlo vody v pôde: voda vsakuje podľa nasiakavosti a vyparuje sa, pôda vysychá
     * (v teple rýchlejšie).
     * Vstup: i — index bunky, dt — krok času (s). Výstup: žiadny.
     */
    soakAndDry(i, dt) {
        const { heat, moisture, water, absorbency } = this;
        if (water[i] > 0) {
            const soaked = Math.min(water[i], ABSORB_RATE * dt * absorbency[i]);
            moisture[i] = Math.min(1, moisture[i] + soaked * ABSORB_TO_MOISTURE);
            water[i] = Math.max(0, water[i] - soaked - EVAPORATE_RATE * dt);
        }
        moisture[i] = Math.max(0, moisture[i] - (DRY_RATE + heat[i] * HEAT_DRY) * dt);
    }

    /**
     * Šírenie ohňa: horiaca bunka zapáli suseda za celý čas horenia (BURN_TIME) s pravdepodobnosťou
     * P = SPREAD_CHANCE · palivo · (1 − vlhkosť) · sklon; za jeden krok teda 1 − (1 − P)^(dt/BURN_TIME),
     * nezávisle od FPS. Zapálený sused dostane teplo BURN_HEAT; horieť začne v ďalšom kroku, ak to
     * dovolí jeho vlhkosť a voda.
     * Vstup: dt — čas kroku v sekundách. Výstup: žiadny.
     */
    spreadFire(dt) {
        const { width, height, heat, moisture, fuel, water, elevation, burning, cellSize } = this;
        const stepShare = dt / BURN_TIME; // aká časť času horenia uplynula za tento krok
        const neighbors = [0, 0, 0, 0];
        for (let k = 0; k < this.burningCount; k++) {
            const i = burning[k];
            const count = cellNeighbors(i, width, height, neighbors);
            for (let n = 0; n < count; n++) {
                const j = neighbors[n];
                if (fuel[j] <= 0 || heat[j] >= BURN_HEAT || water[j] >= QUENCH_DEPTH) {
                    continue;
                }
                const rise = (elevation[j] - elevation[i]) / cellSize; // > 0 = sused je vyššie
                const slope = Math.max(0.2, 1 + SPREAD_UPHILL * rise);
                const chance = Math.min(0.99, SPREAD_CHANCE * fuel[j] * (1 - moisture[j]) * slope);
                if (this.random() < 1 - Math.pow(1 - chance, stepShare)) {
                    heat[j] = BURN_HEAT;
                }
            }
        }
    }
}
