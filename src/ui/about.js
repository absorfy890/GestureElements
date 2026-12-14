/*
 * Program:  PG semestrálne zadanie — téma 9: AI a počítačová grafika
 * Modul:    ui/about.js — úvodné okno „O aplikácii“
 * Autor:    Vladyslav Krykun
 * Dátum:    22.11.2026
 * Verzia:   0.2 (V3) — schéma castu namiesto textu
 * Popis:    Okno pri štarte: autor, katedra/fakulta/univerzita, predmet, školský rok, schéma ovládania
 *           a stav načítania kamery a modelu ruky. Prekryje scénu (myš nekúzli cez okno);
 *           scéna a model ruky sa medzitým pripravujú v pozadí. Zatvára sa tlačidlom „Pokračovať“.
 */

const INFO = {
    title: 'Gestá a živly',
    subtitle: 'Téma 9: AI a počítačová grafika',
    author: 'Vladyslav Krykun',
    school: [
        'Katedra počítačov a informatiky',
        'Fakulta elektrotechniky a informatiky',
        'Technická univerzita v Košiciach',
    ],
    course: 'Počítačová grafika',
    year: '2026/2027',
};

// Ikony (vlastné SVG, nie ikonový font → beží offline): obrysové čiary v mriežke 24 × 24.
const ICONS = {
    fire: 'M12 3c1 3 4 5 4 9a4 4 0 0 1-8 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-5 0-8z',
    water: 'M12 3l5 7a5.5 5.5 0 1 1-10 0z',
    fist: 'M5 11a3 3 0 0 1 3-3h7a3 3 0 0 1 3 3v4a5 5 0 0 1-5 5h-3a5 5 0 0 1-5-5z M9.5 8v4 M13 8v4 M5 14h5',
    move: 'M12 3v18 M3 12h18 M10 5l2-2 2 2 M10 19l2 2 2-2 M5 10l-2 2 2 2 M19 10l2 2-2 2',
    strike: 'M8 12V6 M11 11V4 M14 11V5 M17 12V7 M6 12h13c0 5-3 8-6.5 8S6 17 6 12z M2 8h2 M2 12h2 M2 16h2',
    circle: 'M19 12a7 7 0 1 1-2-4.9 M17.5 3v4.5H13',
    push: 'M3 8V3h5 M16 3h5v5 M21 16v5h-5 M8 21H3v-5 M9 15v-4 M12 14V8 M15 15v-4 M8 14c0 2.5 1.6 4 4 4s4-1.5 4-4',
    pinch: 'M5 20c1-7 4-11 8-13 M19 20c-1-5-3-8-6-11 M13 7v.01',
    cancel: 'M6 6l12 12 M18 6L6 18',
    mouse: 'M7 8a5 5 0 0 1 10 0v8a5 5 0 0 1-10 0z M12 6v4',
};
const FIRE_COLOR = { text: '#ffb066', fill: 'rgba(255, 140, 60, 0.14)' };
const WATER_COLOR = { text: '#8cc8ff', fill: 'rgba(90, 160, 255, 0.14)' };

// Schéma castu: zber → mierenie → výstrel pre každý živel.
const STEPS = ['1 · zber', '2 · mierenie', '3 · výstrel'];
const ELEMENTS = [
    { name: 'Oheň', icon: 'fire', color: FIRE_COLOR, steps: [
        ['fist', 'päsť, chvíľu podržať'], ['move', 'hýbať päsťou'], ['strike', 'úder ku kamere, otvoriť dlaň']] },
    { name: 'Voda', icon: 'water', color: WATER_COLOR, steps: [
        ['circle', 'kruh otvorenou dlaňou'], ['move', 'hýbať dlaňou'], ['push', 'push dlaňou ku kamere']] },
];
const EXTRAS = [
    ['pinch', 'Druhá ruka: štipka = sila kúzla'],
    ['cancel', 'Zrušiť: švih do strany, ruka mimo záberu'],
    ['mouse', 'Myš: 1 / 2 živel, držať ľavé = zber a mierenie, pustiť = výstrel, koliesko = sila'],
];

/**
 * Vytvorí element so štýlom a textom.
 * Vstup: tag — názov značky, style — objekt CSS, text — obsah (nepovinný). Výstup: HTMLElement.
 */
function el(tag, style, text = '') {
    const e = document.createElement(tag);
    Object.assign(e.style, style);
    e.textContent = text;
    return e;
}

/**
 * Vytvorí ikonu z ICONS (SVG s obrysom vo farbe textu).
 * Vstup: name — kľúč ICONS, size — veľkosť v px. Výstup: SVGElement.
 */
