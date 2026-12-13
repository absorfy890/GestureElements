# PROGRES — PG semestrálne zadanie

## Stav (01.11.2026)
V0 krok 1 hotový: Vite + Three.js, prázdna scéna (kamera, HemisphereLight + DirectionalLight
s tieňmi, OrbitControls, pomocná mriežka), `package-lock.json` → funguje `npm ci`.
Krok 2.1 hotový: MediaPipe súbory lokálne, Vite ich servíruje.
Krok 2.2 hotový: `src/input/camera.js` (`startCamera()` → `{ video, error }`), výsledok zatiaľ
len v konzole.
Krok 2.3 hotový: `src/input/hand.js` (`loadHandLandmarker()` → `{ landmarker, delegate, error }`,
GPU → záloha CPU), v `main.js` paralelne s kamerou (`Promise.all`).
Krok 2.4 hotový: trieda `HandTracker` (`update(čas)` → detekcia len pri novom snímku,
`present` + `landmarks`), volá ju `App.updateHand()`; v konzole len zmena stavu ruky.
Krok 2.5 hotový: `src/ui/handPreview.js` (`HandPreview` — panel vpravo dole, zrkadlové video
cez CSS, body cez 2D canvas s x → 1 − x, špička ukazováka červená).
Krok 2.6 hotový: `HandTracker.state` = tracking / holding (posledné body ešte `HOLD_MS` = 300 ms)
/ lost; chyba modelu → varovanie, nie pád; rámik náhľadu zelený / oranžový / červený.
Krok 2.7 hotový → **krok 2 (hand tracking) hotový.** Panel výkonu (`src/ui/fpsMeter.js`),
nový snímok cez `requestVideoFrameCallback`, rozhodnutie o modeli v `CLAUDE.md`, kostra
`docs/` (používateľská + systémová príručka, Markdown).
Krok 3 hotový (02.11.2026): príznaky ruky (`src/input/handFeatures.js`), merania pohybov
(záznamník R), `src/input/gestures.js` — `GestureRecognizer` pre oheň (zber päsťou → mierenie →
úder s otvorením / zrušenie švihom, vyhasnutím, stratou ruky), výstup = zámer (intent); stav
castu v náhľade a konzole. Navyše upozornenie „Málo svetla“ (`src/ui/lightHint.js`).
Krok 4 hotový (07.11.2026): rovná zem (`src/world/terrain.js`) namiesto mriežky, kurzor
(`src/cast/aim.js`: `aimToNdc` — napísal študent, `AimCursor.aimAt` = raycast), myš
(`src/input/mouse.js`); prednosť má ruka počas castu. Overené simulovaným zámerom a udalosťami
myši; **na kamere ešte overí študent.** Rozhodnutie: mierenie = balistika (CLAUDE.md).
Krok 5 hotový (07.11.2026) = **V1/1 statický terén z heightmapy**: `public/terrain/heightmap.png`
(129×129, generuje `scripts/make-heightmap.js`), `loadHeightmap` (2D canvas → výšky 0..1),
`createGround(heightmap)` (1 vrchol na pixel, `MAX_HEIGHT` = 10 — zvolil študent, vrcholové farby
podľa výšky a sklonu, tiene), `createHeightSampler` → `app.heightAt(x, z)` (bilineárne, `null` mimo
terénu); kurzor sa natáča podľa normály svahu. Cyklus posunu vrcholov a prvú verziu `heightAt` písal
študent, Claude prepísal načisto. Overené v paneli myšou (podvrhnutá `app.mouse.aim`).
Krok 6 hotový (15.11.2026) = **V1/2 balistika + cast myšou**: `cast/aim.js` — `launchFromAim`
(smer = lúč cez aim, štart = kotva ruky `HAND_ANCHOR` vpravo dole v súradniciach kamery, uhol
−80°…+60°, `BALLISTICS` podľa živlu), `computeTrajectory` (presný vzorec + bisekcia dopadu),
`TrajectoryLine`; `normalAt` v `terrain.js`; kurzor = miesto dopadu (raycast vypadol).
`MouseInput` dáva tie isté zámery ako ruka (ľavé tlačidlo: zber → mierenie → pustenie = výstrel;
pravé / Esc / mimo plátna = zrušenie); otáčanie kamery pravým tlačidlom, počas castu vypnuté.
Náhľad dráhy len počas castu. **Na kamere (dráha rukou) a kotvu na svojom displeji ešte overí študent.**
Krok 7 hotový (22.11.2026) = **V1/3 stav zeme**: `world/groundState.js` (`GroundState`: bunka =
vrchol terénu, `heat` + `moisture` 0..1, `hit` s plynulým okrajom, `update` = vyhasínanie/vysychanie),
`world/groundView.js` (vlhkosť → stmavenie farby vrcholov, teplo → `emissiveMap` z `DataTexture`),
rovná zem tiež 128 × 128; výstrel (`release`) → `hit` v mieste dopadu (zatiaľ okamžite, bez letu).
Úloha 8. týždňa „stav buniek“ splnená (s týždňovým oneskorením).
Krok 8 hotový (22.11.2026) = **V1/4 efekt ohňa**: `fx/particles.js` (`ParticleSystem`, jeden
`THREE.Points`, kruhový buffer, vztlak + odpor), `fx/fire.js` (`FireFx`, vlastný GLSL shader,
aditívne miešanie): oheň v ruke počas zberu/mierenia (rastie s power), ohnivá guľa letí po dráhe
(`trajectoryAt`, `App.projectiles`), pri dopade záblesk (častice + `PointLight`) a až vtedy
`groundState.hit`. Študent upravil `HIT.fire.radius` 2,5 → 1,5 a vyhasínanie 20 → 10 s.
Krok 9 hotový (22.11.2026) = **V1/5 terén horí**: `GroundState` + `fuel`, `burnt`, zoznam horiacich
buniek; pravidlá zapálenie (teplo ≥ 0,3), horenie 6 s (teplo drží 0,75), dohorenie, kúdol (plynulý
okraj spáleniny); palivo z terénu (`groundFuel`: piesok 0,3, tráva/les 1, skala 0); `GroundView`
farbí spáleninu k uhliu; `FireFx.groundFlames` (plamene z horiacich buniek, strop 600 častíc/s).
Šírenie ohňa na susedov = V2.
Krok 10 hotový (22.11.2026) = **V1/6 About**: `ui/about.js` (`AboutDialog`) — okno hneď pri štarte
(autor, katedra/fakulta/univerzita, predmet, šk. rok, ovládanie, stav kamery a modelu); za ním beží
scéna a sledovanie ruky (model sa zahreje), gestá sa zapnú až po „Pokračovať“.
Úlohy 9. týždňa splnené (s oneskorením). Ďalej 10. týždeň: voda (gesto kruh → push, `fx/water`,
vlhkosť, voda hasí oheň).

