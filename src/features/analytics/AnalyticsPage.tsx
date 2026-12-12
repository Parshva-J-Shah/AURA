import React, { useMemo, useRef, useState } from 'react';
import {
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState,
} from '@tanstack/react-table';
import { useVirtualizer } from '@tanstack/react-virtual';
import { Download, Filter, RotateCcw, Search, Sparkles, Table as TableIcon, X } from 'lucide-react';
import { useSimStore } from '../../engine/store';
import { runSeededBenchmark, type CityState, type SyntheticCaseRecord } from '../../engine/benchmarkEngine';
import { generateInsights } from '../../engine/insights';
import type { ConditionType } from '../../engine/schemas';
import { KpiCard } from '../../components/ui/KpiCard';
import { FormulaBar } from '../../components/ui/FormulaBar';
import { SimChip } from '../../components/ui/SimChip';
import { useUiStore } from '../../design/themes';
import { ChartCatalogue, type AnalyticsCrossFilter } from './ChartCatalogue';
import { useWeather } from '../../components/weather/WeatherProvider';
import { useConnectionStore } from '../../integration/connection/connectionStore';
import { useLiveReadStore } from '../../integration/store/liveReadStore';

type RibbonTab = 'Home' | 'Insert' | 'Data' | 'View';
type SheetTab = 'Readiness' | 'Cases' | 'Holds' | 'Benchmark' | 'Audit';

const COL_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'];

