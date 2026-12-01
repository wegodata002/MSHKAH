import { describe, it, expect } from "vitest";
import {
  DEFAULT_LOYALTY_SETTINGS,
  type LoyaltySettings,
} from "@/lib/loyalty/types";
import {
  isRedemptionConfigured,
  parseLoyaltySettings,
  pausedCapabilities,
} from "@/lib/loyalty/settings";

describe("parseLoyaltySettings", () => {
  it("falls back entirely to defaults for an undefined document", () => {
    const parsed = parseLoyaltySettings(undefined);
    expect(parsed).toEqual(DEFAULT_LOYALTY_SETTINGS);
  });

  it("coerces missing fields to their defaults; an old join fee in the database is never read", () => {
    const parsed = parseLoyaltySettings({ joinFeeMinor: 2500 });
    expect("joinFeeMinor" in parsed).toBe(false);
    expect(parsed).toMatchObject({ earnSpendMinor: 10000, earnPoints: 1 });
    expect(parsed.enrollmentEnabled).toBe(DEFAULT_LOYALTY_SETTINGS.enrollmentEnabled);
    // Welcome gift and coffee card: as before (10%, 30 days, no minimum; 5 cups).
    expect(parsed).toMatchObject({ welcomeGiftType: "percent", welcomeGiftValue: 10, welcomeGiftDays: 30, welcomeGiftMinOrder: 0, coffeeCupsForGift: 5 });
  });

  it("rejects negative numbers and NaN by falling back to the default", () => {
    const parsed = parseLoyaltySettings({ spendPerPointMinor: Number.NaN, welcomeGiftValue: 80, welcomeGiftDays: 0, coffeeCupsForGift: 50 });
    expect(parsed).toMatchObject({ earnSpendMinor: 10000, earnPoints: 1 });
    expect(parsed).toMatchObject({ welcomeGiftValue: 10, welcomeGiftDays: 30, coffeeCupsForGift: 5 });
    expect(parseLoyaltySettings({ welcomeGiftType: "fixed", welcomeGiftValue: 15, welcomeGiftMinOrder: 60, coffeeCupsForGift: 8 })).toMatchObject({
      welcomeGiftType: "fixed",
      welcomeGiftValue: 15,
      welcomeGiftMinOrder: 60,
      coffeeCupsForGift: 8,
    });
  });

  it("locks redemption OFF until point value is set AND approved", () => {
    const neverApproved = parseLoyaltySettings({
      redemptionEnabled: true,
      pointValueMinor: 100,
      pointValueApproved: false,
    });
    expect(neverApproved.redemptionEnabled).toBe(false);

    const zeroValue = parseLoyaltySettings({
      redemptionEnabled: true,
      pointValueMinor: 0,
      pointValueApproved: true,
    });
    expect(zeroValue.redemptionEnabled).toBe(false);

    const ready = parseLoyaltySettings({
      redemptionEnabled: true,
      pointValueMinor: 100,
      pointValueApproved: true,
    });
    expect(ready.redemptionEnabled).toBe(true);
  });

  it("accepts only the known rounding modes", () => {
    expect(parseLoyaltySettings({ roundingMode: "nearest" as const }).roundingMode).toBe("nearest");
    expect(parseLoyaltySettings({ roundingMode: "down" as const }).roundingMode).toBe("down");
    // Unknown value falls back
    expect(
      parseLoyaltySettings({ roundingMode: "weird" as unknown as "down" }).roundingMode
    ).toBe(DEFAULT_LOYALTY_SETTINGS.roundingMode);
  });
});

describe("pausedCapabilities & isRedemptionConfigured", () => {
  it("lists all three when the club is off", () => {
    expect(pausedCapabilities(DEFAULT_LOYALTY_SETTINGS)).toEqual([
      "enrollment",
      "earn",
      "redemption",
    ]);
  });

  it("lists only the ones currently off", () => {
    const settings: LoyaltySettings = {
      ...DEFAULT_LOYALTY_SETTINGS,
      enrollmentEnabled: true,
      earnEnabled: true,
    };
    expect(pausedCapabilities(settings)).toEqual(["redemption"]);
  });

  it("isRedemptionConfigured requires BOTH value > 0 and approved", () => {
    expect(isRedemptionConfigured({ pointValueMinor: 100, pointValueApproved: false })).toBe(false);
    expect(isRedemptionConfigured({ pointValueMinor: 0, pointValueApproved: true })).toBe(false);
    expect(isRedemptionConfigured({ pointValueMinor: 100, pointValueApproved: true })).toBe(true);
  });
});
