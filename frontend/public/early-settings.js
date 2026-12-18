(() => {
  const validLanguages = ["en", "hi", "bn", "mr", "ta", "te", "gu", "kn", "ml", "pa"];
  try {
    const savedLanguage = localStorage.getItem("avonex_language");
    document.documentElement.lang = validLanguages.includes(savedLanguage) ? savedLanguage : "en";
  } catch {
    document.documentElement.lang = "en";
  }
  const validThemes = ["light", "dark", "system"];
  let preference = "dark";
  try {
    const saved = localStorage.getItem("avonex_theme");
    if (validThemes.includes(saved)) preference = saved;
  } catch {
    preference = "dark";
  }
  const systemPrefersDark =
    window.matchMedia("(prefers-color-scheme: dark)").matches;
  const resolvedTheme =
    preference === "system"
      ? systemPrefersDark ? "dark" : "light"
      : preference;
  document.documentElement.dataset.theme = resolvedTheme;
  document.documentElement.dataset.themePreference = preference;
  document.querySelector('meta[name="theme-color"]').content =
    resolvedTheme === "dark" ? "#111318" : "#f5f7fa";
})();
