import assert from "node:assert/strict";
import test from "node:test";
import { createAdminPanelController } from "../src/controllers/adminPanel.controller.js";

const ids = {
  organization: "65a1234567890abcdef40001",
  member: "65a1234567890abcdef40002",
  ride: "65a1234567890abcdef40004",
  booking: "65a1234567890abcdef40005",
};

const query = (value) => ({
  select() { return this; },
  populate() { return this; },
  sort() { return this; },
  skip() { return this; },
  limit() { return this; },
  lean() { return Promise.resolve(value); },
  then(resolve, reject) { return Promise.resolve(value).then(resolve, reject); },
});

const response = () => ({
  statusCode: 200,
  body: undefined,
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
});

test("admin ride details are constrained to the administrator's organization", async () => {
  let filter;
  const controller = createAdminPanelController({
    UserModel: { find: () => query([{ _id: ids.member }]) },
    RideModel: {
      findOne: (value) => {
        filter = value;
        return query(null);
      },
    },
  });
  const res = response();
  await controller.getRideDetails({
    user: { _id: "65a1234567890abcdef49999", role: "organizationAdmin", organization: ids.organization },
    params: { rideId: ids.ride },
  }, res);

  assert.deepEqual(filter.driver.$in, [ids.member]);
  assert.equal(res.statusCode, 404);
});

test("admin booking details use the same driver and passenger organization scope as the list", async () => {
  let bookingFilter;
  const controller = createAdminPanelController({
    UserModel: { find: () => query([{ _id: ids.member }]) },
    RideModel: { find: () => query([{ _id: ids.ride }]) },
    BookingModel: {
      findOne: (filter) => {
        bookingFilter = filter;
        return query(null);
      },
    },
  });
  const res = response();
  await controller.getBookingDetails({
    user: { _id: "65a1234567890abcdef49999", role: "organizationAdmin", organization: ids.organization },
    params: { bookingId: ids.booking },
  }, res);

  assert.deepEqual(bookingFilter.ride.$in, [ids.ride]);
  assert.deepEqual(bookingFilter.passenger.$in, [ids.member]);
  assert.equal(res.statusCode, 404);
});

test("admin detail endpoints reject malformed identifiers before data access", async () => {
  let reads = 0;
  const controller = createAdminPanelController({
    RideModel: { findOne: () => { reads += 1; return query(null); } },
    BookingModel: { findOne: () => { reads += 1; return query(null); } },
  });
  const rideRes = response();
  await controller.getRideDetails({
    user: { role: "superAdmin" },
    params: { rideId: "invalid" },
  }, rideRes);
  const bookingRes = response();
  await controller.getBookingDetails({
    user: { role: "superAdmin" },
    params: { bookingId: "invalid" },
  }, bookingRes);

  assert.equal(rideRes.statusCode, 400);
  assert.equal(bookingRes.statusCode, 400);
  assert.equal(reads, 0);
});

test("ride monitoring includes the full final date in a date-only range", async () => {
  let filter;
  const controller = createAdminPanelController({
    RideModel: {
      find: (value) => {
        filter = value;
        return query([]);
      },
      countDocuments: async () => 0,
    },
  });
  const res = response();
  await controller.listRides({
    user: { role: "superAdmin" },
    query: { from: "2026-12-01", to: "2026-12-07" },
  }, res);

  assert.equal(filter.departureTime.$gte.toISOString(), "2026-12-01T00:00:00.000Z");
  assert.equal(filter.departureTime.$lte.toISOString(), "2026-12-07T23:59:59.999Z");
});
