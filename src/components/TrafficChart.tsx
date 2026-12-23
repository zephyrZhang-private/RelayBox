import { useMemo, useState } from 'react';
import { TrafficSample } from '../types/proxy';

interface TrafficChartProps {
  samples: TrafficSample[];
  mode: 'throughput' | 'latency';
}

export function TrafficChart({ samples, mode }: TrafficChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const width = 760;
  const height = 210;
  const pad = { top: 18, right: 16, bottom: 28, left: 46 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const { maxVal, xFor, yFor, dlPath, dlArea, ulPath, latPath, latArea } = useMemo(() => {
    const safeSamples = samples.length > 1 ? samples : [];
    const maxRaw =
      mode === 'throughput'
        ? Math.max(40, ...safeSamples.map((s) => Math.max(s.downloadMbps, s.uploadMbps)))
        : Math.max(100, ...safeSamples.map((s) => s.e2eLatencyMs));
    const ceilMax = Math.ceil(maxRaw / 20) * 20;

    const getX = (i: number) =>
      pad.left + (safeSamples.length <= 1 ? 0 : (i / (safeSamples.length - 1)) * plotW);
    const getY = (val: number) => pad.top + plotH - (Math.min(val, ceilMax) / ceilMax) * plotH;

    const buildLine = (vals: number[]) =>
      vals.map((v, i) => `${i === 0 ? 'M' : 'L'} ${getX(i).toFixed(1)} ${getY(v).toFixed(1)}`).join(' ');

    const buildArea = (vals: number[]) => {
      if (vals.length === 0) return '';
      const line = buildLine(vals);
      const base = pad.top + plotH;
      return `${line} L ${getX(vals.length - 1).toFixed(1)} ${base} L ${getX(0).toFixed(1)} ${base} Z`;
    };

    return {
      maxVal: ceilMax,
      xFor: getX,
      yFor: getY,
      dlPath: buildLine(safeSamples.map((s) => s.downloadMbps)),
      dlArea: buildArea(safeSamples.map((s) => s.downloadMbps)),
      ulPath: buildLine(safeSamples.map((s) => s.uploadMbps)),
      latPath: buildLine(safeSamples.map((s) => s.e2eLatencyMs)),
      latArea: buildArea(safeSamples.map((s) => s.e2eLatencyMs)),
    };
  }, [samples, mode, plotH, plotW]);

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => Math.round(maxVal * t));
  const activeSample = hoverIdx !== null && samples[hoverIdx] ? samples[hoverIdx] : null;

  return (
    <div className="relative w-full">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-[210px] select-none"
        role="img"
        aria-label={mode === 'throughput' ? '实时上下行吞吐趋势图' : '端到端延迟历史趋势图'}
        onMouseLeave={() => setHoverIdx(null)}
        onMouseMove={(e) => {
          if (samples.length < 2) return;
          const rect = e.currentTarget.getBoundingClientRect();
          const relX = ((e.clientX - rect.left) / rect.width) * width;
          const ratio = Math.max(0, Math.min(1, (relX - pad.left) / plotW));
          setHoverIdx(Math.round(ratio * (samples.length - 1)));
        }}
      >
        <defs>
          <linearGradient id="dlGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#3B82F6" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#3B82F6" stopOpacity="0.01" />
          </linearGradient>
          <linearGradient id="latGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#10B981" stopOpacity="0.26" />
            <stop offset="100%" stopColor="#10B981" stopOpacity="0.01" />
          </linearGradient>
        </defs>

        {/* Horizontal gridlines */}
        {yTicks.map((tick) => {
          const y = yFor(tick);
          return (
            <g key={tick}>
              <line
                x1={pad.left}
                y1={y}
                x2={width - pad.right}
                y2={y}
                stroke="currentColor"
                className="text-slate-200 dark:text-slate-800"
                strokeWidth="1"
              />
              <text
                x={pad.left - 8}
                y={y + 4}
                textAnchor="end"
                className="fill-slate-400 dark:fill-slate-500 font-mono text-[10px]"
              >
                {tick}
              </text>
            </g>
          );
        })}

        {/* X axis start/mid/end labels */}
        {samples.length >= 2 && (
          <>
            <text
              x={pad.left}
              y={height - 8}
              textAnchor="start"
              className="fill-slate-400 dark:fill-slate-500 font-mono text-[10px]"
            >
              {samples[0].timeLabel}
            </text>
            <text
              x={pad.left + plotW / 2}
              y={height - 8}
              textAnchor="middle"
              className="fill-slate-400 dark:fill-slate-500 font-mono text-[10px]"
            >
              {samples[Math.floor(samples.length / 2)].timeLabel}
            </text>
            <text
              x={width - pad.right}
              y={height - 8}
              textAnchor="end"
              className="fill-slate-400 dark:fill-slate-500 font-mono text-[10px]"
            >
              {samples[samples.length - 1].timeLabel}
            </text>
          </>
        )}

        {/* Series paths */}
        {mode === 'throughput' ? (
          <>
            <path d={dlArea} fill="url(#dlGrad)" />
            <path
              d={dlPath}
              fill="none"
              stroke="#3B82F6"
              strokeWidth="2"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            <path
              d={ulPath}
              fill="none"
              stroke="#10B981"
              strokeWidth="1.75"
              strokeDasharray="4 3"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          </>
        ) : (
          <>
            <path d={latArea} fill="url(#latGrad)" />
            <path
              d={latPath}
              fill="none"
              stroke="#10B981"
              strokeWidth="2"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          </>
        )}

        {/* Hover crosshair */}
        {hoverIdx !== null && activeSample && (
          <g>
            <line
              x1={xFor(hoverIdx)}
              y1={pad.top}
              x2={xFor(hoverIdx)}
              y2={pad.top + plotH}
              stroke="currentColor"
              className="text-slate-400 dark:text-slate-500"
              strokeWidth="1"
              strokeDasharray="3 3"
            />
            {mode === 'throughput' ? (
              <>
                <circle cx={xFor(hoverIdx)} cy={yFor(activeSample.downloadMbps)} r="4" fill="#3B82F6" />
                <circle cx={xFor(hoverIdx)} cy={yFor(activeSample.uploadMbps)} r="3.5" fill="#10B981" />
              </>
            ) : (
              <circle cx={xFor(hoverIdx)} cy={yFor(activeSample.e2eLatencyMs)} r="4" fill="#10B981" />
            )}
          </g>
        )}
      </svg>

      {/* Quiet readout strip */}
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
        {mode === 'throughput' ? (
          <div className="flex items-center gap-4">
            <span className="flex items-center gap-1.5">
              <span className="inline-block w-3 h-0.5 bg-blue-500" />
              下行速率 (Mbps)
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block w-3 h-0.5 border-t border-dashed border-emerald-500" />
              上行速率 (Mbps)
            </span>
          </div>
        ) : (
          <div className="flex items-center gap-1.5">
            <span className="inline-block w-3 h-0.5 bg-emerald-500" />
            链式端到端延迟 (ms)
          </div>
        )}

        <div className="font-mono tabular-nums text-slate-700 dark:text-slate-200">
          {activeSample ? (
            mode === 'throughput' ? (
              <>
                {activeSample.timeLabel} · ↓ {activeSample.downloadMbps.toFixed(1)} Mbps · ↑{' '}
                {activeSample.uploadMbps.toFixed(1)} Mbps
              </>
            ) : (
              <>
                {activeSample.timeLabel} · RTT {activeSample.e2eLatencyMs} ms
              </>
            )
          ) : (
            <span>悬停图表查看精确采样点</span>
          )}
        </div>
      </div>
    </div>
  );
}
