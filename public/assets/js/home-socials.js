/* Original expanding social previews and live GitHub contribution calendar. */
(function () {
  "use strict";

  /* --- Hover card: lay out the inner content at the card's final width,
         so the box uncovers it as it grows instead of squishing it --- */

  // The LinkedIn card opens leftward, so it can only be as wide as the
  // page margin left of its mark. Below this it would be too cramped to
  // read, and the card opens rightward instead (narrow windows, phones).
  var OPEN_LEFT_MIN = 260;
  var EDGE_GUTTER = 12;   // never touch the viewport's left edge

  function sizeHoverCards() {
    var cards = document.querySelectorAll(".li-hover-card");
    for (var i = 0; i < cards.length; i++) {
      var list = cards[i].closest("ul.links");
      if (!list) continue;
      /* set on the item, not the card: the reveal wrapper is the card's
         parent and widens out to --liw as well */
      var host = cards[i].closest("li.li-hover") || cards[i];
      // The centered list is only as wide as its two icons. The preview
      // needs its own reading width, independent of that small footprint.
      var width = 22 * parseFloat(getComputedStyle(document.documentElement).fontSize);
      var viewport = document.documentElement.clientWidth;
      // The row can sit on a fraction of a pixel, which leaves an open
      // card's hairline border blurred. Nudge the card onto whole pixels.
      var spot = host.getBoundingClientRect();
      var dpr = window.devicePixelRatio || 1;
      host.style.setProperty("--snap-x",
        (Math.round(spot.right * dpr) / dpr - spot.right) + "px");
      host.style.setProperty("--snap-y",
        (Math.round(spot.bottom * dpr) / dpr - spot.bottom) + "px");

      if (cards[i].classList.contains("gh-card")) {
        // Keep the full calendar inside a phone viewport, shifting its
        // reveal left when there isn't enough room beside the icon.
        var graphWidth = Math.min(29 * parseFloat(getComputedStyle(host).fontSize),
          viewport - 2 * EDGE_GUTTER);
        graphWidth = Math.floor(graphWidth);
        var offset = Math.min(0,
          Math.floor(viewport - EDGE_GUTTER - spot.left - graphWidth));
        host.style.setProperty("--ghw", graphWidth + "px");
        host.style.setProperty("--gh-offset", offset + "px");
      } else {
        // room between the viewport edge and the mark's right edge,
        // exactly the span a leftward-opening card has to live in.
        var room = spot.right - EDGE_GUTTER;
        var opensLeft = room >= Math.min(OPEN_LEFT_MIN, width);
        host.classList.toggle("opens-left", opensLeft);
        if (opensLeft) width = Math.min(width, room);
        width = Math.floor(Math.min(width, viewport - 2 * EDGE_GUTTER));
        var linkedInOffset = opensLeft ? 0 : Math.min(0,
          Math.floor(viewport - EDGE_GUTTER - spot.left - width));
        host.style.setProperty("--li-offset", linkedInOffset + "px");
      }

      host.style.setProperty("--liw", width + "px");
      var inner = cards[i].querySelector(".li-card-inner");
      if (inner) {
        host.style.setProperty("--social-card-height",
          Math.floor(Math.min(inner.offsetHeight + 2, window.innerHeight - 2 * EDGE_GUTTER,
            Math.max(44, spot.bottom - EDGE_GUTTER))) + "px");
      }
    }
  }

  var resizeFrame = 0;
  function scheduleCardSize() {
    if (resizeFrame) return;
    resizeFrame = requestAnimationFrame(function () {
      resizeFrame = 0;
      sizeHoverCards();
    });
  }
  sizeHoverCards();
  window.addEventListener("resize", scheduleCardSize);
  // Scrolling only moves an open card's bottom edge, so a closed row skips
  // the layout reads entirely. Opening a card measures it fresh (below).
  window.addEventListener("scroll", function () {
    if (document.querySelector("li.li-hover:hover, li.li-hover:focus-within")) {
      scheduleCardSize();
    }
  }, { passive: true });
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(sizeHoverCards);
  }

  // Keep the traveling icon aligned with upward-opening footer previews,
  // including after the contribution calendar and profile images arrive.
  var footerCardObserver = new ResizeObserver(scheduleCardSize);
  document.querySelectorAll(".home-footer .li-card-inner").forEach(function (inner) {
    footerCardObserver.observe(inner);
  });

  // Photos load when the pointer nears the row (bottom of this file), never on
  // page load: most visitors don't touch the footer, and GitHub shouldn't hear
  // about every view. Touch-only devices never display these previews.
  var hoverAvailable = matchMedia("(hover: hover)");
  document.querySelectorAll("li.li-hover").forEach(function (host) {
    host.addEventListener("pointerenter", sizeHoverCards);
    host.addEventListener("focusin", sizeHoverCards);
  });

  function loadPhotos() {
    document.querySelectorAll("li.li-hover img[data-src]").forEach(function (img) {
      img.addEventListener("load", scheduleCardSize, { once: true });
      img.src = img.dataset.src;
      delete img.dataset.src;
    });
  }

  /* --- GitHub contribution calendar: live data via a public proxy of
         GitHub's GraphQL API (no token needed). Drawn as an SVG grid,
         one cell per day, using GitHub's own 0-4 intensity levels. --- */

  var GH_CACHE = "gh-contributions";

  // The last calendar this browser saw, or null. Storage can be blocked.
  function cachedGraph() {
    try {
      var data = JSON.parse(localStorage.getItem(GH_CACHE));
      return data && Array.isArray(data.contributions) && data.contributions.length
        ? data : null;
    } catch (_) {
      return null;
    }
  }

  // The same year with nothing in it: the card opens on GitHub's empty grid,
  // not a blank box, while the first response is on its way.
  function emptyYear() {
    var days = [];
    var day = new Date();
    day.setHours(12, 0, 0, 0);
    day.setDate(day.getDate() - 365);
    for (var i = 0; i < 366; i++) {
      days.push({
        date: day.getFullYear() + "-" + String(day.getMonth() + 1).padStart(2, "0") +
          "-" + String(day.getDate()).padStart(2, "0"),
        count: 0,
        level: 0,
      });
      day.setDate(day.getDate() + 1);
    }
    return { contributions: days };
  }

  function buildGhGraph() {
    var wrap = document.querySelector(".gh-graph");
    if (!wrap) return;

    var cached = cachedGraph();
    drawGhGraph(wrap, cached || emptyYear(), !cached);

    fetch("https://github-contributions-api.jogruber.de/v4/spitfiresb?y=last")
      .then(function (r) {
        if (!r.ok) throw new Error("contributions: " + r.status);
        return r.json();
      })
      .then(function (data) {
        var days = data.contributions;
        if (!Array.isArray(days) || !days.length) throw new Error("contributions: empty");
        if (cached && JSON.stringify(cached) === JSON.stringify(data)) return;
        drawGhGraph(wrap, data, false);
        try { localStorage.setItem(GH_CACHE, JSON.stringify(data)); } catch (_) {}
      })
      .catch(function () {
        // Offline or proxy down: the card still works, with the last calendar
        // this browser saw or, failing that, just without the graph
        if (cached) return;
        wrap.textContent = "github.com/spitfiresb";
        wrap.classList.add("gh-graph-fallback");
      });
  }

  // Draws over whatever is there. A placeholder has no tooltips, because its
  // zeroes aren't real, and the calendar that replaces it fades in on top.
  function drawGhGraph(wrap, data, placeholder) {
    var days = data.contributions;
    var previous = wrap.querySelectorAll("svg, .gh-tip");
    // GitHub's dark-theme green intensity ramp (empty -> brightest)
    var colors = ["#161b22", "#0e4429", "#006d32", "#26a641", "#39d353"];
    var months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun",
                  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    var fullMonths = ["January", "February", "March", "April", "May",
                      "June", "July", "August", "September", "October",
                      "November", "December"];
    var NS = "http://www.w3.org/2000/svg";
    var CELL = 10, PITCH = 12, TOP = 15;

    // Column = week, row = weekday; pad so weeks start on Sunday
    var firstDay = new Date(days[0].date + "T00:00:00").getDay();
    var weeks = Math.ceil((days.length + firstDay) / 7);

    var svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 " + (weeks * PITCH - 2) + " " + (7 * PITCH - 2 + TOP));

    var lastMonth = -1;
    for (var i = 0; i < days.length; i++) {
      var col = Math.floor((i + firstDay) / 7);
      var row = (i + firstDay) % 7;
      var d = days[i];

      // Month label above the first full week of each new month
      if (row === 0) {
        var m = new Date(d.date + "T00:00:00").getMonth();
        if (m !== lastMonth && col > 0 && col < weeks - 3) {
          var label = document.createElementNS(NS, "text");
          label.setAttribute("x", col * PITCH);
          label.setAttribute("y", 9);
          label.setAttribute("class", "gh-month");
          label.textContent = months[m];
          svg.appendChild(label);
        }
        lastMonth = m;
      }

      var rect = document.createElementNS(NS, "rect");
      rect.setAttribute("x", col * PITCH);
      rect.setAttribute("y", row * PITCH + TOP);
      rect.setAttribute("width", CELL);
      rect.setAttribute("height", CELL);
      rect.setAttribute("rx", 2);
      rect.setAttribute("fill", "var(--gh-level-" + d.level + ", " + colors[d.level] + ")");
      // GitHub's faint outline keeps even the empty cells defined
      rect.setAttribute("stroke", "rgba(255, 255, 255, 0.05)");
      var nice = new Date(d.date + "T00:00:00");
      rect.setAttribute("data-tip",
        (d.count === 0 ? "No" : d.count) +
        " contribution" + (d.count === 1 ? "" : "s") + " on " +
        fullMonths[nice.getMonth()] + " " + nice.getDate());
      svg.appendChild(rect);
    }
    wrap.appendChild(svg);
    if (placeholder) return;

    if (previous.length) {
      svg.classList.add("gh-arriving");
      var clear = function () {
        previous.forEach(function (old) { old.remove(); });
      };
      svg.addEventListener("animationend", clear, { once: true });
      if (matchMedia("(prefers-reduced-motion: reduce)").matches) clear();
    }

    // Instant tooltip, GitHub-style: the native <title> tooltip only
    // shows after the browser's long hover delay, so draw our own
    var tip = document.createElement("div");
    tip.className = "gh-tip";
    wrap.appendChild(tip);

    svg.addEventListener("mouseover", function (e) {
      var cell = e.target.closest("rect");
      if (!cell) return;
      tip.textContent = cell.getAttribute("data-tip");
      var r = cell.getBoundingClientRect();
      var w = wrap.getBoundingClientRect();
      // The hover card is scaled/tilted (its 3d-tile effect), so
      // screen pixels are slightly larger than the card's own units.
      // Convert the measured position back into local units, or the
      // tooltip drifts right the further along the year the cell is.
      var sx = w.width / wrap.offsetWidth;
      var sy = w.height / wrap.offsetHeight;
      // cell center in the wrap's padding box (absolute positioning
      // is relative to inside the border, so subtract it)
      var cx = (r.left - w.left + r.width / 2) / sx - wrap.clientLeft;
      var cy = (r.top - w.top) / sy - wrap.clientTop;
      // bubble centered on the cell, clamped inside the graph box
      var half = tip.offsetWidth / 2;
      var x = Math.min(wrap.clientWidth - half - 2,
        Math.max(half + 2, cx));
      tip.style.left = x + "px";
      tip.style.top = (cy - 7) + "px";
      // the arrow stays pinned to the cell even if the bubble clamped
      tip.style.setProperty("--ax", (half + cx - x) + "px");
      tip.classList.add("on");
    });
    svg.addEventListener("mouseleave", function () {
      tip.classList.remove("on");
    });

    var total = document.querySelector(".gh-total");
    // Optional: a response without a total keeps the graph it drew.
    var lastYear = data.total && data.total.lastYear;
    if (total && typeof lastYear === "number") {
      total.textContent = lastYear.toLocaleString() +
        " contributions in the last year";
      if (previous.length) total.classList.add("gh-arriving");
    }
  }

  // Everything the cards need is requested on the first sign of interest: the
  // pointer coming within reach of the row, or keyboard focus landing in it.
  // The calendar takes about half a second, so waiting for the hover itself
  // opened a blank card; loading with the page would tell GitHub about every
  // view instead.
  var NEAR = 260;
  var row = document.querySelector("ul.social-row");
  if (row) {
    var prepare = function () {
      if (!hoverAvailable.matches) return;
      document.removeEventListener("pointermove", approach);
      row.removeEventListener("focusin", prepare);
      loadPhotos();
      buildGhGraph();
    };
    var approach = function (e) {
      var box = row.getBoundingClientRect();
      var dx = Math.max(box.left - e.clientX, 0, e.clientX - box.right);
      var dy = Math.max(box.top - e.clientY, 0, e.clientY - box.bottom);
      if (Math.hypot(dx, dy) < NEAR) prepare();
    };
    document.addEventListener("pointermove", approach, { passive: true });
    row.addEventListener("focusin", prepare);
  }

})();
