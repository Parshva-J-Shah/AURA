import React, { useMemo } from 'react';
import ReactECharts from 'echarts-for-react';
import { useUiStore } from '../../design/themes';
import type { BenchmarkRunResult, CityState, SyntheticCaseRecord } from '../../engine/benchmarkEngine';
import type { AuditEntry, ConditionType, FloodSpot, Hospital, SoftHold } from '../../engine/schemas';
import { computeConfidence } from '../../engine/twin';
import { CONGESTION_BY_HOUR } from '../../data/congestionByHour';
import { SimChip } from '../../components/ui/SimChip';
import { useWeather } from '../../components/weather/WeatherProvider';
import type { BackendChartPayload } from '../../integration/mappers';

export interface AnalyticsCrossFilter {
  condition: ConditionType | null;
  cityState: CityState | null;
  hospitalLabel: string | null;
  floodZone: string | null;
  coveragePct: 0 | 30 | 70 | null;
}

interface ChartCatalogueProps {
  benchmark: BenchmarkRunResult;
  filteredRecords: SyntheticCaseRecord[];
  selectedRecord: SyntheticCaseRecord | null;
  hospitals: Hospital[];
  holds: SoftHold[];
  floodSpots: FloodSpot[];
  auditLog: AuditEntry[];
  simTimeMin: number;
  crossFilter: AnalyticsCrossFilter;
  liveCharts?: Record<number, BackendChartPayload>;
  onToggleFilter: <K extends keyof AnalyticsCrossFilter>(key: K, value: AnalyticsCrossFilter[K]) => void;
}

interface ChartCardProps {
  num: number;
  title: string;
  sim?: boolean;
  children: React.ReactNode;
  hint?: string;
}

const ChartCard: React.FC<ChartCardProps> = ({ num, title, sim = true, children, hint }) => (
  <div className="glass-card rounded-2xl p-3.5 flex flex-col gap-2">
    <div className="flex items-start justify-between gap-2">
      <div className="min-w-0">
        <div className="flex items-center gap-1.5">
          <span className="px-1.5 py-0.5 rounded bg-elevated font-mono text-[10px] text-pulse font-bold">
            #{num}
          </span>
          <h3 className="text-xs font-bold text-text leading-snug">{title}</h3>
        </div>
        {hint && <p className="text-[10px] text-muted mt-0.5">{hint}</p>}
      </div>
      {sim && <SimChip className="shrink-0" />}
    </div>
    <div className="w-full">{children}</div>
  </div>
);

