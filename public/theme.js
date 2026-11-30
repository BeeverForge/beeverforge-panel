// Before the first paint: dark is the default (the product owner's call), and only an explicit
// choice is remembered. Applied here so a light-theme operator never sees a flash. A file of its
// own, loaded before anything draws, so the page's Content-Security-Policy allows no inline script.
try {
  if (localStorage.getItem("bf_theme") === "light") document.documentElement.dataset.theme = "light";
} catch {
  // A browser that refuses storage keeps the default.
}
