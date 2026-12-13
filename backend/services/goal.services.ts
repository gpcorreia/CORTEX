import {
  createGoal,
  getBestRevenueDay,
  getGoals,
  syncGoals,
} from "../repositories/goal.repository.js";

const roundMoney = (value: number) => Math.round(value * 100) / 100;

export async function getGoalOverview() {
  const synced = await syncGoals();
  const [goals, bestDay] = await Promise.all([getGoals(), getBestRevenueDay()]);
  const mapped = goals.map((goal) => ({
    id: goal.id,
    metric: goal.metric,
    targetEur: Number(goal.target_eur),
    status: goal.status,
    achievedOn: goal.achieved_on,
    achievedValueEur: goal.achieved_value_eur === null
      ? null
      : Number(goal.achieved_value_eur),
  }));
  const nextGoal = mapped.find((goal) => goal.status === "active") ?? null;

  return {
    goals: mapped,
    bestDay: {
      date: bestDay.date,
      revenueEur: roundMoney(bestDay.revenue_eur),
    },
    nextGoal,
    synced,
  };
}

export async function createRevenueGoal(targetEur: number) {
  const goal = await createGoal(targetEur);
  await syncGoals();
  return goal;
}
