import React, { useState } from 'react';
import { BookOpen, Globe, Layers, Users } from 'lucide-react';
import { CITY_PACKS } from '../../data/cityPacks';
import { CITED_PAPERS, LITERATURE_GAP_TABLE } from '../../data/literature';
import { SimChip } from '../../components/ui/SimChip';

const SDGS = [
  { num: 3, title: 'Good Health & Well-Being (Primary)', desc: 'Reduces expected time-to-treatment and inter-hospital bounce in simulation by routing to ready facilities.' },
  { num: 9, title: 'Industry, Innovation & Infrastructure', desc: 'Connects fragmented EMS fleets and hospitals through lightweight pre-alert and confidence twin APIs.' },
  { num: 11, title: 'Sustainable Cities & Communities', desc: 'Incorporates urban flood-risk hotspots into monsoon emergency logistics.' },
  { num: 17, title: 'Partnerships for the Goals', desc: 'Shared operational coordination across public 108 MEMS, trust/private hospitals, and traffic desks.' },
];

export const ImpactPage: React.FC = () => {
  const [selectedCityId, setSelectedCityId] = useState<'mumbai' | 'thane' | 'pune' | 'bengaluru'>('mumbai');
  const activeCity = CITY_PACKS.find((c) => c.id === selectedCityId) ?? CITY_PACKS[0];

  return (
    <div className="p-4 sm:p-6 max-w-6xl w-full mx-auto space-y-5">
      {/* SDGs */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h1 className="font-display text-xl font-bold text-text">Impact, Scalability &amp; Literature Positioning</h1>
          <SimChip />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {SDGS.map((s) => (
            <div key={s.num} className="glass-card rounded-2xl p-4 space-y-1.5">
              <div className="font-mono text-xs font-bold text-pulse">SDG {s.num}</div>
              <div className="font-display text-sm font-bold text-text">{s.title}</div>
              <p className="text-xs text-muted leading-relaxed">{s.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* City-Pack Switcher */}
      <section className="glass-luminous rounded-2xl p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-base font-bold flex items-center gap-2">
            <Globe className="w-4 h-4 text-pulse" />
            <span>City-Pack Config Switcher (ABDM HFR Ready)</span>
          </h2>
          <span className="text-[11px] font-mono text-twin">Engine unchanged · Configuration swapped</span>
        </div>

        <div className="flex flex-wrap gap-2">
          {CITY_PACKS.map((cp) => (
            <button
              key={cp.id}
              type="button"
              onClick={() => setSelectedCityId(cp.id)}
              className={`px-3 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                selectedCityId === cp.id
                  ? 'bg-pulse text-black border-pulse'
                  : 'bg-elevated border-[var(--border-subtle)] text-muted hover:text-text'
              }`}
            >
              {cp.name} ({cp.status === 'active' ? 'Active' : 'Config-only demo'})
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs pt-1">
          <div className="p-3 rounded-xl bg-elevated/70 border border-[var(--border-subtle)]">
            <div className="text-muted">Status</div>
            <div className="font-mono font-bold text-text mt-0.5 uppercase">{activeCity.status}</div>
          </div>
          <div className="p-3 rounded-xl bg-elevated/70 border border-[var(--border-subtle)]">
            <div className="text-muted">Configured Hospitals</div>
            <div className="font-mono font-bold text-pulse mt-0.5">{activeCity.hospitalsCount} (ABDM HFR)</div>
          </div>
          <div className="p-3 rounded-xl bg-elevated/70 border border-[var(--border-subtle)]">
            <div className="text-muted">Flood Drainage Zones</div>
            <div className="font-mono font-bold text-flood mt-0.5">{activeCity.chronicFloodZonesCount}</div>
          </div>
          <div className="p-3 rounded-xl bg-elevated/70 border border-[var(--border-subtle)]">
            <div className="text-muted">Rush Avg Speed</div>
            <div className="font-mono font-bold text-warn mt-0.5">{activeCity.rushHourAvgKmh} km/h</div>
          </div>
        </div>
        <p className="text-xs text-muted">{activeCity.notes}</p>
      </section>

      {/* Stakeholder Value Map */}
      <section className="glass-card rounded-2xl p-5 space-y-3">
        <h2 className="font-display text-base font-bold flex items-center gap-2">
          <Users className="w-4 h-4 text-go" />
          <span>Stakeholder Value Map &amp; Rollout Plan (Illustrative, to be validated)</span>
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
          {[
            ['🚑 Ambulance Crew', 'Clear 1-tap destination + confirmed backup + offline tunnel safety.'],
            ['🧑‍💼 Dispatchers', 'Live Explain panel + soft-hold conflict detection + override control.'],
            ['🏥 Hospitals', 'Structured pre-alert countdowns + earlier CT/cath prep + no blind walk-ins.'],
            ['👨‍👩‍👧 Families', 'Calm destination & ETA link with zero sensitive clinical disclosure.'],
            ['🏛️ BMC / Public Health', 'Unified view across municipal & private/trust capacity gaps.'],
            ['🚦 Mumbai Traffic Police', 'Structured advisory green-corridor requests (signal authority remains with police).'],
          ].map(([title, body]) => (
            <div key={title} className="p-3 rounded-xl bg-elevated/60 border border-[var(--border-subtle)]">
              <div className="font-bold text-text">{title}</div>
              <div className="text-muted mt-1">{body}</div>
            </div>
          ))}
        </div>
      </section>

      {/* Literature Gap Table + 9 Cited Papers */}
      <section className="glass-card rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-base font-bold flex items-center gap-2">
            <Layers className="w-4 h-4 text-twin" />
            <span>Literature Gap Comparison</span>
          </h2>
          <span className="text-[11px] font-mono text-muted">
            To our knowledge, not addressed together in the literature we reviewed
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] text-muted">
                <th className="py-2 px-3">Capability</th>
                <th className="py-2 px-3">Already Done by Others</th>
                <th className="py-2 px-3">Gap AURA Addresses</th>
              </tr>
            </thead>
            <tbody>
              {LITERATURE_GAP_TABLE.map((row) => (
                <tr key={row.capability} className="border-b border-[var(--border-subtle)]">
                  <td className="py-2 px-3 font-semibold text-text">{row.capability}</td>
                  <td className="py-2 px-3 text-muted">{row.doneByOthers}</td>
                  <td className="py-2 px-3 text-pulse">{row.gapAuraAddresses}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="pt-2 space-y-2">
          <h3 className="text-xs font-bold text-text flex items-center gap-1.5">
            <BookOpen className="w-4 h-4 text-pulse" />
            <span>Reviewed Literature (9 Papers)</span>
          </h3>
          <ol className="space-y-1 text-[11px] text-muted list-decimal pl-5">
            {CITED_PAPERS.map((p) => (
              <li key={p.id}>
                <span className="text-text">{p.citation}</span>
                {p.note && <span className="block text-[10px] text-warn">{p.note}</span>}
              </li>
            ))}
          </ol>
        </div>
      </section>
    </div>
  );
};