export const ChartCatalogue: React.FC<ChartCatalogueProps> = ({
  benchmark,
  filteredRecords,
  selectedRecord,
  hospitals,
  holds,
  floodSpots,
  auditLog,
  simTimeMin,
  crossFilter,
  liveCharts,
  onToggleFilter,
}) => {
  const theme = useUiStore((s) => s.theme);
  const { isRaining } = useWeather();

  const textCol = theme === 'dark' ? '#E8EEFF' : '#0B1220';
  const mutedCol = theme === 'dark' ? '#8A97B8' : '#55627F';
  const gridCol = theme === 'dark' ? 'rgba(138, 151, 184, 0.14)' : 'rgba(11, 18, 32, 0.1)';
  const tooltipBg = theme === 'dark' ? '#0E1626' : '#FFFFFF';

  const baseAxis = {
    axisLabel: { color: mutedCol, fontSize: 10 },
    axisLine: { lineStyle: { color: gridCol } },
    splitLine: { lineStyle: { color: gridCol } },
  };
  const baseTooltip = {
    backgroundColor: tooltipBg,
    borderColor: 'rgba(34, 211, 238, 0.35)',
    textStyle: { color: textCol, fontSize: 11 },
  };

  // Compute filtered policy means/P90 from backend /v1/analytics/charts/1 when live, or filteredRecords
  const filteredMetrics = useMemo(() => {
    const ch1 = liveCharts?.[1]?.series;
    if (Array.isArray(ch1) && ch1.length >= 3) {
      const findPol = (name: string) =>
        (ch1 as Array<{ policy?: string; mean?: number; p90?: number }>).find((p) =>
          String(p.policy ?? '').toLowerCase().includes(name),
        );
      const nearest = findPol('nearest') ?? { mean: 0, p90: 0 };
      const nearestCheck = findPol('stale') ?? { mean: 0, p90: 0 };
      const aura = findPol('aura') ?? { mean: 0, p90: 0 };
      return {
        nearest: { mean: Number(nearest.mean ?? 0), p90: Number(nearest.p90 ?? 0) },
        nearestCheck: { mean: Number(nearestCheck.mean ?? 0), p90: Number(nearestCheck.p90 ?? 0) },
        aura: { mean: Number(aura.mean ?? 0), p90: Number(aura.p90 ?? 0) },
      };
    }
    const src = filteredRecords.length > 0 ? filteredRecords : benchmark.records;
    const calc = (arr: number[]) => {
      const sorted = [...arr].sort((a, b) => a - b);
      const avg = arr.reduce((s, v) => s + v, 0) / Math.max(1, arr.length);
      const p90 = sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * 0.9))] ?? 0;
      return { mean: Number(avg.toFixed(1)), p90: Number(p90.toFixed(1)) };
    };
    return {
      nearest: calc(src.map((r) => r.nearestTimeMin)),
      nearestCheck: calc(src.map((r) => r.nearestCheckTimeMin)),
      aura: calc(src.map((r) => r.auraTimeMin)),
    };
  }, [liveCharts, filteredRecords, benchmark.records]);

  // #1 Grouped Bars + P90 Whisker Markers
  const opt1 = {
    color: ['#22D3EE', '#A78BFA'],
    tooltip: { ...baseTooltip, trigger: 'axis' },
    legend: { textStyle: { color: mutedCol, fontSize: 10 }, top: 0 },
    grid: { left: 42, right: 16, top: 38, bottom: 26 },
    xAxis: { type: 'category', data: ['Nearest', 'Nearest+Check', 'AURA'], ...baseAxis },
    yAxis: { type: 'value', name: 'min', nameTextStyle: { color: mutedCol, fontSize: 10 }, ...baseAxis },
    series: [
      {
        name: 'Mean (min)',
        type: 'bar',
        data: [
          filteredMetrics.nearest.mean,
          filteredMetrics.nearestCheck.mean,
          filteredMetrics.aura.mean,
        ],
        itemStyle: { color: '#22D3EE' },
        barWidth: 24,
      },
      {
        name: 'P90 Tail (min)',
        type: 'bar',
        data: [
          filteredMetrics.nearest.p90,
          filteredMetrics.nearestCheck.p90,
          filteredMetrics.aura.p90,
        ],
        itemStyle: { color: '#A78BFA' },
        barWidth: 24,
      },
    ],
  };

  // #2 Histogram Overlay (Time-to-treatment distribution)
  const opt2 = useMemo(() => {
    const bins = ['20-35', '35-45', '45-55', '55-65', '65-80', '80+'];
    const bucket = (v: number) => (v < 35 ? 0 : v < 45 ? 1 : v < 55 ? 2 : v < 65 ? 3 : v < 80 ? 4 : 5);
    const nCounts = [0, 0, 0, 0, 0, 0];
    const aCounts = [0, 0, 0, 0, 0, 0];
    for (const r of filteredRecords) {
      nCounts[bucket(r.nearestTimeMin)]++;
      aCounts[bucket(r.auraTimeMin)]++;
    }
    return {
      tooltip: { ...baseTooltip, trigger: 'axis' },
      legend: { textStyle: { color: mutedCol, fontSize: 10 }, top: 0 },
      grid: { left: 40, right: 14, top: 30, bottom: 26 },
      xAxis: { type: 'category', data: bins, name: 'min', ...baseAxis },
      yAxis: { type: 'value', name: 'cases', ...baseAxis },
      series: [
        { name: 'Nearest', type: 'bar', data: nCounts, itemStyle: { color: 'rgba(255,61,87,0.55)' } },
        { name: 'AURA', type: 'bar', data: aCounts, itemStyle: { color: 'rgba(34,211,238,0.85)' } },
      ],
    };
  }, [filteredRecords, baseAxis, baseTooltip, mutedCol]);

  // #3 Degradation under missing live-feed data (0 / 30 / 70%)
  const opt3 = {
    tooltip: { ...baseTooltip, trigger: 'axis' },
    legend: { textStyle: { color: mutedCol, fontSize: 10 }, top: 0 },
    grid: { left: 42, right: 16, top: 30, bottom: 26 },
    xAxis: {
      type: 'category',
      data: benchmark.coverageStress.map((c) => `${c.coveragePct}%`),
      name: 'Live Feed',
      ...baseAxis,
    },
    yAxis: { type: 'value', name: 'min', ...baseAxis },
    series: [
      {
        name: 'Nearest',
        type: 'line',
        data: benchmark.coverageStress.map((c) => c.nearestMeanMin),
        itemStyle: { color: '#FF3D57' },
        symbol: 'triangle',
        symbolSize: 8,
      },
      {
        name: 'Nearest+Check',
        type: 'line',
        data: benchmark.coverageStress.map((c) => c.nearestCheckMeanMin),
        itemStyle: { color: '#FFB020' },
        symbol: 'rect',
        symbolSize: 7,
      },
      {
        name: 'AURA',
        type: 'line',
        data: benchmark.coverageStress.map((c) => c.auraMeanMin),
        itemStyle: { color: '#22D3EE' },
        symbol: 'circle',
        symbolSize: 8,
        lineStyle: { width: 3 },
      },
    ],
  };

  // #4 Flagship ablation
  const opt4 = {
    tooltip: { ...baseTooltip, trigger: 'axis' },
    grid: { left: 138, right: 24, top: 14, bottom: 24 },
    xAxis: { type: 'value', name: 'mean min', ...baseAxis },
    yAxis: {
      type: 'category',
      data: benchmark.ablation.map((a) => a.label).reverse(),
      ...baseAxis,
    },
    series: [
      {
        type: 'bar',
        data: benchmark.ablation
          .map((a, i) => ({
            value: a.meanTimeMin,
            itemStyle: { color: i === 0 ? '#2EE59D' : '#A78BFA' },
          }))
          .reverse(),
        label: { show: true, position: 'right', color: textCol, fontSize: 10, formatter: '{c}m' },
      },
    ],
  };

  // #5 Congestion multiplier heatmap by hour x zone
  const opt5 = useMemo(() => {
    const zones = ['Parel/Hindmata', 'Sion/Kurla', 'WEH/Andheri', 'Bandra/BKC'];
    const hours = CONGESTION_BY_HOUR.filter((_, idx) => idx % 3 === 0).map((h) => h.label);
    const data: [number, number, number][] = [];
    zones.forEach((_z, zi) => {
      CONGESTION_BY_HOUR.filter((_, idx) => idx % 3 === 0).forEach((h, hi) => {
        const mult = Number((h.multiplier * (1 + zi * 0.06) * (isRaining ? 1.18 : 1)).toFixed(2));
        data.push([hi, zi, mult]);
      });
    });
    return {
      tooltip: { ...baseTooltip, position: 'top' },
      grid: { left: 95, right: 16, top: 12, bottom: 26 },
      xAxis: { type: 'category', data: hours, ...baseAxis },
      yAxis: { type: 'category', data: zones, ...baseAxis },
      visualMap: {
        min: 1.0,
        max: 2.5,
        show: false,
        inRange: { color: ['#2EE59D', '#FFB020', '#FF3D57'] },
      },
      series: [{ type: 'heatmap', data, label: { show: true, fontSize: 9, color: '#070B14' } }],
    };
  }, [isRaining, baseAxis, baseTooltip]);

  // #6 Readiness confidence decay curves c = r * exp(-age / tau)
  const opt6 = useMemo(() => {
    const ages = [0, 5, 10, 15, 20, 30, 45, 60];
    const mkCurve = (r: number, tau: number) =>
      ages.map((age) => Number((computeConfidence(r, age, tau) * 100).toFixed(1)));
    return {
      tooltip: { ...baseTooltip, trigger: 'axis' },
      legend: { textStyle: { color: mutedCol, fontSize: 9.5 }, top: 0 },
      grid: { left: 42, right: 14, top: 44, bottom: 26 },
      xAxis: { type: 'category', data: ages.map((a) => `${a}m`), name: 'Age', ...baseAxis },
      yAxis: { type: 'value', name: 'c (%)', max: 100, ...baseAxis },
      series: [
        { name: 'Live Feed (r=0.95)', type: 'line', data: mkCurve(0.95, 25), itemStyle: { color: '#2EE59D' } },
        { name: 'Hosp Reply (r=0.90)', type: 'line', data: mkCurve(0.9, 30), itemStyle: { color: '#22D3EE' } },
        { name: 'Crew Report (r=0.70)', type: 'line', data: mkCurve(0.7, 30), itemStyle: { color: '#FFB020' } },
        { name: 'Prior Only (r=0.35)', type: 'line', data: mkCurve(0.35, 30), itemStyle: { color: '#FF3D57' }, lineStyle: { type: 'dashed' } },
      ],
    };
  }, [baseAxis, baseTooltip, mutedCol]);

  // #8 ETA range vs readiness bubble/scatter (interactive click cross-filters hospital!)
  const opt8 = useMemo(() => {
    const grouped = new Map<string, SyntheticCaseRecord[]>();
    for (const r of benchmark.records) {
      const list = grouped.get(r.hospitalLabel) ?? [];
      list.push(r);
      grouped.set(r.hospitalLabel, list);
    }
    const pts = Array.from(grouped.entries()).map(([label, list]) => {
      const avgEta = Number((list.reduce((s, x) => s + x.etaMin, 0) / list.length).toFixed(1));
      const avgReady = Math.round(list.reduce((s, x) => s + x.readinessScore, 0) / list.length);
      const avgDetour = Math.round(list.reduce((s, x) => s + x.detourMin, 0) / list.length);
      const dimmed = crossFilter.hospitalLabel && crossFilter.hospitalLabel !== label;
      return {
        name: label,
        value: [avgEta, avgReady, avgDetour],
        itemStyle: {
          color: avgReady >= 75 ? '#2EE59D' : avgReady >= 55 ? '#FFB020' : '#FF3D57',
          opacity: dimmed ? 0.25 : 0.9,
        },
      };
    });
    return {
      tooltip: {
        ...baseTooltip,
        formatter: (p: { name: string; value: [number, number, number] }) =>
          `<strong>${p.name}</strong><br/>Mean ETA: ${p.value[0]}m<br/>Readiness: ${p.value[1]}/100<br/>Detour D: ${p.value[2]}m<br/><em>Click to cross-filter</em>`,
      },
      grid: { left: 42, right: 20, top: 18, bottom: 28 },
      xAxis: { type: 'value', name: 'ETA (min)', ...baseAxis },
      yAxis: { type: 'value', name: 'Readiness', min: 30, max: 100, ...baseAxis },
      series: [
        {
          type: 'scatter',
          symbolSize: (val: number[]) => Math.max(14, val[2] * 1.1),
          data: pts,
          labelLayout: { hideOverlap: true },
          label: { show: true, position: 'top', formatter: '{b}', color: textCol, fontSize: 10 },
        },
      ],
    };
  }, [benchmark.records, crossFilter.hospitalLabel, baseAxis, baseTooltip, textCol]);

  // #9 Case Funnel / Sankey
  const opt9 = useMemo(() => {
    const total = Math.max(10, filteredRecords.length);
    const eligible = Math.round(total * 0.94);
    const alerted = eligible;
    const accepted = Math.round(alerted * 0.86);
    const confirmed = Math.round(accepted * 0.84);
    const arrived = Math.round(confirmed * 0.96);
    const diverted = Math.max(1, total - arrived);
    return {
      tooltip: { ...baseTooltip, trigger: 'item' },
      series: [
        {
          type: 'sankey',
          nodeWidth: 14,
          nodeGap: 10,
          label: { color: textCol, fontSize: 10 },
          data: [
            { name: 'Calls' },
            { name: 'Eligible' },
            { name: 'Alerted' },
            { name: 'Accepted' },
            { name: 'Confirmed' },
            { name: 'Arrived' },
            { name: 'Diverted' },
          ],
          links: [
            { source: 'Calls', target: 'Eligible', value: eligible },
            { source: 'Eligible', target: 'Alerted', value: alerted },
            { source: 'Alerted', target: 'Accepted', value: accepted },
            { source: 'Alerted', target: 'Diverted', value: diverted },
            { source: 'Accepted', target: 'Confirmed', value: confirmed },
            { source: 'Confirmed', target: 'Arrived', value: arrived },
          ],
          lineStyle: { color: 'gradient', curveness: 0.45 },
        },
      ],
    };
  }, [filteredRecords.length, baseTooltip, textCol]);

  // #10 Hospital Capability Radar
  const opt10 = {
    tooltip: { ...baseTooltip },
    legend: { textStyle: { color: mutedCol, fontSize: 10 }, bottom: 0 },
    radar: {
      radius: '62%',
      indicator: [
        { name: 'Cath Lab', max: 100 },
        { name: 'CT / Stroke', max: 100 },
        { name: 'Trauma OT', max: 100 },
        { name: 'ICU / Vent', max: 100 },
        { name: 'Trust r', max: 100 },
      ],
      axisName: { color: mutedCol, fontSize: 10 },
      splitLine: { lineStyle: { color: gridCol } },
      splitArea: { show: false },
    },
    series: [
      {
        type: 'radar',
        data: hospitals.slice(0, 3).map((h, i) => ({
          name: h.shortLabel,
          value: [
            h.capabilities.cathLab ? 95 : 20,
            h.capabilities.ct && h.capabilities.neurologist ? 95 : 65,
            h.capabilities.OT && h.capabilities.bloodBank ? 92 : 55,
            ((h.capacity.ICU ?? 4) - (h.confirmedUse.ICU ?? 2)) * 24,
            Math.round(((h.reliabilityStats.confirmed + 2) / (h.reliabilityStats.confirmed + h.reliabilityStats.contradicted + 2)) * 100),
          ],
          lineStyle: { color: ['#FF3D57', '#22D3EE', '#A78BFA'][i] },
          itemStyle: { color: ['#FF3D57', '#22D3EE', '#A78BFA'][i] },
        })),
      },
    ],
  };

  // #11 Soft-Hold Timeline (from live store holds)
  const opt11 = {
    tooltip: { ...baseTooltip, trigger: 'axis' },
    grid: { left: 105, right: 16, top: 14, bottom: 24 },
    xAxis: { type: 'value', name: 'sim min', min: 90, max: 120, ...baseAxis },
    yAxis: {
      type: 'category',
      data: holds.map((h) => `${h.hospitalId}·${h.resource}`),
      ...baseAxis,
    },
    series: [
      {
        type: 'bar',
        data: holds.map((h) => ({
          value: h.expiresAtMin - h.createdAtMin,
          itemStyle: {
            color:
              h.status === 'conflict'
                ? '#FF3D57'
                : h.status === 'released' || h.status === 'expired'
                  ? '#64748B'
                  : '#A78BFA',
          },
        })),
        label: { show: true, position: 'right', color: textCol, fontSize: 10, formatter: '{c}m' },
      },
    ],
  };

  // #12 Handshake Response-Time Distribution
  const opt12 = useMemo(() => {
    const bins = ['0-30s', '30-60s', '60-90s', '90-120s', '120s+'];
    const counts = [0, 0, 0, 0, 0];
    for (const r of filteredRecords) {
      const idx = Math.min(4, Math.floor(r.handshakeResponseSec / 30));
      counts[idx]++;
    }
    return {
      tooltip: { ...baseTooltip, trigger: 'axis' },
      grid: { left: 38, right: 14, top: 18, bottom: 26 },
      xAxis: { type: 'category', data: bins, ...baseAxis },
      yAxis: { type: 'value', name: 'replies', ...baseAxis },
      series: [{ type: 'bar', data: counts, itemStyle: { color: '#2EE59D' } }],
    };
  }, [filteredRecords, baseAxis, baseTooltip]);

  // #13 Flood Hotspot Impact Intensity (interactive click cross-filters floodZone!)
  const opt13 = {
    tooltip: { ...baseTooltip, trigger: 'axis' },
    grid: { left: 95, right: 18, top: 14, bottom: 24 },
    xAxis: { type: 'value', name: '+min SIM', ...baseAxis },
    yAxis: {
      type: 'category',
      data: floodSpots.map((f) => f.name.split(' ')[0]),
      ...baseAxis,
    },
    series: [
      {
        type: 'bar',
        data: floodSpots.map((f) => {
          const short = f.name.split(' ')[0];
          const dimmed = crossFilter.floodZone && !short.includes(crossFilter.floodZone.split(' ')[0]);
          return {
            value: f.flooded ? f.simPenaltyMin * 1.4 : f.simPenaltyMin,
            name: short,
            itemStyle: {
              color: f.flooded ? '#FF3D57' : '#3B82F6',
              opacity: dimmed ? 0.25 : 0.9,
            },
          };
        }),
      },
    ],
  };

  // #14 Pre-Alert Lead Time by Condition (click cross-filters condition!)
  const opt14 = useMemo(() => {
    const conds: ConditionType[] = ['cardiac', 'stroke', 'trauma', 'obstetric', 'breathing'];
    const vals = conds.map((c) => {
      const sub = benchmark.records.filter((r) => r.condition === c);
      const avg = sub.reduce((s, x) => s + x.preAlertLeadMin, 0) / Math.max(1, sub.length);
      return {
        value: Number(avg.toFixed(1)),
        name: c,
        itemStyle: {
          color: '#22D3EE',
          opacity: crossFilter.condition && crossFilter.condition !== c ? 0.25 : 0.9,
        },
      };
    });
    return {
      tooltip: { ...baseTooltip, trigger: 'axis' },
      grid: { left: 40, right: 14, top: 18, bottom: 26 },
      xAxis: { type: 'category', data: conds, ...baseAxis },
      yAxis: { type: 'value', name: 'min', ...baseAxis },
      series: [{ type: 'bar', data: vals }],
    };
  }, [benchmark.records, crossFilter.condition, baseAxis, baseTooltip]);

  // #15 Redirect & Transfer Share Donut (no 3D!)
  const opt15 = useMemo(() => {
    const total = Math.max(1, filteredRecords.length);
    const primaryDirect = filteredRecords.filter((r) => !r.redirectedAura).length;
    const backupUsed = total - primaryDirect;
    return {
      tooltip: { ...baseTooltip, trigger: 'item' },
      series: [
        {
          type: 'pie',
          radius: ['48%', '74%'],
          label: { color: textCol, fontSize: 10, formatter: '{b}: {d}%' },
          data: [
            { name: 'Primary Ready', value: primaryDirect, itemStyle: { color: '#2EE59D' } },
            { name: 'Backup / Divert', value: backupUsed, itemStyle: { color: '#A78BFA' } },
          ],
        },
      ],
    };
  }, [filteredRecords, baseTooltip, textCol]);

  // #16 Weather Impact Stacked Bars (click cross-filters cityState!)
  const opt16 = {
    tooltip: { ...baseTooltip, trigger: 'axis' },
    legend: { textStyle: { color: mutedCol, fontSize: 10 }, top: 0 },
    grid: { left: 42, right: 14, top: 30, bottom: 26 },
    xAxis: {
      type: 'category',
      data: benchmark.byCityState.map((b) => b.cityState),
      ...baseAxis,
    },
    yAxis: { type: 'value', name: 'min', ...baseAxis },
    series: [
      {
        name: 'AURA Mean',
        type: 'bar',
        data: benchmark.byCityState.map((b) => ({
          value: b.auraMean,
          itemStyle: {
            color: '#22D3EE',
            opacity: crossFilter.cityState && crossFilter.cityState !== b.cityState ? 0.25 : 0.9,
          },
        })),
      },
      {
        name: 'Nearest Extra Delay',
        type: 'bar',
        data: benchmark.byCityState.map((b) => ({
          value: Number(Math.max(0, b.nearestMean - b.auraMean).toFixed(1)),
          itemStyle: {
            color: '#FF3D57',
            opacity: crossFilter.cityState && crossFilter.cityState !== b.cityState ? 0.25 : 0.85,
          },
        })),
      },
    ],
  };

  // #17 Per-Case Time Waterfall (Travel + Expected Detour + Door Wait)
  const activeRec = selectedRecord ?? filteredRecords[0] ?? benchmark.records[0];
  const opt17 = useMemo(() => {
    const travel = activeRec?.etaMin ?? 26;
    const detourTerm = Number((((100 - (activeRec?.readinessScore ?? 92)) / 100) * (activeRec?.detourMin ?? 15)).toFixed(1));
    const door = activeRec?.doorToTreatMin ?? 15;
    const total = Number((travel + detourTerm + door).toFixed(1));
    return {
      tooltip: { ...baseTooltip, trigger: 'axis' },
      grid: { left: 42, right: 14, top: 20, bottom: 26 },
      xAxis: { type: 'category', data: ['Travel ETA', '(1-P)*Detour', 'Door Wait', 'Total E[T]'], ...baseAxis },
      yAxis: { type: 'value', name: 'min', ...baseAxis },
      series: [
        {
          type: 'bar',
          data: [
            { value: travel, itemStyle: { color: '#22D3EE' } },
            { value: detourTerm, itemStyle: { color: '#FFB020' } },
            { value: door, itemStyle: { color: '#A78BFA' } },
            { value: total, itemStyle: { color: '#2EE59D' } },
          ],
          label: { show: true, position: 'top', color: textCol, fontSize: 10, formatter: '{c}m' },
        },
      ],
    };
  }, [activeRec, baseAxis, baseTooltip, textCol]);

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
      <ChartCard num={1} title="Time-to-treatment by policy (simulation result)">
        <ReactECharts option={opt1} style={{ height: 220 }} />
      </ChartCard>

      <ChartCard num={2} title="Distribution of time-to-treatment (simulation result)">
        <ReactECharts option={opt2} style={{ height: 220 }} />
      </ChartCard>

      <ChartCard num={3} title="Degradation under missing live feeds (simulation result)">
        <ReactECharts option={opt3} style={{ height: 220 }} />
      </ChartCard>

      <ChartCard num={4} title="Flagship ablation contribution (simulation result)">
        <ReactECharts option={opt4} style={{ height: 220 }} />
      </ChartCard>

      <ChartCard num={5} title="Congestion multiplier by hour × zone (simulation result)">
        <ReactECharts option={opt5} style={{ height: 220 }} />
      </ChartCard>

      <ChartCard num={6} title="Readiness confidence decay c = r·e^(−age/τ) (simulation result)">
        <ReactECharts option={opt6} style={{ height: 220 }} />
      </ChartCard>

      {/* #7 Radial Confidence Gauges per Hospital */}
      <ChartCard num={7} title="Confidence gauge per hospital (live store, SIM)">
        <div className="grid grid-cols-3 gap-2 py-2">
          {hospitals.map((h) => {
            const topClaim = h.claims[0];
            const age = topClaim ? Math.max(0, simTimeMin - topClaim.timestampMin) : 45;
            const c = topClaim ? Math.round(computeConfidence(topClaim.reliability, age, topClaim.tauMinutes) * 100) : 20;
            const col = c >= 60 ? 'var(--go)' : c >= 25 ? 'var(--warn)' : 'var(--emergency)';
            return (
              <button
                key={h.id}
                type="button"
                onClick={() => onToggleFilter('hospitalLabel', h.shortLabel)}
                className={`p-2 rounded-xl border text-center transition-all ${
                  crossFilter.hospitalLabel === h.shortLabel
                    ? 'border-pulse bg-pulse/15'
                    : 'border-[var(--border-subtle)] bg-elevated/55'
                }`}
              >
                <div className="font-display text-base font-bold tabular-nums" style={{ color: col }}>
                  {c}%
                </div>
                <div className="text-[10px] font-medium text-text truncate">{h.shortLabel}</div>
                <div className="text-[9px] font-mono text-muted">{age}m ago</div>
              </button>
            );
          })}
        </div>
      </ChartCard>

      <ChartCard
        num={8}
        title="ETA range vs readiness (simulation result)"
        hint="Click any hospital bubble to cross-filter grid & charts"
      >
        <ReactECharts
          option={opt8}
          style={{ height: 220 }}
          onEvents={{
            click: (params: { name?: string }) => {
              if (params.name) onToggleFilter('hospitalLabel', params.name);
            },
          }}
        />
      </ChartCard>

      <ChartCard num={9} title="Case funnel / Sankey (simulation result)">
        <ReactECharts option={opt9} style={{ height: 220 }} />
      </ChartCard>

      <ChartCard num={10} title="Hospital capability radar (SIM matrix)">
        <ReactECharts option={opt10} style={{ height: 220 }} />
      </ChartCard>

      <ChartCard num={11} title="Soft-hold timeline (live store, SIM)">
        <ReactECharts option={opt11} style={{ height: 220 }} />
      </ChartCard>

      <ChartCard num={12} title="Handshake response-time distribution (simulation result)">
        <ReactECharts option={opt12} style={{ height: 220 }} />
      </ChartCard>

      <ChartCard
        num={13}
        title="BMC flood hotspot impact intensity (simulation result)"
        hint="Click a hotspot bar to cross-filter flood-affected cases"
      >
        <ReactECharts
          option={opt13}
          style={{ height: 220 }}
          onEvents={{
            click: (params: { name?: string }) => {
              if (params.name) onToggleFilter('floodZone', params.name);
            },
          }}
        />
      </ChartCard>

      <ChartCard
        num={14}
        title="Pre-alert lead time by condition (simulation result)"
        hint="Click a condition bar to cross-filter"
      >
        <ReactECharts
          option={opt14}
          style={{ height: 220 }}
          onEvents={{
            click: (params: { name?: string }) => {
              if (params.name) onToggleFilter('condition', params.name as ConditionType);
            },
          }}
        />
      </ChartCard>

      <ChartCard num={15} title="Redirect & backup share (simulation result)">
        <ReactECharts option={opt15} style={{ height: 220 }} />
      </ChartCard>

      <ChartCard
        num={16}
        title="City state weather impact (simulation result)"
        hint="Click off-peak / rush / monsoon to cross-filter"
      >
        <ReactECharts
          option={opt16}
          style={{ height: 220 }}
          onEvents={{
            click: (params: { name?: string }) => {
              if (params.name) onToggleFilter('cityState', params.name as CityState);
            },
          }}
        />
      </ChartCard>

      <ChartCard
        num={17}
        title={`Per-case waterfall (${activeRec?.id ?? 'SIM-0001'}) (simulation result)`}
      >
        <ReactECharts option={opt17} style={{ height: 220 }} />
      </ChartCard>

      {/* #18 Live Event Stream */}
      <ChartCard num={18} title="Live session event stream" sim={false}>
        <div className="h-[220px] overflow-y-auto space-y-1.5 pr-1">
          {auditLog.map((entry) => (
            <div
              key={entry.id}
              className="p-2 rounded-lg bg-elevated/60 border border-[var(--border-subtle)] text-[11px]"
            >
              <div className="flex justify-between font-mono text-[10px]">
                <span className="text-pulse font-semibold">
                  [{entry.actor}] {entry.action}
                </span>
                <span className="text-muted">t+{entry.simTimeMin}m</span>
              </div>
              <div className="text-muted truncate">{entry.details}</div>
            </div>
          ))}
        </div>
      </ChartCard>
    </div>
  );
};