## Turbo plán 10.–14.12.2026 (dohodnuté 10.12.) — platí namiesto tabuľky nižšie
Ukážka na cvičení 15.12. (vlastný notebook, ~5 min + otázky), predtermín skúšky 17.12. → finálny zip
najneskôr 16.12. Cieľ: max. bodov za zápočet aj písomnú časť. Každý večer prehodnotiť ďalšie dni.
Úlohy vo FlowSavvy (zoznam „TUKE PG“, „PG Deň N: …“).
- **Deň 1 (št 10. – pi 11.) ✅ hotovo:** gesto vody (kruh → push), gestá živlov ako triedy; `fx/water`
  (guľa-slza so shaderom, chvost podľa rýchlosti so zachovaním objemu, sprej, špliech podľa normály);
  voda v bunke (stekanie s mokrou vrstvou, rozšplechnutie dopadom, vsakovanie podľa pôdy);
  hladina (pohltenie svetla, Fresnel, viditeľný prúd, vlny = vlnová rovnica s odrazom od okraja).
  Zostáva: refaktoring dňa, dokumentácia vody.
- **Deň 2 (pi 11. – ne 13.) ✅ hotovo:** šírenie ohňa (perkolácia), mokré horí ťažšie, voda hasí
  a teplo ju vyparuje na paru; krátery podľa tvrdosti zeme, úlomky (zmes pôd, zotrvačnosť, žiar),
  para; refaktoring (pravidlá GroundState ako metódy, `cellNeighbors`, `cellAt`, `pointInCell`).
- **Preplánovanie 13.12.:** dnes (ne 13.) vzhľad (obloha, hmla, bloom) → GUI → druhá ruka = sila
  + mierenie podľa smeru ruky (kam ukazuje zápästie/dlaň, nie kde je ruka v obraze — návrh na
  prediskutovanie); zajtra (po 14.) stromy, ak bude čas; 15.–16. dokumentácia, zip, test u kamaráta.
- **Deň 3 (so 12.):** stromy (InstancedMesh na lese; koruna mokne; horia → rozpadnú sa na popol
  = dissolve shader + častice; ohnivá guľa strom zvalí, na svahu sa kotúľa — bez fyz. knižnice);
  vzhľad (obloha, hmla, bloom); dokumentácia.
- **Deň 4 (ne 13.):** druhá ruka = sila 0..1 (spojitá; oheň: červená → biela → modrastá, väčší, horúcejší;
  voda: séria kvapiek po jednej dráhe, 0 = jedna veľká guľa, 1 = tenký rýchly prúd, od ~0,7 reže stromy);
  ruka, ktorá začala cast = kúzelník, druhá = modifikátor; myš: koliesko = sila; GUI (čas, presety
  kvality, reset terénu s potvrdením, skryť náhľad/dráhu); dokumentácia.
- **Každý deň na konci (rozhodnutie 11.12.):** refaktoring kódu toho dňa + pripomienky študenta, potom
  PROGRES. Ďalší krok sa začína až po commite predchádzajúceho.
- **Dokumentácia až v Deň 5 (rozhodnutie 11.12., mení „písať priebežne“):** Claude po každom kroku
  zapíše do „Podklady pre dokumentáciu“ nižšie 3–5 riadkov (čo, kľúčové konštanty, prečo);
  študent ich nekontroluje. V Deň 5 sa z nich naraz napíšu obe príručky (trpný rod, aj prepis
  starších častí v 1. os. mn. č.).
  Pripomienky z 11.12. (presnejšie názvy, efekty živlov so spoločným rozhraním) sú vyriešené.
- **Deň 4 (ne 13.) ✅ hotovo:** vzhľad (obloha, hmla, bloom), správanie ohňa (jazyky proti pohybu,
  plamene na zemi stoja, iskry), GUI (lil-gui), dve ruky (castuje jedna), sila zo štipky druhej ruky
  / kolieska myši, sila vo vzhľade (oheň do modra, voda väčšia guľa); refaktoring (`powerScale(power,
  range)`, `pinchPower`, spoločný pásik v náhľade). **Zrušené (rozhodnutie študenta 13.12.):**
  mierenie natočením päste/dlane (z jednej kamery nestabilné, skákalo → ostáva mierenie polohou
  ruky), prúd vody a kopanie vodou (zjednodušené na veľkosť gule), stromy (nebudú — nedostatok času).
- **Deň 5 (po 14.):** dokumentácia → 3 PDF + aktualizácia kolódy Anki `TUKE::PG::Zadanie` (nové
  časti, problémové miesta, staré karty podľa súčasného kódu); záverečná kontrola kódu (Pokyny); PDF: používateľská,
  systémová, zdrojové texty (titulná strana, diagramy, snímky); zip, test u kamaráta, scenár ukážky + plán B myšou.

### Podklady pre dokumentáciu (surové poznámky, píše Claude)
Systémová príručka je pozadu od V1/7: chýba voda a nová architektúra (tabuľka modulov, poradie volaní).
- **Gesto vody** (`input/waterGesture.js`): zber = otvorená dlaň + kruh; `HandMotion.turning()` sčíta
  zmeny smeru pohybu dlane (úseky ≥ 100 ms, `atan2`, `wrapAngle`), nuluje pri pomalej ruke
  (< 0,8 dlane/s) a pri obrate > 100° (inak švih tam-späť = falošný kruh). Štart 90°, plný 300°.
  Push = dlaň za 250 ms ≥ 1,2× väčšia (`sizeGrowth`) a ruka takmer bez bočného pohybu (< 1,5 dlane/s);
  ukľudnenie 300 ms. Zrušenie: švih, päsť, strata ruky.
- **Gestá živlov ako triedy** (Strategy): `FireGesture`, `WaterGesture` (rozhranie v hlavičke
  `input/gestures.js`), pózy v `handPoses.js`; automat nepozná živly.
- **Efekty živlov** (Strategy, rozhranie v hlavičke `cast/projectiles.js`): `showInHand`, `hideInHand`,
  `launch`, `fly`, `impact`, `update`. `Projectiles` = let a dopad, `HandInput` = celý reťazec ruky,
  `App` len skladá časti (397 → 210 riadkov). Špliech z kaluže = `water.puddleSplash` pri dopade
  čohokoľvek.
