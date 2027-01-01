import { all, get } from '../db.js';
export const ECONOMY_VERSION = 2;
export const WEEKLY_OPERATING_COST = { 1: 14000, 2: 7000, 3: 3500 };
export function financialOutlook(gameId, team) {
  const roster = all(`SELECT salary,value,retained FROM athletes WHERE game_id=? AND team_id=? AND academy=0 AND retired=0`, gameId, team.id);
  const monthlySalaries = roster.reduce((sum, a) => sum + a.salary, 0);
  const weeklyOperatingCost = WEEKLY_OPERATING_COST[team.division];
  const requiredReserve = monthlySalaries + 4 * weeklyOperatingCost;
  const renewalFees = roster.filter((a) => !a.retained).reduce((sum, a) => sum + Math.round(a.value * .06), 0);
  const budget = get(`SELECT budget FROM teams WHERE id=?`, team.id)?.budget ?? team.budget;
  return { monthlySalaries, weeklyOperatingCost, requiredReserve, renewalFees, fundingGap: Math.max(0, requiredReserve + renewalFees - budget), seasonOperatingCost: weeklyOperatingCost * 16, seasonSalaries: monthlySalaries * 4 };
}
