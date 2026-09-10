// Minimal, dependency-free bar chart renderer (inline SVG) — deliberately avoids a CDN
// charting library since this app must also run on a locked-down corporate intranet.
function renderBarChart(container, dataObj, { height = 180, formatValue = (v) => v } = {}) {
  const entries = Object.entries(dataObj || {});
  if (!entries.length) {
    container.innerHTML = '<div class="text-muted" style="padding:20px 0">No data yet.</div>';
    return;
  }
  const max = Math.max(...entries.map(([, v]) => v), 1);
  const barWidth = Math.max(28, Math.min(64, 560 / entries.length - 12));
  // The value label above the bar and the month label below it both need real space —
  // reserving only a flat 34px (as before) left the tallest bar's own label taller than
  // the space actually given to it, clipping its top edge against the card.
  const valueLabelH = 16;
  const axisLabelH = 16;
  const gap = 6;
  const barAreaHeight = height - valueLabelH - axisLabelH - gap * 2;

  const bars = entries
    .map(([label, value]) => {
      // A true zero stays a flat sliver (there's genuinely nothing to show), but any
      // nonzero value gets a floor high enough to actually read as a small bar rather than
      // a near-invisible hairline next to a much larger neighbor (e.g. ASE/ASM/RSM next to
      // SO) — a rounded 8px-tall pill is still honestly "small," just not imperceptible.
      const barHeight = value === 0 ? 2 : Math.max(8, (value / max) * barAreaHeight);
      return `
        <div style="display:flex;flex-direction:column;align-items:center;gap:${gap}px;width:${barWidth}px">
          <div style="font-size:11px;line-height:${valueLabelH}px;color:var(--text-muted);white-space:nowrap">${formatValue(value)}</div>
          <div style="width:${barWidth - 10}px;height:${barHeight}px;background:linear-gradient(180deg, var(--primary-light), var(--primary));border-radius:8px"></div>
          <div style="font-size:11px;line-height:${axisLabelH}px;color:var(--text-muted);text-align:center;max-width:${barWidth + 20}px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${label}</div>
        </div>`;
    })
    .join('');

  // No fixed height here — the column heights above already sum to `height`, and letting
  // this wrapper size to its own content (rather than clipping to a hard height) means a
  // font-metric rounding difference can never cut off the top of a label again.
  container.innerHTML = `<div style="display:flex;align-items:flex-end;gap:10px;overflow-x:auto;padding-top:4px">${bars}</div>`;
}

// Ring chart with rounded-cap segments and the grand total centered inside — same two
// numbers as before (a per-category breakdown + legend), just presented as a ring instead
// of a filled pie, to match the "big number inside a colorful ring" look used throughout.
function renderDonut(container, dataObj, { size = 160, strokeWidth = 15, formatValue = (v) => v.toLocaleString('en-IN') } = {}) {
  const entries = Object.entries(dataObj || {}).filter(([, v]) => v > 0);
  const total = entries.reduce((s, [, v]) => s + v, 0);
  if (!total) {
    container.innerHTML = '<div class="text-muted" style="padding:20px 0">No data yet.</div>';
    return;
  }
  // Token-driven, not hardcoded hex, so the chart palette stays in lockstep with the rest of
  // the app's theme (and switches correctly between light/dark).
  const colors = ['var(--primary)', 'var(--accent-2)', 'var(--yellow)', 'var(--pink-ink)', 'var(--lavender-ink)'];
  const cx = size / 2, cy = size / 2;
  const r = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * r;
  const gap = entries.length > 1 ? 6 : 0;

  let offsetAccum = 0;
  const arcs = entries
    .map(([label, value], i) => {
      const frac = value / total;
      const arcLen = Math.max(frac * circumference - gap, 0);
      const dashoffset = -offsetAccum;
      offsetAccum += frac * circumference;
      return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${colors[i % colors.length]}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-dasharray="${arcLen} ${circumference - arcLen}" stroke-dashoffset="${dashoffset}" transform="rotate(-90 ${cx} ${cy})"></circle>`;
    })
    .join('');
  const track = `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="var(--surface-2)" stroke-width="${strokeWidth}"></circle>`;
  const legend = entries
    .map(([label, value], i) => `<div style="display:flex;align-items:center;gap:7px;font-size:12px;font-weight:600"><span style="width:9px;height:9px;border-radius:999px;background:${colors[i % colors.length]};display:inline-block"></span>${label}: ${formatValue(value)}</div>`)
    .join('');

  container.innerHTML = `
    <div style="display:flex;align-items:center;gap:26px">
      <div style="position:relative;width:${size}px;height:${size}px;flex-shrink:0">
        <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">${track}${arcs}</svg>
        <div style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center">
          <div style="font-size:${Math.round(size * 0.16)}px;font-weight:800;color:var(--text);font-variant-numeric:tabular-nums">${formatValue(total)}</div>
          <div style="font-size:11px;color:var(--text-muted);font-weight:700">Total</div>
        </div>
      </div>
      <div style="display:flex;flex-direction:column;gap:8px">${legend}</div>
    </div>`;
}