- **Guľa vody** (`fx/water.js`): slza vo vertex shaderi (`back = max(−z,0)`, `z −= back²·tail`,
  zúženie `TAIL_NARROW`); chvost = `TAIL_PER_SPEED · |v|` (`velocityAt` = derivácia paraboly);
  zachovanie objemu: `teardropVolumeRatio` = integrál 64 plátkov → mierka hlavy `R/∛V`.
  Sprej = `InstancedMesh` viazaný na guľu (posun voči guli: zaostáva, do strán len kolmo na let,
  `e^(−PULL·dt)` späť; nitka → kvapka so zachovaním objemu). `ShaderMaterial` neaplikuje
  `instanceMatrix` sám → ručne v shaderi. Špliech kužeľom okolo normály (`upToNormal`).
- **Voda v bunkách** (`GroundState`): `water` (stojí/tečie) vs `moisture` (mokrá pôda). Stekanie
  k 4 susedom podľa hladiny zem + voda, zmeny v `flowDelta` naraz; `FLOW_STEP_MAX 0,12` (stabilita);
  `WET_FILM` (vrstva ostane, tečie len nad ňou → čelo sa plazí); `OUTFLOW_MAX 8`/s (strmý svah:
  ~2,4 j/s namiesto ~12, nezávisí od FPS — merania 30/60 FPS rovnaké). Dopad rozšplechne vodu
  do prstenca (súčet vody zachovaný). Vsakovanie podľa `groundAbsorbency` (skala 0), vyparovanie.
  Čistý prúd `flowX/Z`: presun sa pripočíta obom bunkám → výmena tam-späť v kaluži = 0.
  Testy: súčet vody 4,2506 → 4,2506.
- **Hladina** (`world/waterSurface.js` + `fx/waterShading.js`): mriežka = bunky; mäkký okraj (suchý
  vrchol pri kaluži na hladinu suseda); farba = pohltenie `1 − e^(−hrúbka·3)`, Fresnel (Schlick,
  F0 0,02) odráža oblohu, Blinn-Phong odlesk; pásiky v smere prúdu (prah 0,15–0,5); guľa používa
  tú istú funkciu farby.
- **Vlny** (`world/waterWaves.js`): vlnová rovnica, konečné rozdiely; bunka bez vody = stena (sused
  s výškou bunky samej → odraz); podkroky podľa Courantovho čísla (≤ 0,5); `SETTLE` vráti hladinu.
  Testy: nepresakuje na sucho, stabilné aj pri dt 0,1.
- `world/grid.js` `cellSquare`, `fx/fxMath.js` `rand`/`upToNormal`, `SKY_COLOR`/`SUN_POSITION`.
- **Interakcie ohňa a vody** (`GroundState.update`, `spreadFire`, Deň 2):
  šírenie = perkolácia: horiaca bunka zapáli suseda za čas horenia s P = `SPREAD_CHANCE 0,42` ·
  palivo · (1 − vlhkosť) · sklon (`1 + SPREAD_UPHILL 0,6 · stúpanie`); za krok `1 − (1−P)^(dt/BURN_TIME)`
  (nezávislé od FPS). Prah perkolácie štvorcovej mriežky ≈ 0,5 → na rovine požiar sám zhasne
  (merania: 0,42 → 100–700 buniek; 0,55 → ~3500 a ďalej; 0,65 → ~7000). Hore svahom nad prahom.
  Na reálnom teréne: 174 buniek, zhaslo samo za ~70 s, roztrhaný okraj, ťahá sa hore svahom.
  Mokrá pôda: prah zapálenia `IGNITE_HEAT + vlhkosť · WET_IGNITE 0,6`, teplo suší (`HEAT_DRY`).
  Voda: od `QUENCH_DEPTH 0,01` bunka nehorí; voda berie teplo (`QUENCH_RATE · hĺbka`/s), odobraté
  teplo vyparí vodu (`BOIL_PER_HEAT`) na paru (`steam`, `STEAM_PER_HEAT`, mizne `STEAM_FADE`).
  Testy: horiacich 31 → po vode 0, para max 1,0; mokrý pás drží oheň ~16 s (potom vyschne).
- **Krátery, úlomky, para** (Deň 2): `world/craters.js` `Craters.dig` — miska `−D·(1 − (d/R)²)`
  do `RADIUS 1,3`, za ňou val `sin` (`RIM_HEIGHT 0,25 · D`); `D = 0,6 · sila · (1 − 0,85 · tvrdosť)`;
  `groundHardness` (piesok 0, tráva 0,5, skala 1) z tých istých pásiem. Mení naraz vrcholy zeme
  (+ `computeVertexNormals`), výškovú mapu (→ `heightAt`, balistika) aj `GroundState.elevation`
  (voda steká do krátera). Rovná zem má tiež mapu (`flatHeightmap`). Kope len oheň (`DEPTH`).
  Merania: piesok 0,55, tráva 0,36, skala 0,11; voda 0. `fx/debris.js`: `InstancedMesh` mnohostenov,
  parabola + odraz (`BOUNCE 0,3`), ležia, zmenšia sa; piesok 30 drobných, hlina 12, skala 5 nízko.
  `fx/steam.js`: chumáče z buniek so `steam` (rast 0,6→2,6, normálne miešanie, nie aditívne).
  Projectiles.hit: `craters.dig` → ak kopalo, `debris.burst` (bez vetvenia podľa živlu).
  Úlomky (pripomienky študenta): zmes pôd na rozhraní (kotvy SOIL .at 0 / 0,5 / 1, druh úlomku
  náhodne podľa polohy medzi nimi); os kužeľa = normála + `INERTIA 0,6` · smer letu gule pozdĺž
  povrchu (nízky dopad → dopredu; meranie: kolmo (0,13; 0,87), nízko z východu (0,48; 0,74));
  farba podľa tepla zeme po dopade: žeravá → sadze → farba pôdy (`COOL_TIME 1,5` s).
  `frustumCulled = false`: obálka InstancedMesh sa neprepočítava. Para: hustota chumáča 0,5–1,3
  pseudonáhodne z `gl_VertexID` (bez ďalšieho atribútu). `GroundState.valueAt(pole, x, z)` nahradil `waterAt`.
  Žiar úlomkov: vlastné vyžarovanie na inštanciu — `InstancedBufferAttribute aEmissive`, cez
  `onBeforeCompile` vložené do MeshStandardMaterial (`totalEmissiveRadiance += vEmissive`), svieti aj
  v tieni; farba podľa teploty ako rozžeravený kov (`EMBER_STOPS`: čierna → tmavočervená → oranžová
  → bieložltá, `EMBER_STRENGTH 2,5`); povrch pod tým pokrytý sadzami, potom farba pôdy.

- Zem ako živel sa nerobí (rozhodnutie 10.12.). 3D model ruky / kotva z polohy ruky len ak ostane čas.
- Dokumentácia: **trpný rod** (rozhodnutie 10.12.). Meno učiteľa doplní študent.

