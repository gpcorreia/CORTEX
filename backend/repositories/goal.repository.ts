import { supabase } from "../configs/supabase.js";

export type GoalRow = {
  id: string;
  metric: "daily_revenue";
  target_eur: number;
  status: "active" | "achieved";
  achieved_on: string | null;
  achieved_value_eur: number | null;
  created_at: string;
  updated_at: string;
};

export async function syncGoals(): Promise<number> {
  const { data, error } = await supabase.rpc("ec_sync_revenue_goals");
  if (error) throw new Error(`Erro ao sincronizar objetivos: ${error.message}`);
  return Number(data ?? 0);
}

export async function getGoals(): Promise<GoalRow[]> {
  const { data, error } = await supabase
    .from("ec_goals")
    .select("*")
    .order("target_eur", { ascending: true });
  if (error) throw new Error(`Erro ao buscar objetivos: ${error.message}`);
  return (data ?? []) as GoalRow[];
}

export async function createGoal(targetEur: number): Promise<GoalRow> {
  const { data, error } = await supabase
    .from("ec_goals")
    .insert({ metric: "daily_revenue", target_eur: targetEur })
    .select()
    .single();
  if (error || !data) {
    throw new Error(`Erro ao criar objetivo: ${error?.message ?? "resposta vazia"}`);
  }
  return data as GoalRow;
}

export async function getBestRevenueDay(): Promise<{
  date: string | null;
  revenue_eur: number;
}> {
  const { data, error } = await supabase
    .from("ec_v_daily_store_revenue")
    .select("revenue_date,revenue_eur")
    .order("revenue_eur", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`Erro ao buscar melhor dia: ${error.message}`);
  return {
    date: data?.revenue_date ?? null,
    revenue_eur: Number(data?.revenue_eur ?? 0),
  };
}
