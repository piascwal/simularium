// Chaque test vérifie un comportement visible, pas une valeur interne. Les seuils sont larges :
// ils signalent une régression franche, pas une variation de tirage.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { scene, wall, add, prepare, run, median, rand, seedRng, field, close, PRIMITIVES } from './harness.mjs';

after(close);

function colony(W, H, obstacles, seconds) {
  const s = scene('ants', W, H, { obstacles });
  add(s, 'reine', W / 2, H / 2);
  for (let i = 0; i < 8; i++) add(s, i < 6 ? 'ouvriere' : 'eclaireuse', W / 2 + 30 * Math.cos(i), H / 2 + 30 * Math.sin(i));
  s.food.push({ x: W * 0.15, y: H * 0.2, r: 26, qty: 60, maxQty: 60 }, { x: W * 0.85, y: H * 0.8, r: 26, qty: 60, maxQty: 60 });
  prepare(s);
  let delivered = 0;
  const loaded = new Map();
  run(s, seconds, () => {
    for (const a of s.agents) {
      if (loaded.get(a.id) && !a._carryingFood) delivered++;
      loaded.set(a.id, a._carryingFood);
    }
  });
  return { delivered, s };
}
const seeds = (n, f) => Array.from({ length: n }, (_, i) => { seedRng(i + 1); return f(); });

test('les fourmis rapportent la nourriture en terrain ouvert', () => {
  assert.ok(median(seeds(3, () => colony(1008, 560, [], 120).delivered)) >= 60);
});

test('les fourmis rapportent la nourriture malgré deux murs', () => {
  const W = 1008, H = 560;
  const walls = () => [wall(12, [W * 0.3, H * 0.1], [W * 0.3, H * 0.62]), wall(12, [W * 0.7, H * 0.38], [W * 0.7, H * 0.9])];
  assert.ok(median(seeds(3, () => colony(W, H, walls(), 150).delivered)) >= 30);
});

test('le champ de distances avance en ligne droite et respecte les murs', () => {
  const open = field.computeDistanceField([{ x: 100, y: 100 }], 600, 400, []);
  const flow = field.flowAt(open, 400, 220), want = Math.hypot(-300, -120);
  assert.ok(Math.hypot(flow.x + 300 / want, flow.y + 120 / want) < 0.08);
  const closed = field.computeDistanceField([{ x: 100, y: 100 }], 600, 400, [wall(8, [300, -50], [300, 450])]);
  assert.equal(field.distanceAt(closed, 500, 200), -1);
  assert.equal(field.flowAt(closed, 500, 200), null);
});

function room(n, { speed = 26, friction = 1, gap = 20, W = 660, H = 480 } = {}) {
  const x = W * 0.74, s = scene('foule', W, H, { crowdFriction: friction });
  s.sliders.speed = speed;
  s.obstacles = [wall(8, [x, -H], [x, H / 2 - gap / 2 - 8]), wall(8, [x, H / 2 + gap / 2 + 8], [x, H * 2])];
  s.exits = [{ x: W * 0.92, y: H / 2, r: 22 }];
  for (let i = 0; i < n; i++) add(s, 'pieton', W * 0.08 + rand() * (x - W * 0.08 - 30), H * 0.12 + rand() * H * 0.76);
  prepare(s);
  return s;
}
const evacuate = (s, max = 180) => { run(s, max, () => s.agents.length === 0); return s.t; };

test('toute la salle s’évacue par la porte', () => {
  for (const s of seeds(3, () => { const r = room(45); evacuate(r); return r; })) assert.equal(s.agents.length, 0);
});

test('à la porte, se presser cesse de payer à cause du frottement', () => {
  const time = (speed, friction) => median(seeds(3, () => evacuate(room(80, { speed, friction }))));
  const rough = time(100, 1) / time(50, 1), smooth = time(100, 0) / time(50, 0);
  assert.ok(rough > 0.8, `avec frottement, doubler la vitesse divise le temps par ${1 / rough}`);
  assert.ok(smooth < 0.7, `sans frottement, le rapport est ${smooth}`);
});