## Rozsah (minimum → ideál)
- **V0 — spike:** kamera + hand tracking, 21 bodov na obrazovke; rovná zem v Three.js. Poistka.
- **V1 — minimum:** terén (statická heightmap); jedna ruka; oheň a voda; cast (štart → náhľad
  → potvrdenie/zrušenie); terén reaguje (horí, mokne, voda hasí); záložný vstup myšou;
  About; dokumentácia; zip.
  - **Výkon — detekcia ruky mimo hlavného vlákna (voliteľné, ak bude čas — plán 02.11.):** `detectForVideo` beží synchrónne
    ~22 ms (GPU, notebook 144 Hz) a v tom čase sa nekreslí → presunúť HandLandmarker
    do Web Workera (snímok cez `createImageBitmap` / `VideoFrame`, výsledok cez `postMessage`);
    preveriť, koľko z 22 ms je kopírovanie GPU ↔ CPU. Cieľ: render nezávislý od detekcie.
- **V2 — deformácia terénu:** vlny/krátery, šírenie ohňa, stekanie vody.
- **V3 — varianty a druhá ruka:** prúd vs. guľa vody, kus vs. stena kameňa; zem a vzduch;
  druhá ruka; kombá; pohyb klávesnicou.
- **V4 — vízia:** deformovateľný terén ako vo Valheime, horiace stromy/tráva, fyzika častíc.
  Nápad študenta (07.11.): low-poly 3D model ruky v scéne, ktorý opakuje pohyby skutočnej ruky
  (z 21 bodov), nahradí náhľad kamery a je miestom, odkiaľ kúzlo vylieta.
  Spolu s ním (rozhodnuté 15.11.): **poloha ruky v zábere → posun kotvy** (`HAND_ANCHOR`, odkiaľ
  kúzlo letí), **natočenie zápästia/prstov → smer mierenia** (teraz smer = poloha stredu dlane).
  Rozhranie: do zámeru pole napr. `origin`, `aim` z orientácie; mení sa len `launchFromAim`.
  Riziká: pri ohni sa mieri päsťou (smer päste je nejednoznačný), normála dlane šumí pri rýchlom
  pohybe (3b: nz skok až na +0,96) → vyhladzovanie; malý rozsah otočenia zápästia (~±40°) natiahnuť
  na obrazovku. Ak bude V1 hotové skôr, dá sa skúsiť v rezervnom 11. týždni.
Rozhodnutie: pohyb po scéne v minime nie je (pevná kamera / OrbitControls myšou).

## Plán do konca semestra (dohodnuté 02.11.2026)
Cieľ: **V1 (minimum) 100 % hotové do konca 11. týždňa semestra**; V2–V4 len ak ostane čas.
Študent má veľa iných predmetov → rátame ~2 pracovné relácie týždenne, posledný týždeň = rezerva.
Týždeň 2.–8.11. = 7. týždeň semestra (potvrdil študent) → do konca 11. týždňa (6.12.) ostáva 5 týždňov.

| Týždeň | Termín | Úlohy | Hotovo, keď |
|---|---|---|---|
| 7 | 2.–8.11. | V0 krok 4: rovná zem + kurzor ruky (raycast z `intent.aim`); statický terén z heightmapy | kurzor sleduje ruku po teréne |
| 8 | 9.–15.11. | náhľad trajektórie (parabola ako granát) pri mierení; myš dáva tie isté zámery; `groundState` (bunky: teplo, vlhkosť) + zobrazenie na teréne | cast myšou aj rukou ukáže trajektóriu a dopad zmení bunky |
| 9 | 16.–22.11. | `fx/fire` (vlastné častice/shader); terén horí; About pri štarte | výstrel ohňa zapáli miesto dopadu |
| 10 | 23.–29.11. | voda: gesto (kruh → push, prahy už namerané), `fx/water`, terén mokne, voda hasí | celý V1 funguje |
| 11 | 30.11.–6.12. | **rezerva**; dokumentácia do PDF, zdrojové texty, zip, test na inom PC (CPU), výkonové presety | odovzdateľný zip |

Ak meškáme (v tomto poradí škrtáme): Web Worker pre detekciu (len ak bude čas) → jednoduchšie gesto
vody (push bez kruhu) → jednoduchšie častice. Čo nie je v tabuľke, je ideál (V2–V4).

## Plán týždňa 27.10–2.11 (V0)
1. ~~`npm ci`, prázdna Three.js scéna na Vite (kostra z cvičenia 5).~~ (31.10.)
2. ~~Model sledovania ruky z lokálnych súborov, 21 bodov na obrazovke~~ (01.11.) (kandidát: MediaPipe
   `@mediapipe/tasks-vision`, HandLandmarker; rozhodnutie zapísať do `CLAUDE.md`):
   - ~~2.1 Lokálne súbory: `npm install` balíka (presná verzia, `npm view`), wasm do
     `public/mediapipe/wasm/`, model `hand_landmarker.task` do `public/mediapipe/`;
     overiť, že ich Vite servíruje (žiadne CDN, musí bežať offline).~~ (01.11.)
   - ~~2.2 Kamera: `getUserMedia` → `<video>`; ošetriť chyby (bez kamery, zamietnutý prístup)
     → záložný vstup myšou.~~ (01.11.)
   - ~~2.3 Načítanie modelu: `HandLandmarker` v režime VIDEO, 1 ruka; modul `src/input/hand.js`
     bez závislosti na Three.js.~~ (01.11.) Výstup „je ruka / nie“ + 21 bodov → presunuté do 2.4.
   - ~~2.4 Detekcia: `detectForVideo` v slučke, len pri novom snímku videa.~~ (01.11.)
   - ~~2.5 21 bodov na obrazovke: 2D canvas nad videom, zrkadlenie x → 1 − x.~~ (01.11.)
   - ~~2.6 Strata ruky z kadru: stav „stratená“, indikátor, bez pádu aplikácie.~~ (01.11.)
   - ~~2.7 Záver: FPS ≥ 30, rozhodnutie do `CLAUDE.md`, kostra `docs/` (vstup ruky), commit.~~ (01.11.)
   Overenie: body na ruke kontroluje študent na vlastnej kamere; Claude screenshotmi len
   štart bez chýb v konzole (alebo nahraté video cez fake webcam).
