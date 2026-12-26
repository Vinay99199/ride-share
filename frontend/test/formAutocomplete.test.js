import assert from "node:assert/strict";
import test from "node:test";
import { getFormAutocomplete } from "../src/utils/formAutocomplete.js";
import { getProfileHomeLocation } from "../src/utils/profileLocation.js";

test("maps personal and organization contact fields to browser autofill tokens", () => {
  const cases = [
    ["Full name", undefined, "name"],
    ["Representative full name", undefined, "name"],
    ["Organization name", undefined, "organization"],
    ["Email address", "email", "email"],
    ["Phone number", "tel", "tel"],
    ["Complete address", undefined, "street-address"],
    ["City", undefined, "address-level2"],
    ["State / region", undefined, "address-level1"],
    ["Country", undefined, "country-name"],
    ["Postal code", undefined, "postal-code"],
  ];

  for (const [label, type, expected] of cases) {
    assert.equal(getFormAutocomplete(label, type), expected, label);
  }
});

test("never enables browser autofill for passwords or security codes", () => {
  assert.equal(getFormAutocomplete("Password", "password", "current-password"), "off");
  assert.equal(getFormAutocomplete("Authenticator code", undefined, "one-time-code"), "off");
  assert.equal(getFormAutocomplete("Email verification code", undefined, "one-time-code"), "off");
  assert.equal(getFormAutocomplete("One-time code", undefined), "off");
  assert.equal(getFormAutocomplete("Code", undefined, "one-time-code"), "off");
  assert.equal(getFormAutocomplete("Organization Code", undefined, "username"), "off");
});

test("preserves explicit autocomplete tokens for other fields", () => {
  assert.equal(getFormAutocomplete("Admin email", "email", "username"), "username");
  assert.equal(getFormAutocomplete("Departure date", "date", "off"), "off");
  assert.equal(getFormAutocomplete("Search bookings"), undefined);
});

test("uses a saved home location only when its coordinates and address are available", () => {
  const homeLocation = {
    coordinates: [77.5946, 12.9716],
  };
  assert.deepEqual(
    getProfileHomeLocation({
      homeLocation,
      homeLocationName: "Home",
      homeAddress: "Bengaluru",
    }),
    { coordinates: homeLocation.coordinates, name: "Home", address: "Bengaluru" }
  );
  assert.equal(getProfileHomeLocation({ homeLocation }), null);
  assert.equal(
    getProfileHomeLocation({
      homeLocation: { coordinates: [181, 12] },
      homeAddress: "Invalid location",
    }),
    null
  );
});
