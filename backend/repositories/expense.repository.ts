import { supabase } from "../configs/supabase.js";

export type ExpenseInput = {
  name: string;
  category: string;
  expense_type: "one_time" | "subscription";
  amount_eur: number;
  frequency: "monthly" | "yearly" | null;
  first_charge_on: string;
  status: "active" | "paused" | "cancelled";
  notes: string | null;
};

export type ExpenseUpdateInput = Omit<ExpenseInput, "status"> & {
  status?: ExpenseInput["status"];
};

export type ExpenseRow = ExpenseInput & {
  id: string;
  last_charge_on?: string | null;
  next_billing_on?: string | null;
  created_at?: string;
  updated_at?: string;
};

export type ExpenseTransactionRow = {
  id: string;
  expense_id: string;
  billing_date: string;
  amount_eur: number;
  status: "recorded" | "void";
  source: "automatic" | "manual";
  created_at: string;
};

export async function createExpense(expense: ExpenseInput): Promise<ExpenseRow> {
  const { data, error } = await supabase
    .from("ec_expenses")
    .insert(expense)
    .select()
    .single();

  if (error || !data) {
    throw new Error(
      `Erro ao criar despesa: ${error?.message ?? "resposta vazia"}`,
    );
  }

  return data as ExpenseRow;
}

export async function getAllExpenses(): Promise<ExpenseRow[]> {
  const { data, error } = await supabase
    .from("ec_expenses")
    .select("*")
    .order("first_charge_on", { ascending: false });

  if (error) {
    throw new Error(`Erro ao buscar despesas: ${error.message}`);
  }

  return (data ?? []) as ExpenseRow[];
}

export async function updateExpense(
  id: string,
  expense: ExpenseUpdateInput,
): Promise<ExpenseRow> {
  const { data, error } = await supabase
    .from("ec_expenses")
    .update({ ...expense, next_billing_on: null })
    .eq("id", id)
    .select()
    .single();

  if (error || !data) {
    throw new Error(
      `Erro ao atualizar despesa: ${error?.message ?? "resposta vazia"}`,
    );
  }

  return data as ExpenseRow;
}

export async function deactivateExpense(
  id: string,
  deactivatedOn: string,
): Promise<ExpenseRow> {
  const { data, error } = await supabase
    .from("ec_expenses")
    .update({
      status: "cancelled",
      last_charge_on: deactivatedOn,
      next_billing_on: null,
    })
    .eq("id", id)
    .select()
    .single();

  if (error || !data) {
    throw new Error(
      `Erro ao desativar despesa: ${error?.message ?? "resposta vazia"}`,
    );
  }

  return data as ExpenseRow;
}

export async function syncExpenseTransactions(through: string): Promise<number> {
  const { data, error } = await supabase.rpc("ec_sync_expense_transactions", {
    p_through: through,
  });

  if (error) {
    throw new Error(`Erro ao sincronizar cobranças: ${error.message}`);
  }

  return Number(data ?? 0);
}

export async function getExpenseTransactions(filters: {
  from?: string;
  to?: string;
} = {}): Promise<ExpenseTransactionRow[]> {
  let query = supabase
    .from("ec_expense_transactions")
    .select("*")
    .order("billing_date", { ascending: false });

  if (filters.from) query = query.gte("billing_date", filters.from);
  if (filters.to) query = query.lte("billing_date", filters.to);

  const { data, error } = await query;
  if (error) {
    throw new Error(`Erro ao buscar histórico de despesas: ${error.message}`);
  }

  return (data ?? []) as ExpenseTransactionRow[];
}
