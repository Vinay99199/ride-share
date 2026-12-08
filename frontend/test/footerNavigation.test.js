import assert from "node:assert/strict";
import test from "node:test";
import { getFooterConfig } from "../src/utils/footerNavigation.js";

const linksFor = (config) =>
  config.groups.flatMap(({ links }) => links.map(({ label, to }) => ({ label, to })));

test("public footer keeps private platform routes out and includes valid public destinations", () => {
  const links = linksFor(
    getFooterConfig({ variant: "public", user: { role: "superAdmin" } })
  );
  const destinations = links.map(({ to }) => to);

  assert.ok(destinations.includes("/about"));
  assert.ok(destinations.includes("/privacy"));
  assert.ok(destinations.includes("/login?role=driver"));
  assert.ok(destinations.includes("/organization-access"));
  assert.ok(destinations.every((to) => !to.startsWith("/platform-control")));
  assert.ok(!destinations.some((to) => /terms/i.test(to)));
});

test("sub-admin footer only includes routes supplied by permission-filtered navigation", () => {
  const links = linksFor(
    getFooterConfig({
      user: { role: "organizationSubAdmin" },
      organizationNavigation: [
        {
          to: "/organization/dashboard/members",
          permission: "members.view",
        },
        {
          to: "/organization/dashboard/rides",
          permission: "rides.view",
        },
      ],
    })
  );

  assert.deepEqual(
    links.map(({ to }) => to),
    [
      "/organization/dashboard/members",
      "/organization/dashboard/rides",
      "/help",
    ]
  );
  assert.ok(links.some(({ label }) => label === "Authorized Member Management"));
  assert.ok(!links.some(({ to }) => to === "/organization/sub-admins"));
});

test("Platform Owner footer points identity management to the Platform Control review queue", () => {
  const links = linksFor(getFooterConfig({ user: { role: "superAdmin" } }));
  assert.ok(links.some(({ label, to }) =>
    label === "Identity Management" &&
    to === "/platform-control/review-center#identity-verifications"
  ));
  assert.ok(!links.some(({ to }) => to.startsWith("/identity-reviewer")));
});

test("retired reviewer accounts receive no reviewer navigation links", () => {
  const links = linksFor(
    getFooterConfig({ user: { role: "platformIdentityReviewer" } })
  );
  assert.ok(!links.some(({ to }) => /identity-reviewer|platform-identity-review/.test(to)));
});
