// A small line chart of the past year's prices, with one line for each version.
const priceChart = (() => {
  const WIDTH = 300;
  const HEIGHT = 36;
  const YEAR_MS = 365 * DAY_MS;
  const DAY = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

  function svg(tag, attributes) {
    const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
    return node;
  }

  // versions: [{ name, points: [{ time, price }] }]. Colours follow their order.
  return function priceChart(versions) {
    const allPoints = versions.flatMap((version) => version.points);
    const prices = allPoints.map((point) => point.price);
    const low = Math.min(...prices);
    const high = Math.max(...prices);
    // Every card covers the same year, so that their charts line up.
    const end = Date.now();
    const start = end - YEAR_MS;
    const x = (time) => (Math.max(0, time - start) / YEAR_MS) * WIDTH;
    const y = (price) => (high === low ? HEIGHT / 2 : 4 + ((high - price) / (high - low)) * (HEIGHT - 8));

    const plot = svg("svg", { viewBox: `0 0 ${WIDTH} ${HEIGHT}`, preserveAspectRatio: "none", "aria-hidden": "true" });
    versions.forEach(({ points }, index) => {
      if (!points.length) return;
      const path = points.map(({ time, price }) => `${x(time).toFixed(1)} ${y(price).toFixed(1)}`);
      if (path.length === 1) path.push(path[0]); // a dot
      plot.append(svg("polyline", { points: path.join(" "), class: `tsi-line-${index % 8}` }));
    });
    const cursor = el("div", "tsi-chart__cursor");
    const tip = el("div", "tsi-chart__tip");
    cursor.hidden = tip.hidden = true;

    const area = el("div", "tsi-chart__plot", plot, cursor, tip);
    area.addEventListener("pointermove", (event) => {
      const box = area.getBoundingClientRect();
      const share = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width));
      const time = start + share * YEAR_MS;
      const nearest = (points) =>
        points.reduce((a, b) => (Math.abs(b.time - time) < Math.abs(a.time - time) ? b : a));
      const day = nearest(allPoints).time;
      const left = x(day) / WIDTH;
      cursor.style.left = `${left * 100}%`;
      // Keep the tip inside the chart.
      Object.assign(tip.style, left > 0.5 ? { left: "0", right: "auto" } : { left: "auto", right: "0" });
      tip.replaceChildren(
        el("div", "", DAY.format(day)),
        ...versions.flatMap(({ name, points }, index) => {
          const point = points.length && nearest(points);
          if (!point || Math.abs(point.time - day) > 8 * DAY_MS) return [];
          return [el("div", "", el("i", `tsi-swatch tsi-line-${index % 8}`), `${name} `, el("b", "", USD.format(point.price)))];
        })
      );
      cursor.hidden = tip.hidden = false;
    });
    area.addEventListener("pointerleave", () => (cursor.hidden = tip.hidden = true));

    const scale = el("div", "tsi-chart__scale", el("span", "", USD.format(high)));
    if (high !== low) scale.append(el("span", "", USD.format(low)));
    const dates = el("div", "tsi-chart__dates", el("span", "", MONTH.format(start)), el("span", "", MONTH.format(end)));
    return el("div", "tsi-chart", area, scale, dates);
  };
})();