3. ~~Prvý návrh gest (štart / potvrdiť / zrušiť) z landmarkov, výpis stavu.~~ (02.11.)
   Rozhodnutie 02.11.: krok 3 = jeden úplný cyklus pre **oheň** (zber = päsť ≥ 0,4 s;
   uvoľnenie = úder ku kamere s otvorením dlane; zrušenie = švih do strany / strata ruky).
   **Voda presunutá do V1** (s `fx/water`): zber = kruh otvorenou dlaňou ku kamere (súčet
   uhla otočenia smeru pohybu ≥ ~300° za ≤ 2 s pri rýchlosti > 0,8), uvoľnenie = push
   (dlaň ≥ 20 % väčšia ako na začiatku mierenia, ~0,2 s). Merania sú v Poznámkach.
   Zem (V3): dlaň dole (ny > 0,5), zdvihnúť → prudko dole (vy > 8).
   - ~~3a Príznaky ruky (`src/input/handFeatures.js`) + výpis v náhľade~~ (02.11.)
   - ~~3b Merania pohybov (záznamník R, `src/ui/featureRecorder.js`)~~ (02.11.)
   - ~~3c `src/input/gestures.js` — stavový automat castu (oheň), výpis stavu.~~ (02.11.)
4. ~~Rovná zem + kurzor ruky ako raycast na zem.~~ (07.11.)
5. ~~Založiť kostru dokumentácie (`docs/`).~~ (01.11., spolu s 2.7)

## Anki anotácie (export 24.11.2026) — SPRACOVANÉ 28.11.2026 (fronta nižšie je archív)
Stav: všetkých 36 anotácií rozobraných so študentom; kolóda prebudovaná (`TUKE__PG_zadanie.apkg`, 63 kariet,
záloha starej verzie `..._2026-11-28_prev.apkg`). Vysvetlenia = nový blok „Vysvetlenie“ v kartách
(`anki-out/src_zadanie/anotacie_doplnky.py`); prekreslené diagramy `tok-dat`, `balistika`, nový `zrkadlenie`;
zmazané karty `vrstvy`, `hranice`, `odovzdanie` (v Anki ich treba zmazať ručne — import nemaže).
Build: `genanki` nie je v systémovom Pythone → venv v scratchpade (`pip install genanki`).
Zostáva (voliteľné): `groundFuel` (terrain.js) — rozbor nebol; karty `pg-z-a-intent` a spol. sú v súlade s kódom.
Zdroj: pole `Anotacia` v kolóde `TUKE::PG::Zadanie::*` (36 kariet z 325); generátor kariet:
`lessons_material/PG/anki-out/src_zadanie/` (`cards_zadanie.py`, `code_snippets.py`, `make_images.py`).
Postup: po skupinách; po spracovaní doplniť „Viac“ v karte a znovu zostaviť kolódu.
- **Zmazať (3):** `pg-z-a-vrstvy`, `pg-z-g-hranice`, `pg-z-g-odovzdanie` (nie sú k obhajobe).
- **Aktualizovať slajd/kartu (3):** `pg-z-a-moduly` (+ úryvky kódu: ako prebieha render), `pg-z-e-balistika`
  (slajd zastaraný), `pg-z-b-zrkadlenie` (mapa: čo je kde zrkadlené / nezrkadlené).
- **Krátke vysvetlenie (~22):** facingMode / `createElement('video')`, CDN + prečo nie z node_modules, `|| 1`,
  prečo body 0-5-9-17 (nie 13), `-2` v `heightAt`, `GROUND_SIZE` vs. segmenty + os z, rotácia geometrie,
  NDC / aim / unproject, `frustumCulled` + `needsUpdate`, `clone()` v kotve, `??=` + spread `{...intent}`,
  `lastShot`, `castResult` + smer častíc ohnivej gule, `i * 3` + `aLife`/`aSize`, `enableDamping`,
  HiDPI / antialias / `PCFShadowMap`, tieňová kamera, štvorec vs. kruh v `addAround`, kúdol + `burnt[i] = max(...)`.
  `pg-z-f-svetla`: anotácia nehovorí, ktorý riadok — doopýtať sa.
- **Podrobný rozbor funkcie / súboru (~10):** `LightHint.update`, `GestureRecognizer` (stavy vs. fázy),
  úder (`openSinceMs`), rýchlosť (prečo 150 ms), `normalAt`, `make-heightmap.js`, `fx/fire.js` (shader),
  `ParticleSystem.update`, `GroundView.update`, `GroundState.update`.

## Otvorené otázky na cvičiaceho
Termín ukážky/skúšky; kam odovzdať (GIT?) a limit veľkosti; či stačí Three.js + Vite;
či zápis témy v tabuľke môže dostať drobné spresnenia.

## Poznámky
- three 0.186: `THREE.Clock` je zastaraný → `THREE.Timer`; `PCFSoftShadowMap` odstránený →
  `PCFShadowMap` (inak varovania v konzole).
- `npm run build` hlási veľký chunk (three) — len upozornenie, nie chyba.
- MediaPipe: `@mediapipe/tasks-vision` 1.1.1 (stabilná; 1.2.0 bola 5 dní stará). Wasm (~40 MB)
  nie je v gite — kopíruje ho `scripts/copy-wasm.js` (postinstall po `npm ci`).
  Model `public/mediapipe/hand_landmarker.task` je v gite (7,8 MB, v npm nie je), zdroj:
  `storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/`,
  SHA-256 `fbc2a300…3607cde1`.
- Chyba CSP „unsafe-eval … chrome-extension://…“ z `content.js` v konzole pochádza z rozšírenia
  prehliadača, nie z nášho kódu (v inkognito nie je).
- Raycast na terén 128×128 (~33 tis. trojuholníkov) trvá ~2 ms (panel Claude) — 1× za snímok OK;
  pri balistike nehľadať dopad raycastom po krokoch, ale `heightAt` (porovnať y dráhy s výškou).
- Na Windows `TaskStop` zastaví len `npx`, proces Vite (node) beží ďalej → zastaviť podľa PID.
- Test bez kamery: umelé video z canvasu (`canvas.captureStream()`) → `HandPreview` a pod.
  Snímky panela Claude orezávajú pravý dolný roh (artefakt snímky, nie chyba rozloženia).
- Test logiky `HandTracker` bez kamery: podvrhnúť `{ detectForVideo() }` a `{ currentTime }`,
  volať `update(čas)` s ručným časom (postup v denníku 01.11., krok 2.6).
- `video.currentTime` pri živej kamere plynie spojito (nie po snímkach) → nový snímok zisťovať
  cez `requestVideoFrameCallback`. Pozor: v skrytej karte / skrytom paneli Claude sa nevolá.
- Meranie výkonu (notebook študenta, 144 Hz, GPU): bez kamery render 144 FPS; s detekciou
  render ~100 FPS, detekcia ~27 ms/snímok. Kamera notebooku dáva reálne ~16,5 snímok/s
  (aj pri 1280×720 a pri svetle; `getSettings()` hlási 30 — neplatí) → limit kamery, nie kódu.
  Meranie: `metadata.presentedFrames` z `requestVideoFrameCallback` za 3 s.
- Prvá detekcia trvá ~2,4 s (kompilácia GPU shaderov MediaPipe) — pri štarte nevadí;
  ak bude About/úvodná obrazovka, zahriať model za ňou.
