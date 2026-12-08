import assert from "node:assert/strict";
import test from "node:test";
import { calculateEstimatedEarnings } from "../src/utils/driverEarnings.js";

test("estimated earnings include only confirmed bookings on completed rides", () => {
  const bookings = [
    { status: "confirmed", totalPrice: 18.5, ride: { status: "completed" } },
    { status: "confirmed", totalPrice: 7.25, ride: { status: "scheduled" } },
    { status: "pending", totalPrice: 12, ride: { status: "completed" } },
    { status: "cancelled", totalPrice: 4, ride: { status: "completed" } },
    { status: "confirmed", totalPrice: -1, ride: { status: "completed" } },
    { status: "confirmed", totalPrice: "invalid", ride: { status: "completed" } },
  ];

  assert.equal(calculateEstimatedEarnings(bookings), 18.5);
});