test('les piétons ne se superposent pas et ne traversent pas les murs', () => {
  seedRng(4);
  const s = room(60, { speed: 60 });
  run(s, 20, () => {
    for (const a of s.agents) {
      assert.ok(Number.isFinite(a.x) && Number.isFinite(a.y));
      for (const o of s.obstacles) if (a.y > Math.min(o.points[0].y, o.points[1].y) && a.y < Math.max(o.points[0].y, o.points[1].y)) assert.ok(Math.abs(a.x - o.points[0].x) > 8);
    }
  });
  let worst = Infinity;
  for (const a of s.agents) for (const b of s.agents) if (a !== b) worst = Math.min(worst, Math.hypot(a.x - b.x, a.y - b.y));
  assert.ok(worst > 6, `deux piétons à ${worst} px`);
});

test('la foule contourne l’alarme et change de sortie', () => {
  seedRng(2);
  const s = scene('foule', 880, 495);
  s.exits = [{ x: 810, y: 247, r: 22 }, { x: 44, y: 247, r: 22 }];
  s.alarms = [{ x: 748, y: 247, r: 10 }];
  for (let i = 0; i < 40; i++) add(s, 'pieton', 130 + rand() * 440, 75 + rand() * 340);
  prepare(s);
  let closest = Infinity;
  run(s, 90, () => { for (const a of s.agents) closest = Math.min(closest, Math.hypot(a.x - 748, a.y - 247)); });
  assert.equal(s.agents.length, 0);
  assert.ok(closest > 40, `passage à ${closest} px de l’alarme`);
});

test('deux sorties se partagent la foule', () => {
  seedRng(3);
  const s = scene('foule', 600, 400);
  s.exits = [{ x: 400, y: 200, r: 22 }, { x: 40, y: 200, r: 22 }];
  for (let i = 0; i < 80; i++) add(s, 'pieton', 230 + rand() * 60, 60 + rand() * 280);
  prepare(s);
  const last = new Map();
  run(s, 60, () => { for (const a of s.agents) last.set(a.id, a._exit); });
  const left = [...last.values()].filter((k) => k === 1).length;
  assert.ok(left >= 4 && left < 40, `${left} sur 80 prennent la sortie éloignée`);
});

test('sans issue, la foule ne s’écrase pas contre un mur', () => {
  seedRng(5);
  const s = scene('foule', 600, 400, { obstacles: [wall(8, [300, -50], [300, 450])] });
  s.exits = [{ x: 550, y: 200, r: 22 }];
  for (let i = 0; i < 20; i++) add(s, 'pieton', 60 + rand() * 180, 60 + rand() * 280);
  prepare(s);
  run(s, 20);
  assert.ok(s.agents.every((a) => a._rule === 'sansIssue' && a.x < 300));
});

test('sans issue, une alarme éloigne la foule sans l’écraser contre le mur opposé', () => {
  seedRng(6);
  const s = scene('foule', 400, 400, { obstacles: [wall(8, [300, -50], [300, 450])], exits: [{ x: 370, y: 200, r: 22 }], alarms: [{ x: 150, y: 200, r: 10 }] });
  for (let i = 0; i < 30; i++) add(s, 'pieton', 60 + rand() * 180, 60 + rand() * 280);
  prepare(s);
  run(s, 20);
  assert.ok(s.agents.every((a) => a._rule === 'sansIssue' && a.x < 300));
  let overlap = 0;
  for (const a of s.agents) for (const b of s.agents) if (a.id < b.id) overlap = Math.max(overlap, 10 - Math.hypot(a.x - b.x, a.y - b.y));
  assert.ok(overlap < 2, `chevauchement ${overlap}`);
});