function icon(name, size) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', size);
    svg.setAttribute('height', size);
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', ICONS[name]);
    for (const [k, v] of Object.entries({
        fill: 'none', stroke: 'currentColor', 'stroke-width': '1.7', 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
    })) {
        path.setAttribute(k, v);
    }
    svg.append(path);
    return svg;
}

/**
 * Schéma castu: riadok na živel, v ňom tri kroky (ikona + popis), pod tým druhá ruka, zrušenie a myš.
 * Vstup: žiadny. Výstup: HTMLElement.
 */
function castScheme() {
    const scheme = el('div', { marginBottom: '14px' });
    scheme.append(el('div', { fontSize: '13px', opacity: '0.7', marginBottom: '6px' }, 'Ako kúzliť'));
    const grid = el('div', {
        display: 'grid', gridTemplateColumns: '64px repeat(3, minmax(0, 1fr))', gap: '6px', fontSize: '12px',
    });
    grid.append(el('div', {}), ...STEPS.map((t) => el('div', { textAlign: 'center', opacity: '0.7' }, t)));
    for (const element of ELEMENTS) {
        const name = el('div', {
            display: 'flex', alignItems: 'center', gap: '4px', fontWeight: '600', color: element.color.text,
        }, element.name);
        name.prepend(icon(element.icon, 16));
        grid.append(name);
        for (const [iconName, text] of element.steps) {
            const cell = el('div', {
                display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px', textAlign: 'center',
                padding: '8px 6px', borderRadius: '6px', color: element.color.text, background: element.color.fill,
            });
            cell.append(icon(iconName, 26), el('div', { lineHeight: '1.25' }, text));
            grid.append(cell);
        }
    }
    scheme.append(grid);
    for (const [iconName, text] of EXTRAS) {
        const row = el('div', { display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', marginTop: '6px' });
        row.append(icon(iconName, 16), el('span', { opacity: '0.85' }, text));
        scheme.append(row);
    }
    scheme.append(el('div', { fontSize: '12px', opacity: '0.65', marginTop: '6px' },
        'Kamera: ťahanie pravým tlačidlom = otáčanie, koliesko = priblíženie'));
    return scheme;
}

export class AboutDialog {
    /** @param {HTMLElement} parent  kam sa okno pridá (document.body) */
    constructor(parent) {
        this.overlay = el('div', {
            position: 'fixed', inset: '0', zIndex: '1000',
            display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px',
            background: 'rgba(10, 8, 6, 0.6)', backdropFilter: 'blur(6px)',
            font: '15px/1.45 system-ui, sans-serif', color: '#eee',
        });
        const card = el('div', {
            maxWidth: '600px', width: '100%', maxHeight: '100%', overflowY: 'auto', boxSizing: 'border-box',
            padding: '24px 28px', borderRadius: '10px',
            background: 'rgba(28, 24, 20, 0.95)', border: '1px solid rgba(255, 140, 60, 0.35)',
            boxShadow: '0 10px 40px rgba(0, 0, 0, 0.5)',
        });

        card.append(
            el('h1', { margin: '0', fontSize: '26px', color: '#ffb066' }, INFO.title),
            el('div', { opacity: '0.75', marginBottom: '16px' }, INFO.subtitle),
            el('div', { fontWeight: '600' }, INFO.author),
            ...INFO.school.map((line) => el('div', {}, line)),
            el('div', { marginTop: '6px', marginBottom: '16px' },
                `Predmet: ${INFO.course} · Školský rok: ${INFO.year}`),
        );

        card.append(castScheme());

        this.status = el('div', { fontSize: '13px', opacity: '0.8', marginBottom: '14px' }, 'Načítavam kameru a model ruky…');
        this.button = el('button', {
            padding: '8px 22px', font: 'inherit', fontWeight: '600', cursor: 'pointer',
            color: '#1c1814', background: '#ffb066', border: 'none', borderRadius: '6px',
        }, 'Pokračovať');
        card.append(this.status, this.button);
        this.overlay.append(card);
        parent.append(this.overlay);
        this.button.focus(); // Enter = Pokračovať

        // Prísľub, ktorý sa splní pri zatvorení okna (main.js naň čaká pred zapnutím gest).
        this.closed = new Promise((resolve) => {
            this.button.addEventListener('click', () => {
                this.overlay.remove();
                resolve();
            }, { once: true });
        });
    }

    /**
     * Zobrazí stav načítania (kamera, model ruky).
     * Vstup: text — správa, ok — true = pripravené (zelená), false = problém (oranžová). Výstup: žiadny.
     */
    setStatus(text, ok) {
        this.status.textContent = text;
        this.status.style.color = ok ? '#8fd18f' : '#ffb066';
    }
}
