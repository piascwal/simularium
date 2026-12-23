import type { AgentTypeDef, ScenarioId } from '../core/types';

// Silhouettes des agents, dessinées à l'origine et tournées vers +x. Purement visuel : le rayon
// de collision reste celui de TYPES[type].radius, jamais lu ni modifié ici.
export interface Pose {
  phase: number;       // cadence de marche / nage
  stride: number;      // 0 (immobile) à 1 (pleine allure)
  seed: number;        // variation individuelle stable
  panic?: boolean;
  carrying?: 'food' | 'corpse' | null;
}

type Ctx = CanvasRenderingContext2D;

const COATS = ['#f1dcb4', '#e98b68', '#9cc7dc', '#ece7dc', '#e2b545', '#b9a5cf'];
const HAIR = ['#2a1d17', '#4b3021', '#1a1a1f', '#8a6238', '#6e6a66'];

function ellipse(ctx: Ctx, x: number, y: number, rx: number, ry: number, rot = 0): void {
  ctx.beginPath(); ctx.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2); ctx.fill();
}

// Heider-Simmel : des formes nues, volontairement sans yeux ni membres. Leur en ajouter
// soufflerait la réponse à l'observateur, alors que l'expérience mesure ce qu'il projette seul.
function drawForm(ctx: Ctx, def: AgentTypeDef, color: string): void {
  ctx.fillStyle = color;
  ctx.beginPath();
  switch (def.shape) {
    case 'triangleBig': ctx.moveTo(13, 0); ctx.lineTo(-9, 9); ctx.lineTo(-9, -9); break;
    case 'triangleSmall': ctx.moveTo(9, 0); ctx.lineTo(-6, 6); ctx.lineTo(-6, -6); break;
    case 'circle': ctx.arc(0, 0, 7, 0, Math.PI * 2); break;
    case 'square': ctx.rect(-6, -6, 12, 12); break;
  }
  ctx.closePath(); ctx.fill();
}

const ANT_SCALE: Record<string, number> = { soldat: 1.4, intrus: 1.45, reine: 1.75 };

function drawAnt(ctx: Ctx, type: string, color: string, p: Pose): void {
  const s = ANT_SCALE[type] ?? 1;
  ctx.scale(s, s);
  const body = type === 'intrus' ? '#4d0c12' : '#35190b';
  ctx.strokeStyle = body; ctx.lineWidth = 0.9; ctx.lineCap = 'round';
  ctx.beginPath();
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      // Marche en tripode alterné : pattes avant/arrière d'un côté avec la médiane de l'autre.
      const swing = Math.sin(p.phase + ((i + (side > 0 ? 1 : 0)) % 2) * Math.PI) * 1.6 * p.stride;
      const bx = 2.2 - i * 1.6, reach = (1 - i) * 3.4 + swing;
      ctx.moveTo(bx, side * 1);
      ctx.lineTo(bx + reach * 0.5, side * 4);
      ctx.lineTo(bx + reach, side * 6.4);
    }
    ctx.moveTo(6.6, side * 0.8);
    ctx.lineTo(8.6, side * 2.4);
    ctx.lineTo(10.8, side * (2 + Math.sin(p.phase * 0.5 + side) * 0.7));
  }
  if (type === 'soldat' || type === 'intrus') {
    for (const side of [-1, 1]) { ctx.moveTo(7.2, side * 1.6); ctx.quadraticCurveTo(10, side * 1.8, 9.6, side * 0.3); }
  }
  ctx.stroke();
  ctx.fillStyle = body;
  ellipse(ctx, 1.2, 0, 2.9, 1.5);
  ellipse(ctx, 5.4, 0, 2.3, type === 'soldat' || type === 'intrus' ? 2.5 : 2);
  // L'abdomen porte la couleur de caste, la même que dans la barre et les courbes.
  ctx.fillStyle = color;
  ellipse(ctx, type === 'reine' ? -6 : -4.6, 0, type === 'reine' ? 6 : 4, type === 'reine' ? 3.7 : 2.8);
  ctx.fillStyle = 'rgba(255,255,255,.38)';
  ellipse(ctx, type === 'reine' ? -6.4 : -5, -1, type === 'reine' ? 3 : 1.7, 0.7);
  if (p.carrying === 'food') { ctx.fillStyle = '#d3264a'; ellipse(ctx, 10, 0, 2.6, 2.6); ctx.fillStyle = 'rgba(255,255,255,.55)'; ellipse(ctx, 9.4, -0.8, 0.8, 0.6); }
  if (p.carrying === 'corpse') { ctx.fillStyle = '#8b8068'; ellipse(ctx, 10.6, 0, 1.7, 4, 0.2); }
}

