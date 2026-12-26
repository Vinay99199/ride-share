import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { StaticRouter } from "react-router";
import { I18nextProvider } from "react-i18next";
import i18next from "i18next";
import react from "@vitejs/plugin-react";
import { createServer } from "vite";
import { getPasswordConfirmationError } from "../src/utils/passwordConfirmation.js";
import { resources } from "../src/i18n/resources.js";

test("password confirmation returns an inline error when values differ", () => {
  assert.equal(
    getPasswordConfirmationError("StrongPass1!", "DifferentPass1!"),
    "Passwords do not match."
  );
});

test("password confirmation accepts matching values and waits for required fields", () => {
  assert.equal(getPasswordConfirmationError("StrongPass1!", "StrongPass1!"), "");
  assert.equal(getPasswordConfirmationError("StrongPass1!", ""), "");
});

test("Passenger and Driver registration render both independently visible password fields", async () => {
  const previousDocument = globalThis.document;
  globalThis.document = { documentElement: { lang: "en" } };
  const testThemePlugin = {
    name: "test-theme-context",
    enforce: "pre",
    resolveId(source) {
      return source === "../context/ThemeContext" ? "\0test-theme-context" : null;
    },
    load(id) {
      return id === "\0test-theme-context"
        ? 'export const useTheme = () => ({ resolvedTheme: "dark" });'
        : null;
    },
  };
  let vite;
  try {
    vite = await createServer({
      root: process.cwd(),
      configFile: false,
      plugins: [testThemePlugin, react()],
      server: { middlewareMode: true },
      appType: "custom",
      logLevel: "silent",
    });
    const { RegisterPage } = await vite.ssrLoadModule("/src/pages/AuthPages.jsx");
    const i18n = i18next.createInstance();
    await i18n.init({
      resources,
      lng: "en",
      fallbackLng: "en",
      initImmediate: false,
    });

    for (const role of ["passenger", "driver"]) {
      const markup = renderToStaticMarkup(
        createElement(
          I18nextProvider,
          { i18n },
          createElement(
            StaticRouter,
            { location: `/register?role=${role}` },
            createElement(RegisterPage)
          )
        )
      );
      const passwordIndex = markup.indexOf(">Password</span>");
      const confirmationIndex = markup.indexOf(">Confirm password</span>");

      assert.notEqual(passwordIndex, -1, `${role} password field is rendered`);
      assert.notEqual(confirmationIndex, -1, `${role} confirmation field is rendered`);
      assert.ok(passwordIndex < confirmationIndex, `${role} confirmation is below password`);
      assert.match(markup, /aria-label="Show password"/);
      assert.match(markup, /aria-label="Show password confirmation"/);
      assert.match(markup, /autoComplete="name"/);
      assert.match(markup, /autoComplete="email"/);
      assert.match(markup, /autoComplete="tel"/);
      assert.match(markup, /autoComplete="off"/);
    }
  } finally {
    if (vite) await vite.close();
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
});