- 02.11.2026 potvrdené: príčina ~16,5 snímok/s je automatická expozícia (málo svetla) —
  pri jasnej lampe kamera dáva 30 snímok/s. Dlhá expozícia = aj rozmazanie → pri prudkých
  pohyboch sa ruka stráca.
- Merania 3b (02.11.2026, pravá ruka, záznam R, 3 s; rýchlosť v dlaniach/s, hĺbka = ln-rast dlane/s):
  | pohyb | open | speed max | depth min/max | iné |
  |---|---|---|---|---|
  | pokoj, dlaň ku kamere | 0,89–0,91 | 0,15 | −0,14/+0,16 | nz −0,99 |
  | pomaly do strán | 0,71–0,87 | 4,0 | −0,43/+0,46 | |
  | rýchly švih do strán | 0,78–0,95 | 14,6 | −1,2/+1,5 | 3 snímky bez ruky; nz preskočí až na +0,96 (rozmazanie) |
  | voda: push ku kamere | 0,85–0,92 | 0,6 | −0,8/+1,0 | |
  | voda: kruh dlaňou | 0,85–0,92 | 3,4 | −1,0/+1,0 | |
  | oheň: päsť → úder s otvorením | 0,00–0,94 | 2,4 | −2,6/+4,2 | bez straty ruky; päsť má ny až 0,9 |
  | zem: dlaň dole, hore → prudko dole | 0,03–1,00 | 19,0 | −3,5/+2,9 | vy až 18,5; ny 0,35–0,99; 1 snímka bez ruky |
  | päsť ↔ dlaň pomaly | 0,00–0,94 | 0,6 | −0,7/+1,2 | zmena tvaru ruky sama hýbe hĺbkou do ~1,2 |
  Prvé 3 merania ~17 snímok/s, ďalšie 24–30 (svetlo).
- Balistika (15.11.2026): hod ide presne po lúči mierenia (oheň v = 18, g = 9,8, uhol −80°…+60°).
  Kamera sa pozerá nadol (~−34°) → z východzej polohy kamery dopad najďalej z ≈ −9 (vzdialený okraj
  terénu nedosiahne). Študent: nevadí (kamera sa dá otočiť), **„pocit“ hodu kalibrovať neskôr**
  (možnosti: hod nad lúč o +20°, alebo vyššia rýchlosť; výpočet dosahov v denníku 15.11.).
- Ak budú gestá „lepkavé“: kratšia expozícia cez `track.applyConstraints`
  (`exposureMode: 'manual'`) — nie všetky kamery to vedia. Do používateľskej príručky:
  hrať pri dobrom osvetlení.

## Denník
- 27.10.2026 — založený repozitár, `CLAUDE.md`, `PROGRES.md`; rozsah V0–V4 dohodnutý.
- 31.10.2026 — hranice technológií (CLAUDE.md); V0/1: prázdna scéna, `npm ci` funguje,
  konzola bez chýb (overené screenshotom v Chromiu).
- 01.11.2026 — krok 2 rozdelený na podkroky 2.1–2.7 (MediaPipe HandLandmarker ako kandidát;
  verziu balíka a odkaz na model overiť v 2.1).
- 01.11.2026 — 2.1 hotový: balík 1.1.1, wasm cez postinstall, model v `public/mediapipe/`;
  dev server vracia model aj wasm (200, správne veľkosti, `application/wasm`).
- 01.11.2026 — 2.2 hotový: kamera 640×480 OK (overil študent v Chrome), zamietnutý prístup →
  varovanie, scéna beží ďalej (overené aj v paneli prehliadača Claude).
- 01.11.2026 — 2.3 hotový: `HandLandmarker OK (GPU)` u študenta v Chrome aj v paneli Claude;
  sieť: wasm (SIMD) aj model len z localhost, žiadne CDN.
- 01.11.2026 — 2.4 hotový: študent overil „Ruka v zábere“ / „Ruka stratená“ a 21 bodov
  v `app.hand.landmarks`; bez kamery `app.hand === null`, bez chýb.
- 01.11.2026 — 2.5 hotový: body sedia na ruke (overil študent); zrkadlenie overené aj
  v paneli Claude na umelom videu (canvas → `captureStream`).
- 01.11.2026 — 2.6 hotový: test s podvrhnutým modelom (ruka / bez ruky / výnimka, ručný čas)
  odhalil blikanie tracking ↔ holding medzi snímkami kamery (60 Hz vs 30 Hz) → opravené
  (`lastFrameHadHand`); študent overil rámik a stavy na vlastnej kamere.
- 01.11.2026 — 2.7 hotový: meranie odhalilo, že detekcia bežala v každom snímku renderu
  (`currentTime` pri kamere plynie spojito) → `requestVideoFrameCallback`; render 45 → ~100 FPS.
  Kamera reálne ~16,5 snímok/s (overené cez `presentedFrames`, aj 1280×720). Model zapísaný
  do `CLAUDE.md`; `docs/` — kostry oboch príručiek podľa osnovy z pokynov.
- 02.11.2026 — krok 3: inšpirácia „Avatar“ (živly = bojové umenia; gramatika zber → mierenie →
  uvoľnenie), rozhodnutia o rozšíriteľnosti (2 ruky, varianty, kombá) zapísané do `CLAUDE.md`.
  3a príznaky ruky (študent napísal `openness`), overené 8 testami na kamere. Príčina ~16 snímok/s
  = automatická expozícia (pri lampe 30) → upozornenie „Málo svetla“. 3b merania 8 pohybov
  záznamníkom R → prahy. Rozsah zúžený na oheň (voda → V1). 3c `GestureRecognizer`: 12 testov
  na podvrhnutých príznakoch + simulácia cez `App`; študent overil celý cyklus na kamere
  (úder, švih, strata ruky, vyhasnutie po pomalom povolení päste — pridané na jeho podnet).
  Dokumentácia: systémová 3.2/3.3 (príznaky, merania, automat, zámer), používateľská 4.2 (gestá).
- 02.11.2026 — plán do konca semestra: V1 do konca 11. týždňa (6.12.), ~2 relácie/týždeň,
  11. týždeň = rezerva; úlohy rozpísané vo FlowSavvy (zoznam TUKE) s termínmi na koniec týždňa.
  Titulná strana dokumentácie → úloha 11. týždňa (dokumentácia do PDF). Krok 3 zatiaľ
  necommitnutý — commituje študent sám.
