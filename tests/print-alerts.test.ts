import { describe, expect, it } from "vitest";
import {
  evaluatePrintAlerts,
  failureHintOf,
  newAlertKinds,
  outageStep,
  PRINT_EMAIL_AFTER_MS,
  retryableJobIds,
  startOfBusinessDay,
  type PrintOutage,
} from "@/lib/print-jobs/alerts";
import { DEFAULT_OPENING_HOURS } from "@/lib/settings/opening-hours";
import { renderPrintFailureEmail } from "@/lib/email/templates";
import type { PrintAgentHeartbeat, PrintJob } from "@/lib/print-jobs/types";

// Thursday 2026-12-03 10:10 in Jerusalem (UTC+2): open (Sun–Thu 07:00–22:00).
const OPEN = Date.parse("2026-12-03T08:10:00Z");
// Friday 2026-12-04 10:00 in Jerusalem: closed.
const CLOSED = Date.parse("2026-12-04T08:00:00Z");
const MIN = 60_000;

function job(id: string, patch: Partial<PrintJob> & { at: number }): PrintJob {
  const { at, ...rest } = patch;
  return {
    id,
    storeId: "mishkah",
    orderId: id.replace("NEW_ORDER_", ""),
    type: "NEW_ORDER",
    status: "PRINTED",
    attempts: 1,
    lastError: null,
    createdAt: new Date(at).toISOString(),
    printedAt: null,
    claimedAt: null,
    claimedBy: null,
    nextRetryAt: null,
    uniqueKey: null,
    locale: "ar",
    retriedAt: null,
    alertDismissedAt: null,
    ...rest,
  };
}

function beat(now: number, patch: Partial<PrintAgentHeartbeat> = {}): PrintAgentHeartbeat {
  return {
    agentId: "kitchen",
    hostname: "pc",
    version: "1",
    lastSeenAt: new Date(now - 20_000).toISOString(),
    printerConnectionStatus: "connected",
    ...patch,
  };
}

const run = (jobs: PrintJob[], now: number, heartbeat: PrintAgentHeartbeat | null = beat(now)) =>
  evaluatePrintAlerts({ jobs, heartbeat, openingHours: DEFAULT_OPENING_HOURS, now });

describe("evaluatePrintAlerts", () => {
  it("is quiet when everything printed and the agent is online", () => {
    const state = run([job("NEW_ORDER_a1", { at: OPEN - 5 * MIN })], OPEN);
    expect(state.kinds).toEqual([]);
    expect(state.orders).toEqual([]);
  });

  it("counts a failed receipt with a connection hint (Thursday's printer timeout)", () => {
    const state = run(
      [
        job("NEW_ORDER_a1", { at: OPEN - 10 * MIN, status: "FAILED", lastError: "Printer connection timeout" }),
        job("NEW_ORDER_a2", { at: OPEN - 3 * MIN, status: "FAILED", lastError: "Printer connection timeout" }),
      ],
      OPEN
    );
    expect(state.kinds).toEqual(["failed"]);
    expect(state.failedCount).toBe(2);
    expect(state.failureHint).toBe("connection");
    expect(state.orders.map((o) => o.orderId).sort()).toEqual(["a1", "a2"]);
  });

  it("a receipt waiting more than 2 minutes is late; less than 2 minutes is not", () => {
    expect(run([job("NEW_ORDER_a1", { at: OPEN - 3 * MIN, status: "PENDING" })], OPEN).kinds).toEqual(["late"]);
    expect(run([job("NEW_ORDER_a1", { at: OPEN - 1 * MIN, status: "PRINTING" })], OPEN).kinds).toEqual([]);
  });

  it("a retried receipt is late only 2 minutes after the retry", () => {
    const retried = job("NEW_ORDER_a1", { at: OPEN - 30 * MIN, status: "PENDING", retriedAt: new Date(OPEN - 30_000).toISOString() });
    expect(run([retried], OPEN).kinds).toEqual([]);
  });

  it("ignores test prints, dismissed receipts and failures older than 12 hours", () => {
    const state = run(
      [
        job("TEST_1", { at: OPEN - 5 * MIN, type: "TEST", orderId: null, status: "FAILED" }),
        job("NEW_ORDER_a1", { at: OPEN - 5 * MIN, status: "FAILED", alertDismissedAt: new Date(OPEN).toISOString() }),
        job("NEW_ORDER_old", { at: OPEN - 13 * 60 * MIN, status: "FAILED" }),
      ],
      OPEN
    );
    expect(state.kinds).toEqual([]);
  });

  it("an order with a failed and a waiting receipt counts once, as failed", () => {
    const state = run(
      [
        job("NEW_ORDER_a1", { at: OPEN - 10 * MIN, status: "FAILED" }),
        job("REPRINT_a1_1", { at: OPEN - 5 * MIN, type: "REPRINT", orderId: "a1", status: "PENDING" }),
      ],
      OPEN
    );
    expect(state.failedCount).toBe(1);
    expect(state.lateCount).toBe(0);
    expect(state.orders).toEqual([{ orderId: "a1", state: "failed", failedJobIds: ["NEW_ORDER_a1"] }]);
  });

  it("agent / printer offline only during opening hours", () => {
    const stale = (now: number) => beat(now, { lastSeenAt: new Date(now - 5 * MIN).toISOString() });
    expect(run([], OPEN, stale(OPEN)).kinds).toEqual(["agent_offline"]);
    expect(run([], CLOSED, stale(CLOSED)).kinds).toEqual([]);
    expect(run([], OPEN, beat(OPEN, { printerConnectionStatus: "disconnected" })).kinds).toEqual(["printer_offline"]);
    expect(run([], CLOSED, beat(CLOSED, { printerConnectionStatus: "disconnected" })).kinds).toEqual([]);
  });

  it("no agent ever seen (printing not set up): no offline alert", () => {
    expect(run([], OPEN, null).kinds).toEqual([]);
  });

  it("orders the problems most serious first", () => {
    const state = run(
      [job("NEW_ORDER_a1", { at: OPEN - 10 * MIN, status: "FAILED" }), job("NEW_ORDER_a2", { at: OPEN - 5 * MIN, status: "PENDING" })],
      OPEN,
      beat(OPEN, { lastSeenAt: new Date(OPEN - 5 * MIN).toISOString() })
    );
    expect(state.kinds).toEqual(["agent_offline", "failed", "late"]);
  });
});

