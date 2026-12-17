/* Visitor mode has no network or publishing code. Keep its browser key separate
 * from the owner's published dataset and legacy "pending" queue. */
(() => {
  "use strict";

  const KEY = "reading-quest-device-log:v1";
  const MAX_ENTRIES = 5000;
  const $ = id => document.getElementById(id);
  const form = $("device-form");
  const status = $("device-status");
  const clear = $("device-clear");

  function localDay(now = new Date()) {
    return [now.getFullYear(), now.getMonth() + 1, now.getDate()]
      .map((value, index) => String(value).padStart(index === 0 ? 4 : 2, "0")).join("-");
  }

  function isDate(value) {
    if (typeof value !== "string" || !/^20\d{2}-\d{2}-\d{2}$/.test(value)) return false;
    const d = new Date(value + "T00:00:00Z");
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
  }

  function valid(entry) {
    return entry && isDate(entry.date) &&
      typeof entry.title === "string" && entry.title.length <= 120 &&
      Number.isInteger(entry.pages) && entry.pages >= 0 && entry.pages <= 10000 &&
      Number.isInteger(entry.minutes) && entry.minutes >= 0 && entry.minutes <= 1440 &&
      (entry.pages > 0 || entry.minutes > 0);
  }

  function read() {
    const raw = localStorage.getItem(KEY);
    if (raw === null) return [];
    const data = JSON.parse(raw);
    if (!Array.isArray(data) || data.length > MAX_ENTRIES || !data.every(valid)) {
      throw new Error("Invalid device log");
    }
    return data;
  }

  function render(entries) {
    const today = localDay();
    // Ignore dates in the future if the device clock/time zone has changed.
    const log = entries.filter(e => e.date <= today).map(e => ({
      date: e.date, book: "device-reading", pages: e.pages, minutes: e.minutes,
    }));
    const stats = window.ReadingEngine.compute({ books: [], log }, today);
    $("device-progress").textContent = [
      stats.totals.pages + " pages", stats.totals.minutes + " minutes",
      stats.streak + "-day streak", stats.xp + " XP",
    ].join(" · ");
    const list = $("device-history");
    list.replaceChildren();
    for (const entry of entries.slice(-20).reverse()) {
      const item = document.createElement("li");
      item.textContent = [entry.date, entry.title || "Reading session",
        entry.pages + " pages", entry.minutes + " min"].join(" · ");
      list.append(item);
    }
    $("device-empty").hidden = entries.length > 0;
    clear.disabled = entries.length === 0;
  }

  function refresh() {
    try {
      render(read());
      $("device-inputs").disabled = false;
    } catch {
      $("device-progress").textContent = "The device log could not be read.";
      $("device-history").replaceChildren();
      $("device-empty").hidden = true;
      $("device-inputs").disabled = true;
      clear.disabled = false;
      status.textContent = "Browser storage is unavailable or unreadable. Check your browser settings or clear this device log.";
    }
  }

  form.addEventListener("submit", ev => {
    ev.preventDefault();
    const fields = new FormData(form);
    const entry = {
      date: localDay(), title: String(fields.get("title") || "").trim(),
      pages: Number(fields.get("pages") || 0), minutes: Number(fields.get("minutes") || 0),
    };
    if (!valid(entry)) {
      status.textContent = "Enter pages or minutes as a whole number greater than zero.";
      return;
    }
    try {
      const entries = read();
      if (entries.length >= MAX_ENTRIES) {
        status.textContent = "This device log has reached its 5,000-session limit. Nothing was saved.";
        return;
      }
      entries.push(entry);
      localStorage.setItem(KEY, JSON.stringify(entries));
      form.reset();
      render(entries);
      status.textContent = "Reading saved on this device.";
    } catch {
      status.textContent = "Could not save this session. Your previous entries were not replaced.";
    }
  });

  clear.addEventListener("click", () => {
    if (!window.confirm("Permanently clear this device’s visitor reading log? The published log is not affected.")) return;
    try {
      localStorage.removeItem(KEY);
      refresh();
      status.textContent = "This device log was cleared.";
    } catch {
      status.textContent = "Could not clear this device log.";
    }
  });

  window.addEventListener("storage", ev => {
    if (ev.key === KEY || ev.key === null) refresh();
  });
  window.addEventListener("pageshow", refresh);
  refresh();
})();