function drawFish(ctx: Ctx, type: string, color: string, p: Pose): void {
  const hunter = type === 'predateur';
  const s = hunter ? 1.95 : 1;
  ctx.scale(s, s);
  const wag = Math.sin(p.phase) * (0.35 + 0.65 * p.stride) * (hunter ? 1.6 : 2.2);
  if (hunter) {
    // Nageoires pectorales : silhouette de requin vue de dessus.
    ctx.fillStyle = '#b93422';
    ctx.beginPath();
    ctx.moveTo(4, 1.5); ctx.lineTo(-1.5, 7.4); ctx.lineTo(-1, 1.5);
    ctx.lineTo(-1, -1.5); ctx.lineTo(-1.5, -7.4); ctx.lineTo(4, -1.5); ctx.closePath(); ctx.fill();
  }
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(10, 0);
  ctx.bezierCurveTo(6, -3.6, 0, -3.6, -7, wag * 0.6 - 0.7);
  ctx.lineTo(-12, wag * 1.5 - 3); ctx.lineTo(-10.2, wag * 1.3); ctx.lineTo(-12, wag * 1.5 + 3);
  ctx.lineTo(-7, wag * 0.6 + 0.7);
  ctx.bezierCurveTo(0, 3.6, 6, 3.6, 10, 0);
  ctx.fill();
  // Dos plus sombre, puis reflet du côté de la lumière.
  ctx.strokeStyle = hunter ? '#a42a1a' : 'rgba(170,96,14,.65)'; ctx.lineWidth = hunter ? 1.3 : 1.1; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(6, 0); ctx.quadraticCurveTo(0, 0, -6, wag * 0.5); ctx.stroke();
  ctx.fillStyle = hunter ? '#3c0d06' : '#17343c';
  ellipse(ctx, 6.6, -1.5, 0.65, 0.65); ellipse(ctx, 6.6, 1.5, 0.65, 0.65);
}

function drawPerson(ctx: Ctx, color: string | null, p: Pose): void {
  const coat = color ?? COATS[p.seed % COATS.length];
  const step = Math.sin(p.phase) * 3.4 * p.stride;
  ctx.fillStyle = '#10141b';
  ellipse(ctx, 0.6 + step, -2.5, 3, 1.5); ellipse(ctx, 0.6 - step, 2.5, 3, 1.5);
  ctx.strokeStyle = coat; ctx.lineWidth = 2.6; ctx.lineCap = 'round';
  ctx.beginPath();
  if (p.panic) { ctx.moveTo(0, -5.6); ctx.lineTo(6.4, -6.6); ctx.moveTo(0, 5.6); ctx.lineTo(6.4, 6.6); }
  else { ctx.moveTo(0, -5.8); ctx.lineTo(1 - step, -6.6); ctx.moveTo(0, 5.8); ctx.lineTo(1 + step, 6.6); }
  ctx.stroke();
  ctx.fillStyle = coat; ellipse(ctx, 0, 0, 3.9, 6.8);
  ctx.fillStyle = 'rgba(0,0,0,.16)'; ellipse(ctx, -1.6, 0, 2.1, 5.8);
  ctx.fillStyle = HAIR[(p.seed >> 3) % HAIR.length]; ellipse(ctx, 0.6, 0, 3.5, 3.3);
}

export function drawFigure(ctx: Ctx, scene: ScenarioId, type: string, def: AgentTypeDef, p: Pose, panicColor: string): void {
  if (scene === 'heider') drawForm(ctx, def, p.panic ? panicColor : def.color);
  else if (scene === 'ants') drawAnt(ctx, type, def.color, p);
  else if (scene === 'poisson') drawFish(ctx, type, p.panic ? panicColor : def.color, p);
  else drawPerson(ctx, p.panic ? panicColor : null, p);
}

// Ombre portée : la même silhouette réduite à une tache simple, moins coûteuse qu'un shadowBlur
// par agent (l'ancien rendu en posait un sur chacun, à chaque image).
export function drawFigureShadow(ctx: Ctx, scene: ScenarioId, def: AgentTypeDef, type: string, color: string): void {
  if (scene === 'heider') { drawForm(ctx, def, color); return; }
  ctx.fillStyle = color;
  if (scene === 'ants') { const s = ANT_SCALE[type] ?? 1; ellipse(ctx, 0, 0, 9 * s, 3.4 * s); }
  else if (scene === 'poisson') { const s = type === 'predateur' ? 1.95 : 1; ellipse(ctx, 0, 0, 9 * s, 2.8 * s); }
  else ellipse(ctx, -1, 0, 5, 7.4);
}

export function hashId(id: string): number {
  let h = 7;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return h;
}

// Vignette d'un type d'agent pour la barre d'outils : exactement la silhouette vue en scène.
export function figureIcon(scene: ScenarioId, type: string, def: AgentTypeDef, size = 34): string {
  const c = document.createElement('canvas');
  const dpr = 3;
  c.width = c.height = size * dpr;
  const ctx = c.getContext('2d')!;
  ctx.scale(dpr, dpr);
  ctx.translate(size / 2, size / 2);
  const big = type === 'predateur' ? 0.72 : type === 'reine' ? 0.95 : type === 'soldat' || type === 'intrus' ? 1.05 : 1.35;
  ctx.scale(big, big);
  ctx.rotate(-Math.PI / 4);
  drawFigure(ctx, scene, type, def, { phase: 0.9, stride: 0.8, seed: 0 }, def.color);
  return c.toDataURL();
}