describe("failureHintOf", () => {
  it("tells a connection problem from anything else", () => {
    expect(failureHintOf("Printer connection timeout")).toBe("connection");
    expect(failureHintOf("connect ECONNREFUSED 192.168.1.50:9100")).toBe("connection");
    expect(failureHintOf("receipt render failed")).toBe("other");
    expect(failureHintOf(null)).toBeNull();
  });
});

describe("retryableJobIds", () => {
  const jobs = [
    job("NEW_ORDER_a1", { at: OPEN - 10 * MIN, status: "FAILED" }),
    job("NEW_ORDER_a2", { at: OPEN - 11 * 60 * MIN, status: "FAILED" }), // yesterday evening, inside 12 h
    job("NEW_ORDER_a3", { at: OPEN - 13 * 60 * MIN, status: "FAILED" }), // older than 12 h
    job("NEW_ORDER_a4", { at: OPEN - 5 * MIN, status: "PENDING" }),
    job("TEST_1", { at: OPEN - 5 * MIN, type: "TEST", orderId: null, status: "FAILED" }),
  ];

  it("admin: failed order receipts of the last 12 hours", () => {
    expect(retryableJobIds(jobs, OPEN)).toEqual(["NEW_ORDER_a1", "NEW_ORDER_a2"]);
  });

  it("staff: today's only", () => {
    expect(retryableJobIds(jobs, OPEN, { todayOnly: true })).toEqual(["NEW_ORDER_a1"]);
    expect(startOfBusinessDay(OPEN)).toBe(Date.parse("2026-12-02T22:00:00Z"));
  });

  it("one order", () => {
    expect(retryableJobIds(jobs, OPEN, { orderId: "a2" })).toEqual(["NEW_ORDER_a2"]);
    expect(retryableJobIds(jobs, OPEN, { orderId: "a4" })).toEqual([]);
  });
});

describe("newAlertKinds (one sound per problem)", () => {
  it("sounds only what just appeared", () => {
    expect(newAlertKinds(null, ["failed"])).toEqual(["failed"]);
    expect(newAlertKinds(["failed"], ["failed"])).toEqual([]);
    expect(newAlertKinds(["failed"], ["agent_offline", "failed"])).toEqual(["agent_offline"]);
    // Went away and came back: a new problem.
    expect(newAlertKinds([], ["failed"])).toEqual(["failed"]);
  });
});

describe("outageStep (one email per outage)", () => {
  const active = (patch: Partial<PrintOutage> = {}): PrintOutage => ({
    active: true,
    startedAt: OPEN,
    kinds: ["failed"],
    emailStatus: null,
    emailClaimedAt: null,
    resolvedAt: null,
    ...patch,
  });

  it("starts an outage without an email on the first check", () => {
    const step = outageStep(null, ["failed"], OPEN);
    expect(step.send).toBe(false);
    expect(step.patch).toMatchObject({ active: true, startedAt: OPEN });
  });

  it("emails once the problem is still there 4+ minutes later", () => {
    expect(outageStep(active(), ["failed"], OPEN + 2 * MIN)).toEqual({ patch: null, send: false });
    const step = outageStep(active(), ["failed"], OPEN + PRINT_EMAIL_AFTER_MS);
    expect(step.send).toBe(true);
    expect(step.patch).toMatchObject({ emailStatus: "SENDING" });
  });

  it("never emails twice for the same outage", () => {
    expect(outageStep(active({ emailStatus: "SENT" }), ["failed", "agent_offline"], OPEN + 60 * MIN)).toEqual({ patch: null, send: false });
    expect(outageStep(active({ emailStatus: "SENDING", emailClaimedAt: OPEN + 5 * MIN }), ["failed"], OPEN + 6 * MIN).send).toBe(false);
  });

  it("tries again after a failed send", () => {
    expect(outageStep(active({ emailStatus: "FAILED" }), ["failed"], OPEN + 10 * MIN).send).toBe(true);
  });

  it("closes the outage when printing works again", () => {
    expect(outageStep(active({ emailStatus: "SENT" }), [], OPEN + 30 * MIN)).toEqual({
      patch: { active: false, resolvedAt: OPEN + 30 * MIN },
      send: false,
    });
    expect(outageStep(null, [], OPEN)).toEqual({ patch: null, send: false });
  });
});

describe("renderPrintFailureEmail", () => {
  it("is in Arabic with the order numbers and the printer page link", () => {
    const mail = renderPrintFailureEmail({
      kinds: ["failed"],
      failedCount: 2,
      lateCount: 0,
      orderNumbers: ["1042", "1043"],
      lastError: "Printer connection timeout",
      startedAt: new Date(OPEN).toISOString(),
      printerUrl: "https://portal.example/printer",
    });
    expect(mail.subject).toContain("مشكلة في طباعة الطلبات");
    expect(mail.html).toContain("2 طلبات لم تُطبع");
    expect(mail.html).toContain("1042، 1043");
    expect(mail.html).toContain("https://portal.example/printer");
    expect(mail.html).toContain('dir="rtl"');
  });
});
