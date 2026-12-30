// Before the first paint: the theme chosen here, or the one the server said the last time (#366), or
// dark, the default (the product owner's call). Applied here so an operator whose theme is light
// never sees a flash; what the server says now is taken as it comes (src/app/theme.ts). A file of
// its own, loaded before anything draws, so the page's Content-Security-Policy allows no inline script.
try {
  const chosen = localStorage.getItem("bf_theme");
  const theme = chosen === "light" || chosen === "dark" ? chosen : localStorage.getItem("bf_theme_served");
  if (theme === "light" || (theme === "system" && matchMedia("(prefers-color-scheme: light)").matches)) document.documentElement.dataset.theme = "light";
} catch {
  // A browser that refuses storage keeps the default.
}
