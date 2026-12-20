// Pasivas (automáticas). Cada una puede implementar ganchos:
//   init(sim, b, params) · onTick(sim, b, dt, params) · modifyIncoming(sim, b, hit, params) -> hit
//   modifyOutgoing(sim, b, hit, params) -> hit · onDamaged(sim, b, dmg, params) · onAttack(sim, b, params)
//   speedMul(sim, b, params) -> número
// El JSON del personaje elige cuál usa ("pasiva": { "id", "params" }).
import { spiderSense } from './spiderSense.js';
import { SPECIAL_PASSIVES } from '../special/index.js';
import { unstableSerum, unbreakable, hydraRecovery, elasticBody, stalker, electricCharge, secondLife } from './simple.js';

export const PASSIVES = {
  sentidoAracnido: spiderSense,
  sueroInestable: unstableSerum,
  inquebrantable: unbreakable,
  recuperacionHydra: hydraRecovery,
  cuerpoElastico: elasticBody,
  acecho: stalker,
  cargaElectrica: electricCharge,
  segundaVida: secondLife,
  ...SPECIAL_PASSIVES,
};

export function runPassive(sim, b, hook, value) {
  const p = b.ch.pasiva;
  const impl = p && PASSIVES[p.id];
  if (!impl?.[hook]) return value;
  const out = hook === 'onTick' ? impl[hook](sim, b, value, p.params) : impl[hook](sim, b, value, p.params);
  return out === undefined ? value : out;
}

export function initPassive(sim, b) {
  b.passive = { ready: false };
  const p = b.ch.pasiva;
  PASSIVES[p?.id]?.init?.(sim, b, p.params);
}