test('la foule emprunte un couloir sinueux à peine plus large qu’un corps, jusqu’à une sortie à demi murée', () => {
  seedRng(7);
  // Couloir de 13 à 15 px entre deux traits parallèles, comme on en dessine au doigt sur un téléphone.
  const bend = (dx) => Array.from({ length: 25 }, (_, i) => [180 + dx + 14 * Math.sin(i / 4), 160 + i * 10]);
  const s = scene('foule', 360, 600, {
    obstacles: [
      wall(8, [-20, 160], ...bend(-15.5)), wall(8, ...bend(15.5), [380, 400]), wall(8, bend(15.5)[0], [380, 160]),
      wall(8, [155, 470], [205, 470]),
    ],
    exits: [{ x: 180, y: 470, r: 22 }],
    alarms: [{ x: 260, y: 200, r: 10 }],
  });
  for (let i = 0; i < 25; i++) add(s, 'pieton', 40 + rand() * 280, 20 + rand() * 110);
  prepare(s);
  run(s, 60, (w) => w.totalEvacuated === 25);
  assert.equal(s.totalEvacuated, 25);
});

test('un mur dessiné en deux traits superposés ne pousse pas deux fois', () => {
  const travel = (copies) => {
    seedRng(8);
    const s = scene('foule', 400, 200, { exits: [{ x: 380, y: 100, r: 22 }] });
    for (let i = 0; i < copies; i++) s.obstacles.push(wall(8, [150, -20], [150, 85]), wall(8, [150, 115], [150, 220]));
    for (let i = 0; i < 12; i++) add(s, 'pieton', 30 + (i % 4) * 14, 70 + Math.floor(i / 4) * 25);
    prepare(s);
    run(s, 40, (w) => w.totalEvacuated === 12);
    return s.totalEvacuated === 12 ? s.t : Infinity;
  };
  assert.equal(travel(3), travel(1));
});

test('un prédateur rapide fait fuir de plus loin, un prédateur qui s’éloigne ne fait pas fuir', () => {
  const flees = (distance, angle, speed) => {
    const s = scene('poisson', 900, 540);
    const f = add(s, 'poisson', 300 + distance, 270), p = add(s, 'predateur', 300, 270);
    p.angle = angle; p._lastSpeed = speed;
    run(s, 1 / 60);
    return f.isPanicking;
  };
  assert.equal(flees(70, 0, 45), true);
  assert.equal(flees(70, Math.PI, 45), false);
  assert.equal(flees(110, 0, 45), false);
  assert.equal(flees(110, 0, 100), true);
});

test('le banc se voit à travers les bords d’un monde sans limite', () => {
  const polar = median(seeds(3, () => {
    const s = scene('poisson', 900, 540, { boundaryMode: 'wrap' });
    for (let i = 0; i < 14; i++) add(s, 'poisson', 340 + rand() * 220, 160 + rand() * 220);
    run(s, 60);
    return Math.hypot(s.agents.reduce((c, a) => c + Math.cos(a.angle), 0), s.agents.reduce((c, a) => c + Math.sin(a.angle), 0)) / 14;
  }));
  assert.ok(polar > 0.75, `alignement ${polar}`);
});

test('le chasseur de Heider-Simmel contourne un mur et finit par bousculer', () => {
  const shoves = seeds(4, () => {
    const s = scene('heider', 740, 460, { obstacles: [wall(10, [333, 69], [333, 391])] });
    add(s, 'chasseur', 185, 200); const f = add(s, 'fugitif', 480, 300);
    let n = 0, last;
    run(s, 60, () => { if (f._stumbleUntil !== last) { last = f._stumbleUntil; n++; } });
    return n;
  });
  assert.ok(shoves.every((n) => n >= 1 && n < 25), `bousculades : ${shoves}`);
});

test('toute règle citée à l’écran existe au catalogue', () => {
  seedRng(6);
  const { s } = colony(700, 500, [], 40);
  for (const a of s.agents) assert.ok(PRIMITIVES[a._rule], `règle inconnue : ${a._rule}`);
  for (const [id, p] of Object.entries(PRIMITIVES)) {
    if (p.status === 'established') assert.ok(p.ref && p.found, `${id} se dit établi sans source`);
  }
});
