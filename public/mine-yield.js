export const MINE_HOUR=3600000, MINE_ROLL_MS=1000;
export const WORK_PER_FATIGUE=2*MINE_HOUR, RESIDUAL_SHARE=.01, AG_CHANCE=.025;
export const finds={Pending:8,D:8,C:12,B:17,A:25,S:36,SS:47,SSS:63,Ubers:79,AG:100};
export const rateWeight=(rarity,level)=>Math.round(finds[rarity]*(1+.12*(level-1)));
export const restedChance=weight=>AG_CHANCE*weight/finds.AG;
export const fatigueCapacity=level=>24+6*(level-1);
export function expectedYield(rarity,level,debt){
  // Sum each second's chance, including the residual chance at full fatigue.
  const ticks=12*MINE_HOUR/MINE_ROLL_MS,capacity=fatigueCapacity(level),wearPerRoll=MINE_ROLL_MS/WORK_PER_FATIGUE;
  const declining=Math.max(0,Math.min(ticks,Math.ceil((capacity-debt)/wearPerRoll)));
  const meanDebt=debt+(declining-1)*wearPerRoll/2;
  const effectiveRolls=declining*(1-(1-RESIDUAL_SHARE)*meanDebt/capacity)+(ticks-declining)*RESIDUAL_SHARE;
  return restedChance(rateWeight(rarity,level))*effectiveRolls;
}
