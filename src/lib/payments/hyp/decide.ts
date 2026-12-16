import { amountsMatch } from "@/lib/payments/hyp/amounts";
import { isHypSuccessCCode } from "@/lib/payments/hyp/query";
import type { PaymentDecision } from "@/lib/payments/hyp/types";

export type DecisionInput = {
  order: {
    id: string;
    total: number;
    status: string;
    paymentStatus?: string;
    /** Set when staff took the payment (counter / table / courier): a card payment after it is a duplicate. */
    paidVia?: string;
  };
  payment: {
    id: string;
    orderId: string;
    amount: number;
    status: string;
    hypTransactionId?: string;
  };
  verified: boolean;
  resultCCode: string;
  returnedAmount: string;
  returnedOrder: string;
  returnedCoin?: string;
  transactionId: string;
};

export function decidePaymentUpdate(input: DecisionInput): PaymentDecision {
  const { order, payment } = input;

  if (order.status === "cancelled") {
    return { action: "reject", reason: "order_cancelled" };
  }

  if (payment.status === "paid") {
    return { action: "already_processed", outcome: "paid" };
  }

  if (order.paymentStatus === "paid") {
    // Paid by HYP before (another attempt): nothing to do. Paid to the staff instead: a card payment
    // that really went through now is a second charge — recorded so the manager refunds it.
    if (!order.paidVia || !input.verified || !isHypSuccessCCode(input.resultCCode)) {
      return { action: "already_processed", outcome: "paid" };
    }
    const problem = paymentProblem(input);
    return problem ? { action: "already_processed", outcome: "paid" } : { action: "mark_duplicate" };
  }

  if (payment.status === "failed") {
    if (!input.verified || !isHypSuccessCCode(input.resultCCode)) {
      return { action: "already_processed", outcome: "failed" };
    }
  }

  if (payment.status === "cancelled" && !isHypSuccessCCode(input.resultCCode)) {
    return { action: "already_processed", outcome: "cancelled" };
  }

  if (!input.verified) {
    return { action: "reject", reason: "verify_failed" };
  }

  if (!isHypSuccessCCode(input.resultCCode)) {
    if (!input.transactionId) return { action: "mark_cancelled" };
    return { action: "mark_failed" };
  }

  const problem = paymentProblem(input);
  if (problem) return { action: "reject", reason: problem };

  return { action: "mark_paid" };
}

/** Why a successful-looking return does not match this payment attempt, or null when it does. */
function paymentProblem(input: DecisionInput): string | null {
  const { order, payment } = input;
  if (input.returnedOrder && input.returnedOrder !== payment.id) return "order_mismatch";
  if (!amountsMatch(payment.amount, input.returnedAmount) && !amountsMatch(order.total, input.returnedAmount)) {
    return "amount_mismatch";
  }
  if (input.returnedCoin && input.returnedCoin !== "1") return "currency_mismatch";
  if (!input.transactionId) return "missing_transaction_id";
  return null;
}
