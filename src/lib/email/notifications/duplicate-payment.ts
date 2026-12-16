import { getPortalAdminOrderUrl } from "@/lib/email/config";
import { sendDuplicateCardPaymentEmail } from "@/lib/email/send";

/**
 * One email to the manager when a card payment on the site went through after the order was
 * already paid to the staff (counter / table / courier): the card charge must be refunded in HYP.
 * Sent once: the return handler records the duplicate in a transaction first and only sends when it
 * wrote it now.
 */
export async function notifyDuplicateCardPayment(input: {
  orderId: string;
  orderNumber: string;
  amount: number;
  transactionId: string;
  paidVia: string;
  paidBy: string;
}): Promise<{ ok: boolean }> {
  const result = await sendDuplicateCardPaymentEmail({
    orderNumber: input.orderNumber,
    amount: input.amount,
    transactionId: input.transactionId,
    paidVia: input.paidVia,
    paidBy: input.paidBy,
    orderUrl: getPortalAdminOrderUrl(input.orderId),
  });
  return { ok: result.ok };
}