- 07.11.2026 — krok 3 medzitým commitnutý (`1a44060`). Prehliadka kódu so študentom (bez zmien
  v kóde): zhora nadol, po toku dát kamera → `hand` → `handFeatures` → `gestures` → zámer, potom
  `main`/`app`, `ui/` (prehľad), `sceneSetup` (podrobne, vrátane tieňovej kamery). Študent odpovedal
  na kontrolné otázky; ťažšie miesta: časové stavy `HandTracker` (bez nových snímok tracking → lost,
  holding nie), znamienka normály dlane, x v nezrkadlenom obraze (pohyb doprava → vx < 0).
  Drobnosť na neskôr (môže urobiť študent): `1000 / 30` v `app.js` → pomenovaná konštanta.
  Ďalej: krok 4 (rovná zem + kurzor ruky) — prepočet `intent.aim` → NDC pre `Raycaster` si študent
  premyslí pri úlohe.
- 07.11.2026 — V1/1 terén z heightmapy (úloha FlowSavvy, termín 8.11.): rozhodnutia — heightmap ako
  PNG v `public/` generovaný skriptom (Node + zlib, bez knižníc), 129 px = 128 políčok → vrchol =
  pixel; vrcholové farby namiesto textúry (rovnaký mechanizmus neskôr pre `groundState`); výška
  v bode cez `createHeightSampler` (fabrika/uzáver, nie trieda; `App.ground` ostal Mesh).
  Študent napísal cyklus posunu vrcholov (opravy: veľkosť vs. počet segmentov, chýbajúca mierka,
  tiene, duplicitný kód) a pokus o `heightAt` (čiarka v indexe `[row, col]`, `round` namiesto
  `floor` + zlomku, `lerp` na číslach) → Claude prepísal; vysvetlené `lerp`/`smoothstep` na
  príkladoch. `heightAt` overené proti raycastu (1000 bodov, max. rozdiel 0,017). Dokumentácia:
  systémová 3.2 (terén, výška v bode, kurzor na svahu), 3.3; používateľská 4.2 (veta o teréne).
  Commitnuté (`814f0a8`).
- 14.–15.11.2026 — úlohy do cvičenia 17.11. (FlowSavvy, termín 15.11.): dráha, myš, `groundState`
  + týždenné Anki. Dráha: študentovi vysvetlené vzorce (rovnomerne zrýchlený pohyb po osiach)
  a bisekcia; overené v Node aj v prehliadači (rovná zem x = 10,001 vs. 10; 300 hodov na terén).
  Hod presne po lúči nedosiahne vzdialený okraj terénu → študent: nevadí, kalibrovať neskôr.
  Na podnet študenta kotva ruky (štart mimo lúča → oblúk vidno zboku). Myš: 6 scenárov
  s ručným časom + kontrola v scéne. Nápad študenta „poloha ruky = kotva, natočenie = mierenie“
  → V4 (PROGRES + FlowSavvy, po V1). Dokumentácia: systémová 3.2/3.3, používateľská 4.2.
  Commitnuté študentom.
- 21.–22.11.2026 — `groundState` v 3 krokoch (dáta → zobrazenie → výstrel). Dáta overené v Node
  (stred/okraj, symetria, okraje mapy, 0,08 ms), zobrazenie snímkami (kurzor v strede škvrny =
  textúra nie je zrkadlená; vlhkosť 0,45 → 0,55, na tmavom lese slabo vidno), výstrel castom myšou
  s ručným časom. Test odhalil: záporné dt (čas „dozadu“) obrátilo vyhasínanie na zahrievanie celého
  terénu → dt obmedzené na 0..0,1 s. Študentovi vysvetlené, prečo rovná zem má tiež 128 × 128.
  Commitnuté študentom.
- 22.11.2026 — efekt ohňa v 2 krokoch (častice + oheň v ruke → guľa + záblesk). Prvá verzia ohňa
  v ruke bola biela preexponovaná škvrna (aditívne sčítanie) → jas častice 0,55, mäkší okraj, žlté
  jadro, silnejší pohyb nahor. Overené snímkami s ručným časom (let, dopad, 3 guľe naraz; 6,6 ms
  na snímok). Chyby `setPointerCapture` v konzole = artefakt testu s umelými udalosťami myši.
  Commitnuté študentom.
- 22.11.2026 — terén horí v 6 krokoch (pravidlá → palivo z terénu → farba spáleniny → plamene →
  zapojenie → dokumentácia). Pravidlá overené v Node (tráva 6 s, skala nehorí, 0,09 ms), v prehliadači
  58 horiacich buniek → po 12 s všetky dohoreli a ostali spálené. Prvá spálenina mala zubatý okraj
  (spálenina skáče 1 → 0) → pravidlo kúdolu (horúca bunka sčernie najviac na 0,5).
  Commitnuté študentom.
- 22.11.2026 — About pri štarte (`ui/about.js`); overené v paneli (okno nad scénou, po „Pokračovať“
  zmizne, scéna beží). V paneli je kamera blokovaná → stav ostane „Načítavam…“; skutočnú kameru
  a zapnutie gest po zatvorení overí študent. Učiteľ (meno) v About zatiaľ chýba — doplniť.
  Necommitnuté — commituje študent.
- 24.11.2026 — export Anki (kolóda `TUKE::PG::Zadanie`): 36 kariet s anotáciami študenta roztriedených
  do fronty (sekcia „Anki anotácie“).
- 24.–28.11.2026 — anotácie rozobrané postupne (tok dát: kamera → ruka → gestá → terén → mierenie → scéna →
  stav zeme); študent dostal vysvetlenie ku každej (stav vs. fáza automatu, zrkadlenie, NDC/unproject,
  normalAt, častice, shader ohňa, GroundState/GroundView, kúdol). Kód projektu sa nemenil. Kolóda
  prebudovaná; pred importom treba mať v Anki zálohu — „Update notes“ prepíše aj pole Anotacia (vymaže ho).
- **Vzhľad (13.12.):** obloha = kupola (SphereGeometry, BackSide, vlastný shader): horizont → zenit
  `smoothstep(0, 0,55, smer.y)` (pôvodne `pow(y, 0,45)` → ostrá hrana na obzore), slnko v smere
  `SUN_POSITION` (kotúč s jasom 2 + žiara) → zhoduje sa so svetlom a tieňmi. Hmla `THREE.Fog`
  farby horizontu (28 → 95). Vlastné shadery hmlu podporujú cez chunky `fog_pars_*`, `fog_vertex`,
  `fog_fragment` + `UniformsLib.fog`, `fog: true`; aditívny oheň hmla len stlmí (nepripočíta farbu).
  Bloom: `EffectComposer` → `RenderPass` → `UnrealBloomPass` (sila 0,7, polomer 0,45, prah 0,95)
  → `OutputPass`. Scéna sa kreslí do lineárneho HDR bufferu → farby efektov písané ako sRGB treba
  previesť `sRGBTransferEOTF` (inak vyblednú); záporné zložky najprv orezať (pow → NaN a bloom NaN
  rozmazal po celej obrazovke — modrý obraz). Cena: ~0,9 ms/snímku (bez bloomu 0,6, bez composera 0,4).