export const AnalyticsPage: React.FC = () => {
  const { isRaining } = useWeather();
  const hospitals = useSimStore((s) => s.hospitals);
  const floodSpots = useSimStore((s) => s.floodSpots);
  const holds = useSimStore((s) => s.holds);
  const auditLog = useSimStore((s) => s.auditLog);
  const simTimeMin = useSimStore((s) => s.simTimeMin);
  const assumptions = useSimStore((s) => s.assumptions);
  const lastUpdatedAt = useSimStore((s) => s.lastUpdatedAt);
  const triggerChaos = useSimStore((s) => s.triggerChaos);
  const resetScenario = useSimStore((s) => s.resetScenario);
  const isLiveBackend = useConnectionStore((s) => s.isLiveBackend);
  const evalGeneration = useLiveReadStore((s) => s.evalGeneration);
  const liveKpis = useLiveReadStore((s) => s.liveKpis);
  const liveCharts = useLiveReadStore((s) => s.liveCharts);
  const liveCasesGrid = useLiveReadStore((s) => s.liveCasesGrid);
  const liveBenchmark = useLiveReadStore((s) => s.liveBenchmark);
  const fetchAnalyticsBundle = useLiveReadStore((s) => s.fetchAnalyticsBundle);

  const [ribbonTab, setRibbonTab] = useState<RibbonTab>('Home');
  const [sheetTab, setSheetTab] = useState<SheetTab>('Cases');
  const [showCharts, setShowCharts] = useState(true);
  const toggleSimpleMode = useUiStore((s) => s.toggleSimpleMode);
  const simpleMode = useUiStore((s) => s.simpleMode);
  const [searchText, setSearchText] = useState('');
  const [sorting, setSorting] = useState<SortingState>([]);
  const [selectedRowIds, setSelectedRowIds] = useState<string[]>([]);
  const [activeFormula, setActiveFormula] = useState({
    cellRef: 'G2',
    formula: '=ETA_mid + (1 - P_ready) * Detour_D + Door_W',
    valuePreview: '42.2 min',
  });

  const [crossFilter, setCrossFilter] = useState<AnalyticsCrossFilter>({
    condition: null,
    cityState: null,
    hospitalLabel: null,
    floodZone: null,
    coveragePct: null,
  });

  // Run seeded cohort (240 cases locally in sim mode; or read live backend benchmark + grid/KPIs when live)
  const localBenchmark = useMemo(
    () => runSeededBenchmark({ totalCases: 240, assumptions }),
    [assumptions],
  );
  const benchmark = isLiveBackend && liveBenchmark ? liveBenchmark : localBenchmark;

  React.useEffect(() => {
    if (!isLiveBackend) return;
    void fetchAnalyticsBundle({
      condition: crossFilter.condition,
      cityState: crossFilter.cityState,
      hospitalLabel: crossFilter.hospitalLabel,
      floodZone: crossFilter.floodZone,
      coveragePct: crossFilter.coveragePct,
      search: searchText.trim() || undefined,
      sortBy: sorting[0]?.id ?? 'id',
      sortDir: sorting[0]?.desc ? 'desc' : 'asc',
      limit: 500,
    });
  }, [isLiveBackend, evalGeneration, crossFilter, searchText, sorting, fetchAnalyticsBundle]);

  // Reflect live Hindmata / flood store state into monsoon filter badge & records
  const floodedNames = useMemo(
    () => new Set(floodSpots.filter((f) => f.flooded).map((f) => f.name.split(' ')[0])),
    [floodSpots],
  );

  const enrichedRecords = useMemo(() => {
    return benchmark.records.map((r) => {
      const hasFloodPenalty = isRaining && (r.cityState === 'monsoon' || floodedNames.has(r.floodZone));
      const floodAddon = hasFloodPenalty && r.floodZone === 'Hindmata' ? 4.5 : 0;
      return {
        ...r,
        auraTimeMin: Number((r.auraTimeMin + floodAddon).toFixed(1)),
      };
    });
  }, [benchmark.records, isRaining, floodedNames]);

  const localFilteredRecords = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return enrichedRecords.filter((r) => {
      if (crossFilter.condition && r.condition !== crossFilter.condition) return false;
      if (crossFilter.cityState && r.cityState !== crossFilter.cityState) return false;
      if (crossFilter.hospitalLabel && r.hospitalLabel !== crossFilter.hospitalLabel) return false;
      if (crossFilter.floodZone && !r.floodZone.toLowerCase().includes(crossFilter.floodZone.toLowerCase())) {
        return false;
      }
      if (crossFilter.coveragePct !== null && r.liveFeedCoveragePct !== crossFilter.coveragePct) {
        return false;
      }
      if (q) {
        const hay = `${r.id} ${r.condition} ${r.hospitalLabel} ${r.floodZone} ${r.cityState}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [enrichedRecords, crossFilter, searchText]);
  const filteredRecords = isLiveBackend && liveCasesGrid ? liveCasesGrid.records : localFilteredRecords;

  const toggleFilter = <K extends keyof AnalyticsCrossFilter>(key: K, val: AnalyticsCrossFilter[K]) => {
    setCrossFilter((prev) => ({ ...prev, [key]: prev[key] === val ? null : val }));
  };

  const clearAllFilters = () => {
    setCrossFilter({
      condition: null,
      cityState: null,
      hospitalLabel: null,
      floodZone: null,
      coveragePct: null,
    });
    setSearchText('');
  };

  const activeFilterEntries = useMemo(() => {
    if (isLiveBackend && liveCasesGrid?.activeFilters) {
      const af = liveCasesGrid.activeFilters;
      const mapped: [keyof AnalyticsCrossFilter, unknown][] = [];
      if (af.condition) mapped.push(['condition', af.condition]);
      if (af.city_state) mapped.push(['cityState', af.city_state]);
      if (af.hospital_label) mapped.push(['hospitalLabel', af.hospital_label]);
      if (af.flood_zone) mapped.push(['floodZone', af.flood_zone]);
      if (af.coverage_pct !== null && af.coverage_pct !== undefined) mapped.push(['coveragePct', af.coverage_pct]);
      return mapped;
    }
    return (Object.entries(crossFilter) as [keyof AnalyticsCrossFilter, unknown][]).filter(
      ([, v]) => v !== null,
    );
  }, [isLiveBackend, liveCasesGrid, crossFilter]);

  const kpiById = useMemo(() => {
    const m = new Map<string, { value: number; formula: string; source: string; provenance: string; label: string }>();
    if (isLiveBackend && liveKpis) {
      for (const item of liveKpis.kpis) {
        m.set(item.id, item);
      }
    }
    return m;
  }, [isLiveBackend, liveKpis]);

  // 10 KPI metrics computed strictly from filteredRecords + store
  const kpiStats = useMemo(() => {
    const src = filteredRecords.length ? filteredRecords : enrichedRecords;
    const sortedAura = [...src.map((r) => r.auraTimeMin)].sort((a, b) => a - b);
    const meanAura = Number((src.reduce((s, r) => s + r.auraTimeMin, 0) / src.length).toFixed(1));
    const p90Aura = sortedAura[Math.min(sortedAura.length - 1, Math.floor((sortedAura.length - 1) * 0.9))] ?? 0;
    const redirectPct = Number(((src.filter((r) => r.redirectedAura).length / src.length) * 100).toFixed(1));
    const conflictsPrevented = src.filter((r) => r.conflictPrevented).length;
    const avgLead = Number((src.reduce((s, r) => s + r.preAlertLeadMin, 0) / src.length).toFixed(1));
    const meanConf = Math.round(src.reduce((s, r) => s + r.confidencePct, 0) / src.length);
    const liveFeedPct = Math.round((hospitals.filter((h) => h.feedStatus === 'live').length / hospitals.length) * 100);
    const floodReroutes = src.filter((r) => r.cityState === 'monsoon' || floodedNames.has(r.floodZone)).length;
    const sortedResp = [...src.map((r) => r.handshakeResponseSec)].sort((a, b) => a - b);
    const medianResp = sortedResp[Math.floor(sortedResp.length / 2)] ?? 54;
    const backupActivations = src.filter((r) => r.backupActivated).length;

    return {
      meanAura,
      p90Aura,
      redirectPct,
      conflictsPrevented,
      avgLead,
      meanConf,
      liveFeedPct,
      floodReroutes,
      medianResp,
      backupActivations,
    };
  }, [filteredRecords, enrichedRecords, hospitals, floodedNames]);

  const insights = useMemo(() => generateInsights(filteredRecords), [filteredRecords]);

  // TanStack Table Columns with Conditional Formatting
  const columns = useMemo<ColumnDef<SyntheticCaseRecord>[]>(
    () => [
      {
        accessorKey: 'id',
        header: 'Case ID',
        cell: ({ getValue }) => <span className="font-mono font-semibold text-pulse">{getValue<string>()}</span>,
      },
      {
        accessorKey: 'condition',
        header: 'Condition',
        cell: ({ getValue }) => <span className="uppercase font-mono text-[11px]">{getValue<string>()}</span>,
      },
      {
        accessorKey: 'cityState',
        header: 'City State',
      },
      {
        accessorKey: 'hospitalLabel',
        header: 'Assigned',
      },
      {
        accessorKey: 'etaMin',
        header: 'ETA (Data Bar)',
        cell: ({ getValue }) => {
          const val = getValue<number>();
          const pct = Math.min(100, Math.round((val / 55) * 100));
          return (
            <div className="flex items-center gap-2 min-w-[105px]">
              <div className="flex-1 h-2 rounded bg-elevated border border-[var(--border-subtle)] overflow-hidden">
                <div className="h-full bg-pulse" style={{ width: `${pct}%` }} />
              </div>
              <span className="font-mono text-[11px] tabular-nums w-10 text-right">{val}m</span>
            </div>
          );
        },
      },
      {
        accessorKey: 'readinessScore',
        header: 'Readiness (Scale)',
        cell: ({ getValue }) => {
          const score = getValue<number>();
          const bg =
            score >= 80
              ? 'bg-go/20 text-go border-go/40'
              : score >= 55
                ? 'bg-warn/20 text-warn border-warn/40'
                : 'bg-emergency/20 text-emergency border-emergency/40';
          return (
            <span className={`px-2 py-0.5 rounded border font-mono text-[11px] font-bold tabular-nums ${bg}`}>
              {score}/100
            </span>
          );
        },
      },
      {
        accessorKey: 'confidencePct',
        header: 'Confidence',
        cell: ({ getValue }) => {
          const c = getValue<number>();
          const icon = c >= 60 ? '🟢' : c >= 25 ? '🟡' : '🔴';
          return (
            <span className="font-mono text-[11px] tabular-nums">
              {icon} {c}%
            </span>
          );
        },
      },
      {
        accessorKey: 'dataAgeMin',
        header: 'Decay Spark',
        cell: ({ getValue }) => {
          const age = getValue<number>();
          // Mini decay sparkline visualizing exp(-t/30) up to current age
          return (
            <div className="flex items-center gap-1.5">
              <svg width="38" height="14" viewBox="0 0 38 14" aria-hidden="true">
                <polyline
                  fill="none"
                  stroke={age > 25 ? 'var(--warn)' : 'var(--go)'}
                  strokeWidth="1.6"
                  points={`0,2 12,${Math.min(13, 3 + age * 0.15)} 24,${Math.min(13, 5 + age * 0.22)} 38,${Math.min(13, 6 + age * 0.28)}`}
                />
              </svg>
              <span className="font-mono text-[10px] text-muted tabular-nums">{age}m</span>
            </div>
          );
        },
      },
      {
        accessorKey: 'auraTimeMin',
        header: 'AURA Total (m)',
        cell: ({ getValue }) => (
          <span className="font-mono font-bold text-go tabular-nums">{getValue<number>().toFixed(1)}m</span>
        ),
      },
      {
        accessorKey: 'nearestTimeMin',
        header: 'Nearest Total (m)',
        cell: ({ getValue }) => (
          <span className="font-mono text-muted tabular-nums">{getValue<number>().toFixed(1)}m</span>
        ),
      },
    ],
    [],
  );

  const table = useReactTable({
    data: filteredRecords,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });

  const parentRef = useRef<HTMLDivElement>(null);
  const { rows } = table.getRowModel();
  const rowVirtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 38,
    overscan: 8,
  });

  const selectedRecords = useMemo(() => {
    if (selectedRowIds.length === 0) return filteredRecords.slice(0, 1);
    return filteredRecords.filter((r) => selectedRowIds.includes(r.id));
  }, [filteredRecords, selectedRowIds]);

  const statusBarStats = useMemo(() => {
    if (isLiveBackend && liveCasesGrid?.summaryStats && selectedRowIds.length === 0) {
      const st = liveCasesGrid.summaryStats;
      return {
        count: st.count,
        sum: st.aura_sum_min,
        avg: st.aura_avg_min,
        min: st.aura_min,
        max: st.aura_max,
      };
    }
    const nums = selectedRecords.map((r) => r.auraTimeMin);
    if (nums.length === 0) return { count: 0, sum: 0, avg: 0, min: 0, max: 0 };
    const sum = nums.reduce((a, b) => a + b, 0);
    return {
      count: nums.length,
      sum: Number(sum.toFixed(1)),
      avg: Number((sum / nums.length).toFixed(1)),
      min: Math.min(...nums),
      max: Math.max(...nums),
    };
  }, [isLiveBackend, liveCasesGrid, selectedRowIds.length, selectedRecords]);

  const handleRowClick = (rec: SyntheticCaseRecord, rowIdx: number, shift: boolean) => {
    setSelectedRowIds((prev) =>
      shift ? (prev.includes(rec.id) ? prev.filter((x) => x !== rec.id) : [...prev, rec.id]) : [rec.id],
    );
    setActiveFormula({
      cellRef: `I${rowIdx + 2}`,
      formula: `=ETA(${rec.etaMin}) + (1 - ${(rec.readinessScore / 100).toFixed(2)}) * Detour(${rec.detourMin}) + Door(${rec.doorToTreatMin})`,
      valuePreview: `${rec.auraTimeMin.toFixed(1)} min`,
    });
  };

  const exportCsv = () => {
    const header = 'id,condition,cityState,hospital,floodZone,etaMin,readinessScore,confidencePct,auraTimeMin,nearestTimeMin\n';
    const body = filteredRecords
      .map(
        (r) =>
          `${r.id},${r.condition},${r.cityState},${r.hospitalLabel},${r.floodZone},${r.etaMin},${r.readinessScore},${r.confidencePct},${r.auraTimeMin},${r.nearestTimeMin}`,
      )
      .join('\n');
    const blob = new Blob([header + body], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `aura-analytics-sim-${Date.now()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="p-3 sm:p-4 max-w-[1600px] w-full mx-auto space-y-3">
      {/* Excel-Grade Ribbon Toolbar */}
      <div className="glass-card rounded-2xl overflow-hidden">
        <div className="px-3 pt-2 border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2 bg-elevated/60">
          <div className="flex items-center gap-1">
            <span className="font-display font-bold text-xs text-pulse px-2">AURA BI</span>
            {(['Home', 'Insert', 'Data', 'View'] as RibbonTab[]).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setRibbonTab(tab)}
                className={`px-3 py-1.5 rounded-t-lg text-xs font-semibold transition-colors ${
                  ribbonTab === tab
                    ? 'bg-surface text-pulse border-t border-x border-pulse/40'
                    : 'text-muted hover:text-text'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2 pb-1.5 text-[11px] font-mono text-muted">
            <span>Seed #{assumptions.seed}</span>
            <SimChip />
          </div>
        </div>

        <div className="px-3 py-2 flex flex-wrap items-center gap-2 text-xs">
          {ribbonTab === 'Home' && (
            <>
              <button
                type="button"
                onClick={exportCsv}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-elevated hover:bg-pulse/15 border border-[var(--border-subtle)] font-medium"
              >
                <Download className="w-3.5 h-3.5 text-pulse" />
                <span>Export CSV</span>
              </button>
              <button
                type="button"
                onClick={() => triggerChaos('hindmata_flooded')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-flood/15 hover:bg-flood/25 border border-flood/40 text-flood font-medium"
              >
                <span>🌊 Simulate Hindmata Flood</span>
              </button>
            </>
          )}

          {ribbonTab === 'Insert' && (
            <button
              type="button"
              onClick={() => setSheetTab('Benchmark')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-pulse/15 border border-pulse/40 text-pulse font-medium"
            >
              <span>📊 Open Benchmark Policy Sheet</span>
            </button>
          )}

          {ribbonTab === 'Data' && (
            <>
              <button
                type="button"
                onClick={() => setSorting([{ id: 'auraTimeMin', desc: false }])}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-elevated hover:bg-pulse/15 border border-[var(--border-subtle)] font-medium"
              >
                <span>Sort Fastest AURA Time</span>
              </button>
              <button
                type="button"
                onClick={clearAllFilters}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-elevated hover:bg-pulse/15 border border-[var(--border-subtle)] font-medium"
              >
                <span>Clear All Slicers</span>
              </button>
            </>
          )}

          {ribbonTab === 'View' && (
            <button
              type="button"
              onClick={toggleSimpleMode}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-twin/15 border border-twin/40 text-twin font-medium"
            >
              <span>Mode: {simpleMode ? 'Simple' : 'Pro'} (toggle)</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowCharts((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border font-medium ${
              showCharts ? 'bg-pulse/15 border-pulse/40 text-pulse' : 'bg-elevated border-[var(--border-subtle)]'
            }`}
          >
            <TableIcon className="w-3.5 h-3.5" />
            <span>{showCharts ? 'Charts + Grid' : 'Grid Only'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              clearAllFilters();
              resetScenario();
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-elevated hover:bg-surface border border-[var(--border-subtle)] text-muted hover:text-text ml-auto"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset</span>
          </button>
        </div>
      </div>

      {/* Formula Bar (fx) */}
      <FormulaBar
        cellRef={activeFormula.cellRef}
        formula={activeFormula.formula}
        valuePreview={activeFormula.valuePreview}
      />

      {/* 10 KPI Cards Row */}
      <section aria-label="Analytics KPIs" className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
        <KpiCard
          title="Mean Time-to-Treat"
          value={kpiById.get('mean_time_to_treatment')?.value ?? kpiStats.meanAura}
          unit="m"
          formula={kpiById.get('mean_time_to_treatment')?.formula ?? 'AVG(auraTimeMin)'}
          sourceLabel={kpiById.get('mean_time_to_treatment')?.source}
          sim={kpiById.get('mean_time_to_treatment')?.provenance !== 'real'}
          flashKey={lastUpdatedAt}
        />
        <KpiCard
          title="P90 Time-to-Treat"
          value={kpiById.get('p90_time_to_treatment')?.value ?? kpiStats.p90Aura}
          unit="m"
          formula={kpiById.get('p90_time_to_treatment')?.formula ?? 'PERCENTILE.INC(0.90)'}
          sourceLabel={kpiById.get('p90_time_to_treatment')?.source}
          sim={kpiById.get('p90_time_to_treatment')?.provenance !== 'real'}
          flashKey={lastUpdatedAt}
        />
        <KpiCard
          title="Cases Redirected"
          value={kpiById.get('cases_redirected_pct')?.value ?? kpiStats.redirectPct}
          unit="%"
          formula={kpiById.get('cases_redirected_pct')?.formula ?? 'COUNTIF(redirected)/N'}
          sourceLabel={kpiById.get('cases_redirected_pct')?.source}
          deltaGood={(kpiById.get('cases_redirected_pct')?.value ?? kpiStats.redirectPct) < 15}
          sim={kpiById.get('cases_redirected_pct')?.provenance !== 'real'}
          flashKey={lastUpdatedAt}
        />
        <KpiCard
          title="Conflicts Prevented"
          value={kpiById.get('bed_conflicts_prevented')?.value ?? kpiStats.conflictsPrevented}
          formula={kpiById.get('bed_conflicts_prevented')?.formula ?? 'COUNTIF(softHoldSaved)'}
          sourceLabel={kpiById.get('bed_conflicts_prevented')?.source}
          sim={kpiById.get('bed_conflicts_prevented')?.provenance !== 'real'}
          flashKey={lastUpdatedAt}
        />
        <KpiCard
          title="Avg Pre-Alert Lead"
          value={kpiById.get('avg_pre_alert_lead_min')?.value ?? kpiStats.avgLead}
          unit="m"
          formula={kpiById.get('avg_pre_alert_lead_min')?.formula ?? 'AVG(preAlertLeadMin)'}
          sourceLabel={kpiById.get('avg_pre_alert_lead_min')?.source}
          sim={kpiById.get('avg_pre_alert_lead_min')?.provenance !== 'real'}
          flashKey={lastUpdatedAt}
        />
        <KpiCard
          title="Mean Confidence"
          value={kpiById.get('mean_data_confidence')?.value ?? kpiStats.meanConf}
          unit="%"
          formula={kpiById.get('mean_data_confidence')?.formula ?? 'AVG(r*exp(-age/τ))'}
          sourceLabel={kpiById.get('mean_data_confidence')?.source}
          sim={kpiById.get('mean_data_confidence')?.provenance !== 'real'}
          flashKey={lastUpdatedAt}
        />
        <KpiCard
          title="Live-Feed Coverage"
          value={kpiById.get('live_feed_coverage_pct')?.value ?? kpiStats.liveFeedPct}
          unit="%"
          formula={kpiById.get('live_feed_coverage_pct')?.formula ?? 'LiveHospitals/Total'}
          sourceLabel={kpiById.get('live_feed_coverage_pct')?.source}
          sim={kpiById.get('live_feed_coverage_pct')?.provenance !== 'real'}
          flashKey={lastUpdatedAt}
        />
        <KpiCard
          title="Flood Reroutes"
          value={kpiById.get('flood_affected_reroutes')?.value ?? kpiStats.floodReroutes}
          formula={kpiById.get('flood_affected_reroutes')?.formula ?? 'COUNTIF(monsoon|flood)'}
          sourceLabel={kpiById.get('flood_affected_reroutes')?.source}
          deltaGood={(kpiById.get('flood_affected_reroutes')?.value ?? kpiStats.floodReroutes) === 0}
          sim={kpiById.get('flood_affected_reroutes')?.provenance !== 'real'}
          flashKey={lastUpdatedAt}
        />
        <KpiCard
          title="Handshake Median"
          value={kpiById.get('handshake_median_s')?.value ?? kpiStats.medianResp}
          unit="s"
          formula={kpiById.get('handshake_median_s')?.formula ?? 'MEDIAN(responseSec)'}
          sourceLabel={kpiById.get('handshake_median_s')?.source}
          sim={kpiById.get('handshake_median_s')?.provenance !== 'real'}
          flashKey={lastUpdatedAt}
        />
        <KpiCard
          title="Backup Activations"
          value={kpiById.get('twin_lock_backup_activations')?.value ?? kpiStats.backupActivations}
          formula={kpiById.get('twin_lock_backup_activations')?.formula ?? 'COUNTIF(twinLockUsed)'}
          sourceLabel={kpiById.get('twin_lock_backup_activations')?.source}
          sim={kpiById.get('twin_lock_backup_activations')?.provenance !== 'real'}
          flashKey={lastUpdatedAt}
        />
      </section>

      {/* Excel Slicers + Active Cross-Filter Chips + BI Insights */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-3">
        <div className="xl:col-span-8 glass-card rounded-2xl p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-text flex items-center gap-1.5">
              <Filter className="w-3.5 h-3.5 text-pulse" />
              <span>Excel Slicers &amp; Power BI Cross-Filters</span>
            </span>
            <div className="relative w-56">
              <Search className="w-3.5 h-3.5 text-muted absolute left-2.5 top-2" />
              <input
                type="text"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder="Search case, hospital, flood..."
                className="w-full pl-8 pr-2.5 py-1 rounded-lg bg-elevated border border-[var(--border-subtle)] text-xs text-text focus:outline-none focus:border-pulse"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-3 text-[11px]">
            <div className="flex items-center gap-1 flex-wrap">
              <span className="text-muted font-mono mr-1">Condition:</span>
              {(['cardiac', 'stroke', 'trauma', 'obstetric', 'breathing'] as ConditionType[]).map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => toggleFilter('condition', c)}
                  className={`px-2 py-0.5 rounded-md border uppercase font-mono text-[10px] ${
                    crossFilter.condition === c
                      ? 'bg-pulse text-black border-pulse font-bold'
                      : 'bg-elevated border-[var(--border-subtle)] text-muted hover:text-text'
                  }`}
                >
                  {c}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1 flex-wrap">
              <span className="text-muted font-mono mr-1">Weather:</span>
              {(['off-peak', 'rush', 'monsoon'] as CityState[]).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => toggleFilter('cityState', st)}
                  className={`px-2 py-0.5 rounded-md border font-mono text-[10px] ${
                    crossFilter.cityState === st
                      ? 'bg-flood text-white border-flood font-bold'
                      : 'bg-elevated border-[var(--border-subtle)] text-muted hover:text-text'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1 flex-wrap">
              <span className="text-muted font-mono mr-1">Feed %:</span>
              {([0, 30, 70] as const).map((cov) => (
                <button
                  key={cov}
                  type="button"
                  onClick={() => toggleFilter('coveragePct', cov)}
                  className={`px-2 py-0.5 rounded-md border font-mono text-[10px] ${
                    crossFilter.coveragePct === cov
                      ? 'bg-twin text-black border-twin font-bold'
                      : 'bg-elevated border-[var(--border-subtle)] text-muted hover:text-text'
                  }`}
                >
                  {cov}%
                </button>
              ))}
            </div>
          </div>

          {/* Active Cross-Filter Chips */}
          {activeFilterEntries.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-[var(--border-subtle)] text-[11px]">
              <span className="text-muted">Active filters:</span>
              {activeFilterEntries.map(([key, val]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => toggleFilter(key, null)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-pulse/15 text-pulse border border-pulse/40 font-mono text-[10px]"
                >
                  <span>
                    {key}: {String(val)}
                  </span>
                  <X className="w-3 h-3" />
                </button>
              ))}
              <button
                type="button"
                onClick={clearAllFilters}
                className="text-[10px] font-semibold text-emergency hover:underline ml-1"
              >
                Clear all
              </button>
            </div>
          )}
        </div>

        {/* Auto-Generated BI Insights */}
        <div className="xl:col-span-4 glass-card rounded-2xl p-3 space-y-2">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-bold text-text flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-pulse" />
              <span>Generated BI Insights</span>
            </h2>
            <SimChip />
          </div>
          <div className="space-y-1.5 max-h-28 overflow-y-auto pr-1">
            {insights.map((ins) => (
              <div
                key={ins.id}
                className="p-2 rounded-lg bg-elevated/60 border border-[var(--border-subtle)] text-[11px]"
              >
                <div className="font-semibold text-text">{ins.title}</div>
                <div className="text-[10px] text-muted">{ins.body}</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Virtualized Excel-Style Data Grid + Multi-Sheet Views + Status Bar */}
      <section aria-label="Excel-style data grid" className="glass-card rounded-2xl overflow-hidden">
        {sheetTab === 'Cases' && (
          <div ref={parentRef} className="overflow-auto max-h-[340px]">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 z-20 bg-elevated border-b border-[var(--border-subtle)]">
                {/* Excel Column Letters Row */}
                <tr className="text-[10px] font-mono text-muted border-b border-[var(--border-subtle)]">
                  <th className="sticky left-0 z-30 bg-elevated px-2 py-1 border-r border-[var(--border-subtle)] w-10 text-center">
                    #
                  </th>
                  {COL_LETTERS.map((L) => (
                    <th key={L} className="px-2.5 py-1 text-center border-r border-[var(--border-subtle)]">
                      {L}
                    </th>
                  ))}
                </tr>
                {table.getHeaderGroups().map((hg) => (
                  <tr key={hg.id}>
                    <th className="sticky left-0 z-30 bg-elevated px-2 py-2 border-r border-[var(--border-subtle)] text-[10px] font-mono text-muted text-center">
                      Row
                    </th>
                    {hg.headers.map((header) => (
                      <th
                        key={header.id}
                        onClick={header.column.getToggleSortingHandler()}
                        className="px-2.5 py-2 font-semibold text-text whitespace-nowrap cursor-pointer select-none border-r border-[var(--border-subtle)] hover:bg-pulse/10"
                      >
                        {flexRender(header.column.columnDef.header, header.getContext())}
                        {{ asc: ' ▲', desc: ' ▼' }[header.column.getIsSorted() as string] ?? ''}
                      </th>
                    ))}
                  </tr>
                ))}
              </thead>

              <tbody>
                {(() => {
                  const vItems = rowVirtualizer.getVirtualItems();
                  const padTop = vItems.length > 0 ? vItems[0].start : 0;
                  const padBottom =
                    vItems.length > 0 ? rowVirtualizer.getTotalSize() - vItems[vItems.length - 1].end : 0;
                  return (
                    <>
                      {padTop > 0 && (
                        <tr>
                          <td style={{ height: `${padTop}px` }} colSpan={COL_LETTERS.length + 1} />
                        </tr>
                      )}
                      {vItems.map((vRow) => {
                        const row = rows[vRow.index];
                        const rec = row.original;
                        const selected = selectedRowIds.includes(rec.id);
                        return (
                          <tr
                            key={row.id}
                            onClick={(e) => handleRowClick(rec, vRow.index, e.shiftKey || e.ctrlKey || e.metaKey)}
                            className={`cursor-pointer transition-colors border-b border-[var(--border-subtle)] ${
                              selected
                                ? 'bg-pulse/15'
                                : vRow.index % 2 === 0
                                  ? 'bg-surface/40 hover:bg-elevated/60'
                                  : 'bg-elevated/25 hover:bg-elevated/60'
                            }`}
                          >
                            <td className="sticky left-0 z-10 bg-elevated/95 px-2 py-2 border-r border-[var(--border-subtle)] font-mono text-[10px] text-muted text-center">
                              {vRow.index + 2}
                            </td>
                            {row.getVisibleCells().map((cell) => (
                              <td
                                key={cell.id}
                                className="px-2.5 py-1.5 whitespace-nowrap border-r border-[var(--border-subtle)]"
                              >
                                {flexRender(cell.column.columnDef.cell, cell.getContext())}
                              </td>
                            ))}
                          </tr>
                        );
                      })}
                      {padBottom > 0 && (
                        <tr>
                          <td style={{ height: `${padBottom}px` }} colSpan={COL_LETTERS.length + 1} />
                        </tr>
                      )}
                    </>
                  );
                })()}
              </tbody>
            </table>
          </div>
        )}

        {sheetTab === 'Readiness' && (
          <div className="overflow-auto max-h-[340px]">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-elevated border-b border-[var(--border-subtle)]">
                <tr>
                  <th className="px-3 py-2">Hospital</th>
                  <th className="px-3 py-2">Type</th>
                  <th className="px-3 py-2">Feed Status</th>
                  <th className="px-3 py-2">Responsiveness</th>
                  <th className="px-3 py-2">Confirmed</th>
                  <th className="px-3 py-2">Contradicted</th>
                  <th className="px-3 py-2">Cath Lab Cap</th>
                  <th className="px-3 py-2">ICU Cap</th>
                </tr>
              </thead>
              <tbody>
                {hospitals.map((h) => (
                  <tr key={h.id} className="border-b border-[var(--border-subtle)] hover:bg-elevated/50">
                    <td className="px-3 py-2 font-semibold">{h.shortLabel}</td>
                    <td className="px-3 py-2 font-mono">{h.type}</td>
                    <td className="px-3 py-2 font-mono">{h.feedStatus}</td>
                    <td className="px-3 py-2 font-mono">{h.responsiveness}</td>
                    <td className="px-3 py-2 font-mono text-go">{h.reliabilityStats.confirmed}</td>
                    <td className="px-3 py-2 font-mono text-emergency">{h.reliabilityStats.contradicted}</td>
                    <td className="px-3 py-2 font-mono">{h.capacity.cathLab ?? 0}</td>
                    <td className="px-3 py-2 font-mono">{h.capacity.ICU ?? 0}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {sheetTab === 'Holds' && (
          <div className="overflow-auto max-h-[340px]">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-elevated border-b border-[var(--border-subtle)]">
                <tr>
                  <th className="px-3 py-2">Hold ID</th>
                  <th className="px-3 py-2">Case</th>
                  <th className="px-3 py-2">Hospital</th>
                  <th className="px-3 py-2">Resource</th>
                  <th className="px-3 py-2">Window (sim min)</th>
                  <th className="px-3 py-2">Status</th>
                </tr>
              </thead>
              <tbody>
                {holds.map((h) => (
                  <tr key={h.id} className="border-b border-[var(--border-subtle)]">
                    <td className="px-3 py-2 font-mono">{h.id}</td>
                    <td className="px-3 py-2 font-mono">{h.caseId}</td>
                    <td className="px-3 py-2 font-mono">{h.hospitalId}</td>
                    <td className="px-3 py-2 font-mono">{h.resource}</td>
                    <td className="px-3 py-2 font-mono">{h.createdAtMin} → {h.expiresAtMin}m</td>
                    <td className="px-3 py-2 font-mono font-bold">{h.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {sheetTab === 'Benchmark' && (
          <div className="overflow-auto max-h-[340px]">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-elevated border-b border-[var(--border-subtle)]">
                <tr>
                  <th className="px-3 py-2">Policy (SIM)</th>
                  <th className="px-3 py-2">Mean Time-to-Treat</th>
                  <th className="px-3 py-2">P90 Tail</th>
                  <th className="px-3 py-2">Redirect %</th>
                  <th className="px-3 py-2">Bed Conflicts</th>
                </tr>
              </thead>
              <tbody>
                {benchmark.policies.map((p) => (
                  <tr key={p.policy} className="border-b border-[var(--border-subtle)]">
                    <td className="px-3 py-2 font-semibold">{p.label}</td>
                    <td className="px-3 py-2 font-mono">{p.meanTimeMin} min</td>
                    <td className="px-3 py-2 font-mono">{p.p90TimeMin} min</td>
                    <td className="px-3 py-2 font-mono">{p.redirectSharePct}%</td>
                    <td className="px-3 py-2 font-mono">{p.bedConflicts}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {sheetTab === 'Audit' && (
          <div className="overflow-auto max-h-[340px]">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-elevated border-b border-[var(--border-subtle)]">
                <tr>
                  <th className="px-3 py-2">Sim Time</th>
                  <th className="px-3 py-2">Actor</th>
                  <th className="px-3 py-2">Action</th>
                  <th className="px-3 py-2">Details</th>
                </tr>
              </thead>
              <tbody>
                {auditLog.map((a) => (
                  <tr key={a.id} className="border-b border-[var(--border-subtle)]">
                    <td className="px-3 py-2 font-mono">t+{a.simTimeMin}m</td>
                    <td className="px-3 py-2 font-mono">{a.actor}</td>
                    <td className="px-3 py-2 font-mono text-pulse">{a.action}</td>
                    <td className="px-3 py-2 text-muted">{a.details}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Sheet Tabs + Excel Status Bar */}
        <div className="px-3 py-2 bg-elevated/90 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex items-center gap-1 overflow-x-auto">
            {(['Readiness', 'Cases', 'Holds', 'Benchmark', 'Audit'] as SheetTab[]).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setSheetTab(tab)}
                className={`px-2.5 py-1 rounded-md font-mono text-[11px] transition-colors ${
                  sheetTab === tab
                    ? 'bg-surface text-pulse font-bold border border-pulse/40'
                    : 'text-muted hover:text-text'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-muted tabular-nums">
            <span>ROWS: {filteredRecords.length}</span>
            <span>SELECTED: {statusBarStats.count}</span>
            <span>SUM: {statusBarStats.sum}m</span>
            <span>AVG: {statusBarStats.avg}m</span>
            <span>MIN: {statusBarStats.min}m</span>
            <span>MAX: {statusBarStats.max}m</span>
          </div>
        </div>
      </section>

      {/* All 18 BI Charts Catalogue */}
      {showCharts && (
        <section aria-label="18 BI Analytics Visualizations">
          <ChartCatalogue
            benchmark={benchmark}
            filteredRecords={filteredRecords}
            selectedRecord={selectedRecords[0] ?? null}
            hospitals={hospitals}
            holds={holds}
            floodSpots={floodSpots}
            auditLog={auditLog}
            simTimeMin={simTimeMin}
            crossFilter={crossFilter}
            liveCharts={liveCharts}
            onToggleFilter={toggleFilter}
          />
        </section>
      )}
    </div>
  );
};
