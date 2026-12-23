// How long the arrival brake takes, and how hot it runs, if the drag is scaled by a shield setting.
// The constants are slipspace.js arrivalBrake's own; check them there before trusting a new table.
const K0 = 0.8, B = 0.04, LAG = 6, SINK = 0.5, T0 = 30000, STRETCH = 1.5;
function run(f) {
  const K = K0 * f, P0 = K0 + B; let u = 1, th = 0, t = 0, dt = 0.0005, peak = 0, tStop = null, tUV = 0, tVis = 0, tIR = 0, dist = 0, tCold = null;
  for (; t < 40; t += dt) {
    const a = u > 0 ? K * u * u + B : 0, P = u > 0 ? u * a / P0 : 0;
    dist += u * dt; u = Math.max(0, u - a * dt);
    th = Math.max(0, th + dt * (LAG * (P - th ** 4) - SINK * th));
    const T = th * T0; peak = Math.max(peak, T);
    if (T > 7600) tUV += dt; else if (T > 3860) tVis += dt; else if (T > 800) tIR += dt;
    if (tStop === null && u <= 0) tStop = t;
    if (tStop !== null && tCold === null && T < 800) { tCold = t; break; }
  }
  return { f, stop: (tStop * STRETCH).toFixed(1), cold: (tCold * STRETCH).toFixed(1), peakK: Math.round(peak), uv: (tUV * STRETCH).toFixed(1), vis: (tVis * STRETCH).toFixed(1), ir: (tIR * STRETCH).toFixed(1), run: dist.toFixed(2) };
}
[0.4, 0.65, 1, 1.5, 2.2].forEach(f => console.log(JSON.stringify(run(f))));