- **Oprava vzhľadu po bloome (13.12.):** odlesk slnka na vode 1,5 → 0,6 a farba vody orezaná na 1
  (v HDR svietil ako reflektor). Kaluž tlmí náraz: hlbšia ako 0,04 → bez úlomkov, kráter plytší
  úmerne hĺbke, od 0,15 žiadny (`DEBRIS_MAX_PUDDLE`, `CRATER_MAX_PUDDLE` v cast/projectiles.js).
  `WaterSurface.update` rozdelený na `writeFlow`, `writeWetVertex`, `writeDryVertex` (výsledok
  overený ako totožný). Oheň: častica = jazyk plameňa v štvorci bodu (šírka sin(π·h^0,55),
  kývanie sínusom v čase podľa náhodného seedu z `gl_VertexID`), jadro jasnejšie ako 1 → bloom;
  farby ohňa písané priamo lineárne (aditívny efekt bez prevodu sRGB). Dym nad horiacou zemou
  a para zdieľajú materiál chumáčov `fx/puffs.js` (farba, nepriehľadnosť, rast ako parametre).
- **Správanie ohňa (13.12.):** tri sústavy častíc — plamene (zem + ruka; jazyk stojí, narastie
  a opadne `uPulse`, starnúci sa stáča nahor `uCurl 0,7` → zvíjajúci sa trs), guľa (+ výšľah pri
  dopade; `uCurl 0`, život 0,1–0,22 s) a iskry. Smer jazyka = nahor − rýchlosť zdroja · koeficient
  (`BALL_FLOW 0,5`, `HAND_FLOW 1,2`, rýchlosť ruky z posunu kotvy, vyhladená), uložený pri vzniku
  v atribúte `aDirection`; vo vertex shaderi premietnutý na obrazovku (`screenDirection`: rozdiel
  priemetov, korekcia pomeru strán, smer ku kamere → nahor), fragment shader otočí tvar jazyka.
  Spodok jazyka posunutý do miesta častice (nie stred štvorca). Miešanie premultiplied
  (`One, OneMinusSrcAlpha`, alfa · `COVER 0,7`) → jas trsu sa nasýti namiesto bieleho fľaku.
  Iskry: vlastný shader, elipsa natiahnutá podľa rýchlosti, farba od bielo-žltej (nad 1 → bloom)
  po červenú, gravitácia; počet 6 (piesok) … 40 (skala) a rýchlosť podľa tvrdosti zeme
  (`Craters.hardnessAt`, nový parameter `impact(…, hardness)` rozhrania efektu živlu).
- **GUI (13.12.):** `ui/settingsPanel.js`, lil-gui 0.21.0 (presná verzia, lokálne v node_modules,
  CSS si vkladá sám → offline). Panel vpravo hore, na začiatku zbalený: Čas (rýchlosť 0,1–3×
  `App.timeScale`, pauza `App.paused` — kamera a cast idú ďalej, stojí len simulácia; krok sa
  obmedzí `MAX_DT` až po násobení rýchlosťou), Zobrazenie (preset kvality `QUALITY` v app.js:
  nízka 0,75 px · bez bloomu · hustota 0,4 / stredná 1 · bloom · 0,7 / vysoká ≤2 · bloom · 1;
  hustota = násobok počtu plameňov, dymu a pary na zemi; dráha kúzla; náhľad kamery), živel myši
  (`.listen()` → sleduje aj klávesy 1/2), obnoviť terén (nevratné → `window.confirm`).
  Reset: `Craters.reset` (výšky z kópie pri štarte, vrcholy, normály), `GroundState.reset`,
  `WaterSurface.reset` → `WaterWaves.reset`. Overené: po resete výšky aj stav presne ako na začiatku.
- **Dve ruky — vstup (13.12.):** `numHands: 2` (`MAX_HANDS`). `HandTracker.hands[0..1]` = pevné
  miesta (`TrackedHand`: stav tracking/holding/lost, body, handedness); detekcia sa priradí k miestu
  podľa blízkosti zápästia k minulej polohe (obe poradia, lacnejšie vyhrá; voľné miesto = cena 0,25)
  → ruka si drží miesto aj pri zámene Left/Right v MediaPipe. Left/Right sa prehadzuje (nezrkadlený
  obraz). `HandInput.slots` = na ruku príznaky, `HandMotion`, `GestureRecognizer` (`enableGestures`);
  kým jedna ruka castuje (`casterIndex`), ostatné sa nepýtajú → druhý cast nezačne. Náhľad kreslí
  obe ruky, kúzelník oranžovo. Overené umelými dátami (priradenie pri prehodenom poradí aj
  označení, holding → lost; blokovanie druhej ruky počas castu).
- **Sila zo štipky (13.12.):** príznak `pinch` = vzdialenosť špičiek palca a ukazováka / veľkosť
  dlane (`pinchRatio`). Zber je len prah: `intent.power` pri zbere = postup zberu, pri mierení
  a výstrele = `aimPower` (každý cast začína `DEFAULT_POWER 0,5`). `HandInput.updateModifierPower`:
  druhá ruka (nie kúzelník) → štipka 0,3 … 1,1 → 0..1, vyhladené exponenciálne (8/s ≈ 0,3 s);
  bez druhej ruky sila ostáva. Myš: koliesko počas mierenia ±0,1 (mimo castu koliesko ovláda
  kameru). Sila ako pásik v náhľade aj v paneli výkonu. Štipka v ladiacom texte a v zázname R.
- **Sila vo vzhľade (13.12.):** `powerScale(power, atZero, atOne)` (fxMath) — sila 0,5 = násobok 1
  (predvolená sila vyzerá ako pred zavedením sily), k 0 / 1 lineárne. Oheň: atribút častice `aHeat`
  (particles.js, predvolene 0,5) → shader mieša od tmavšej červenej (slabý) po svetlé jadro a modrý
  okraj (silný, jas mierne znížený, inak sa s bloomom prepáli do bielej); guľa väčšia (×0,7…1,35),
  dlhší chvost (život častíc ×0,8…1,7), kráter hlbší (`CRATER.fire.depthByPower` ×0,4…1,6).
  Voda: len veľkosť gule (`ballRadius`, ×0,4…1,5; v ruke aj za letu rovnaká), tvar slzy a rýchlosť
  sa nemenia, nekope; množstvo a polomer zmočenia podľa sily (`HIT.water`). Prvý pokus (prúd,
  rýchlosť, kopanie od prahu) bol zložitý → zjednodušené. V ruke: počas zberu zobrazená sila
  0 → 0,5 (bez skoku na začiatku mierenia).
