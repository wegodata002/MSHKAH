"use client";

import { Banknote, CircleSlash, CreditCard } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  AdminModal,
  AdminModalBody,
  AdminModalFooter,
  AdminModalHeader,
  AdminModalTitle,
} from "@/features/admin/components/admin-modal";
import { useT } from "@/components/providers/locale-provider";
import { displayPrice } from "@/lib/utils";
import { isCardMethod, type CounterPaidWith } from "@/lib/orders/payment-state";
import type { Order } from "@/types";

export type DeliveredPayment = CounterPaidWith | "none";

/**
 * Asked when an unpaid order (cash, or a card order whose card payment on the site was not
 * finished) is marked "delivered": paid in cash at the counter / by card at the counter /
 * delivered without payment (logged). Closing → nothing changes.
 */
export function PaymentReceivedDialog({
  order,
  onAnswer,
  onClose,
}: {
  order: Order | null;
  onAnswer: (payment: DeliveredPayment) => void;
  onClose: () => void;
}) {
  const t = useT();
  const card = order ? isCardMethod(order) : false;

  return (
    <AdminModal open={order != null} onOpenChange={(open) => !open && onClose()} size="sm">
      <AdminModalHeader onClose={onClose}>
        <AdminModalTitle>{t("admin.orders.paymentReceived.title")}</AdminModalTitle>
      </AdminModalHeader>
      <AdminModalBody>
        <p className="text-sm text-coffee/80">
          {t("admin.orders.paymentReceived.body")
            .replace("{number}", order?.orderNumber ?? "")
            .replace("{amount}", displayPrice(order?.total ?? 0))}
        </p>
        {card && (
          <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-500/15 dark:text-amber-200" data-card-not-finished>
            {t("admin.orders.paymentReceived.cardNote")}
          </p>
        )}
      </AdminModalBody>
      <AdminModalFooter className="grid grid-cols-1 items-stretch gap-2 sm:grid-cols-3">
        <Button type="button" className="h-auto min-h-11 w-full whitespace-normal" onClick={() => onAnswer("cash")} data-delivered-payment="cash">
          <Banknote className="h-4 w-4" />
          {t("admin.orders.paymentReceived.cash")}
        </Button>
        <Button type="button" className="h-auto min-h-11 w-full whitespace-normal" onClick={() => onAnswer("card")} data-delivered-payment="card">
          <CreditCard className="h-4 w-4" />
          {t("admin.orders.paymentReceived.card")}
        </Button>
        <Button type="button" variant="outline" className="h-auto min-h-11 w-full whitespace-normal" onClick={() => onAnswer("none")} data-delivered-payment="none">
          <CircleSlash className="h-4 w-4" />
          {t("admin.orders.paymentReceived.none")}
        </Button>
      </AdminModalFooter>
    </AdminModal>
  );
}
