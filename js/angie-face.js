(function () {
  const section = document.querySelector(".angie-lab");
  const face = section.querySelector(".angie-face");
  const caption = section.querySelector("[data-face-caption]");
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const seg = (p, a, b) => Math.min(1, Math.max(0, (p - a) / (b - a)));
  const smooth = (v) => v * v * (3 - 2 * v);

  const zones = [
    [0.10, 0.22, "forehead and temples"],
    [0.18, 0.30, "under the eyes"],
    [0.26, 0.38, "upper cheeks"],
    [0.34, 0.46, "mid cheeks"],
    [0.42, 0.54, "lower cheeks"],
    [0.50, 0.62, "jawline and chin"]
  ];

  const progress = () => {
    const rect = section.getBoundingClientRect();
    const total = section.offsetHeight - window.innerHeight;
    if (total <= 0) return 1;
    return Math.min(1, Math.max(0, -rect.top / total));
  };

  const paint = () => {
    const p = reduced ? 1 : progress();
    zones.forEach(([a, b], i) => face.style.setProperty("--c" + (i + 1), smooth(seg(p, a, b)).toFixed(3)));
    face.style.setProperty("--rest", smooth(seg(p, 0.70, 0.90)).toFixed(3));
    const current = [...zones].reverse().find((z) => p >= z[0]);
    caption.textContent = p >= 0.9 ? "Restored" : p >= 0.7 ? "Settling" : current ? current[2] : "Before";
    section.classList.toggle("is-scrolled", p > 0.015);
  };

  window.addEventListener("load", () => {
    const lines = document.querySelectorAll("#cs-measure-label tspan");
    if (lines[1]) lines[1].setAttribute("dy", "21");
  });

  window.addEventListener("scroll", paint, { passive: true });
  window.addEventListener("resize", paint);
  paint();
})();
(function () {
  const section = document.querySelector(".angie-lab");
  const g = document.getElementById("cs-vessels");
  if (!g) return;
  const NS = "http://www.w3.org/2000/svg";
  const W = 560;
  const DEG = Math.PI / 180;
  const seg = (p, a, b) => Math.min(1, Math.max(0, (p - a) / (b - a)));
  const surfY = (x) => {
    const t = x / W;
    return 300
      - Math.sin(t * Math.PI) * 26
      + Math.sin((t - 0.16) * Math.PI * 2.1) * 16
      + Math.exp(-Math.pow((t - 0.62) / 0.17, 2)) * 30
      - Math.exp(-Math.pow((t - 0.30) / 0.10, 2)) * 8;
  };
  const bandDepth = (x) => 118 * (0.62 + 0.5 * Math.exp(-Math.pow((x / W - 0.58) / 0.34, 2)));
  const floorY = (x) => surfY(x) + 9 + bandDepth(x);
  const curve = (pts) => {
    let d = "M" + pts[0][0].toFixed(2) + " " + pts[0][1].toFixed(2);
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
      d += " C" + (p1[0] + (p2[0] - p0[0]) / 6).toFixed(2) + " " + (p1[1] + (p2[1] - p0[1]) / 6).toFixed(2)
        + " " + (p2[0] - (p3[0] - p1[0]) / 6).toFixed(2) + " " + (p2[1] - (p3[1] - p1[1]) / 6).toFixed(2)
        + " " + p2[0].toFixed(2) + " " + p2[1].toFixed(2);
    }
    return d;
  };
  let seed = 777;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
  const vessels = [];
  const grow = (x, y, ang, len, width, depth, order) => {
    const bend = (rnd() - 0.5) * 24 * DEG;
    const pts = [[x, y]];
    let cx = x, cy = y, a = ang;
    for (let i = 0; i < 3; i++) {
      a += bend / 3;
      cx += Math.cos(a) * len / 3;
      cy += Math.sin(a) * len / 3;
      pts.push([cx, cy]);
    }
    const path = document.createElementNS(NS, "path");
    path.setAttribute("d", curve(pts));
    path.setAttribute("pathLength", "1");
    path.setAttribute("stroke-dasharray", "1");
    path.setAttribute("stroke-dashoffset", "1");
    path.setAttribute("stroke-width", (width * 1.3).toFixed(2));
    path.dataset.order = String(order);
    g.appendChild(path);
    vessels.push(path);
    if (depth === 0) return;
    const spread = 24 + rnd() * 14;
    grow(cx, cy, a - spread * DEG, len * 0.74, width * 0.68, depth - 1, order + 0.2);
    grow(cx, cy, a + spread * DEG, len * 0.74, width * 0.68, depth - 1, order + 0.2);
    if (depth >= 2) {
      const m = pts[2];
      grow(m[0], m[1], a + (rnd() < 0.5 ? -1 : 1) * (55 + rnd() * 20) * DEG, len * 0.4, width * 0.5, 0, order + 0.3);
    }
  };
  [[95, -80], [290, -100], [470, -85]].forEach(([rx, deg], k) => grow(rx, floorY(rx) + 6, deg * DEG, 52, 2.2, 3, k * 0.05));

  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const draw = () => {
    const rect = section.getBoundingClientRect();
    const total = section.offsetHeight - window.innerHeight;
    const p = reduced ? 1 : total > 0 ? Math.min(1, Math.max(0, -rect.top / total)) : 1;
    const H = seg(p, 0.8, 0.98);
    vessels.forEach((v) => {
      const o = Number(v.dataset.order);
      v.setAttribute("stroke-dashoffset", String(1 - seg(H, o * 0.15, Math.min(0.98, o * 0.15 + 0.42))));
    });
    g.style.opacity = H > 0 ? "1" : "0";
  };
  window.addEventListener("scroll", draw, { passive: true });
  window.addEventListener("resize", draw);
  draw();
})();
