"use strict";

document.addEventListener("DOMContentLoaded", () => {
  const VERSION_KEY = "todo_last_version";

  const footerLink = document.getElementById("footer-link-container");
  const versionLinks = [...document.querySelectorAll("#version-links a")];

  document.querySelectorAll(".year").forEach(element => {
    element.textContent = String(new Date().getFullYear());
  });

  const host = location.hostname.toLowerCase();

  const siteLinks = [
    { domain: "hamusata.f5.si", href: "https://hamusata.f5.si", text: "@hamusata" },
    { domain: "hamuzon-jp.f5.si", href: "https://hamuzon-jp.f5.si", text: "@hamuzon" },
    { domain: "hamuzon.web.fc2.com", href: "https://hamuzon.web.fc2.com", text: "@hamuzon" },
    { domain: "hamuzon.github.io", href: "https://hamuzon.github.io", text: "@hamuzon" }
  ];

  if (footerLink) {
    const matched = siteLinks.find(item => host.endsWith(item.domain));

    if (matched) {
      const link = document.createElement("a");
      link.href = matched.href;
      link.textContent = matched.text;
      link.title = matched.href;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      footerLink.append(link);
    }
  }

  const lastVersion = localStorage.getItem(VERSION_KEY);

  versionLinks.forEach(link => {
    if (lastVersion && link.dataset.version === lastVersion) {
      link.classList.add("last-opened");
      link.title = "前回開いたバージョン";
    }

    link.addEventListener("click", () => {
      if (link.dataset.version) {
        localStorage.setItem(VERSION_KEY, link.dataset.version);
      }
    });
  });

  const systemDark = matchMedia("(prefers-color-scheme: dark)");
  const themeColor = document.querySelector('meta[name="theme-color"]');

  function updateThemeColor() {
    if (themeColor) {
      themeColor.content = systemDark.matches ? "#171a21" : "#fdf6e3";
    }
  }

  updateThemeColor();
  systemDark.addEventListener("change", updateThemeColor);
});
