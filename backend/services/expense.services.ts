import {
  createExpense,
  deactivateExpense,
  getAllExpenses,
  getExpenseTransactions,
  syncExpenseTransactions,
  updateExpense,
  type ExpenseInput,
  type ExpenseUpdateInput,
  type ExpenseRow,
  type ExpenseTransactionRow,
} from "../repositories/expense.repository.js";

const isoDate = /^\d{4}-\d{2}-\d{2}$/;

export function monthlySubscriptionCost(expenses: ExpenseRow[]): number {
  return expenses
    .filter(
      (expense) =>
        expense.expense_type === "subscription" && expense.status === "active",
    )
    .reduce(
      (total, expense) =>
        total +
        Number(expense.amount_eur) / (expense.frequency === "yearly" ? 12 : 1),
      0,
    );
}

export function transactionTotal(transactions: ExpenseTransactionRow[]): number {
  return transactions
    .filter((transaction) => transaction.status === "recorded")
    .reduce((total, transaction) => total + Number(transaction.amount_eur), 0);
}

export async function createExpenseWithHistory(input: ExpenseInput) {
  // The next commerce read performs the idempotent history sync. Keeping the
  // insert isolated avoids returning a false 500 after the expense was saved.
  return createExpense(input);
}

export async function updateExpenseDefinition(
  id: string,
  input: ExpenseUpdateInput,
) {
  return updateExpense(id, input);
}

export async function deactivateExpenseDefinition(id: string, date: string) {
  // Materializa primeiro tudo o que venceu até à data de desativação.
  await syncExpenseTransactions(date);
  return deactivateExpense(id, date);
}

export async function getExpenseOverview(filters: {
  from?: string;
  to?: string;
  through?: string;
} = {}) {
  const through = filters.through || new Date().toISOString().slice(0, 10);
  if (!isoDate.test(through)) throw new Error("A data de sincronização é inválida.");

  const inserted = await syncExpenseTransactions(through);
  const [expenses, transactions] = await Promise.all([
    getAllExpenses(),
    getExpenseTransactions({ from: filters.from, to: filters.to }),
  ]);

  return {
    expenses,
    transactions,
    summary: {
      monthlySubscriptionsEur: monthlySubscriptionCost(expenses),
      realizedExpensesEur: transactionTotal(transactions),
    },
    inserted,
    through,
  };
}
