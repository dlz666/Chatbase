import React, { useState } from 'react';
import { ArrowLeftRight, Pin, PinOff, RotateCcw } from 'lucide-react';
import { VisualWidgetData } from '../types/study';

function MagneticMomentInteractive() {
  const [currentI, setCurrentI] = useState(1.6);
  const [areaS, setAreaS] = useState(1.25);
  const [ccw, setCcw] = useState(true); // true => μ points UP; false => μ points DOWN

  const muMag = (currentI * areaS).toFixed(2);
  const rx = 148 + (areaS - 1) * 38;
  const ry = 42 + (areaS - 1) * 11;
  const arrowLen = Math.min(138, Math.max(54, currentI * areaS * 48));
  const cy = 175;
  const cx = 260;
  const tipY = ccw ? cy - arrowLen : cy + arrowLen;

  return (
    <div className="space-y-3">
      <div className="relative rounded-xl bg-[#0b0b0c] border border-white/[0.08] overflow-hidden select-none">
        <svg
          viewBox="0 0 520 310"
          className="w-full h-auto block"
          role="img"
          aria-label="电流环的磁矩交互示意图"
        >
          {/* Subtle grid backdrop */}
          <defs>
            <radialGradient id="loopFill" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#14b8a6" stopOpacity="0.16" />
              <stop offset="100%" stopColor="#0d9488" stopOpacity="0.04" />
            </radialGradient>
          </defs>

          {/* Dashed magnetic field lines B */}
          {[-132, -82, 86, 134].map((offsetX, idx) => {
            const sign = offsetX < 0 ? -1 : 1;
            const curve = sign * 18;
            const xBase = cx + offsetX * (0.85 + (areaS - 1) * 0.2);
            const yBottom = 258;
            const yTop = 58;
            const pathD = `M ${xBase} ${yBottom} Q ${xBase - curve} ${cy} ${
              xBase + sign * 8
            } ${yTop}`;
            const headX = xBase + sign * 8;
            const headY = ccw ? yTop : yBottom;

            return (
              <g
                key={idx}
                opacity={Math.min(0.95, 0.4 + currentI * 0.22)}
              >
                <path
                  d={pathD}
                  fill="none"
                  stroke="#94a3b8"
                  strokeWidth="1.75"
                  strokeDasharray="6 6"
                />
                {ccw ? (
                  <path
                    d={`M ${headX - 6} ${headY + 11} L ${headX} ${headY - 2} L ${
                      headX + 6
                    } ${headY + 11}`}
                    fill="none"
                    stroke="#94a3b8"
                    strokeWidth="1.75"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                ) : (
                  <path
                    d={`M ${xBase - 6} ${headY - 11} L ${xBase} ${headY + 2} L ${
                      xBase + 6
                    } ${headY - 11}`}
                    fill="none"
                    stroke="#94a3b8"
                    strokeWidth="1.75"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )}
              </g>
            );
          })}

          {/* Current loop shaded plane S */}
          <ellipse
            cx={cx}
            cy={cy}
            rx={rx}
            ry={ry}
            fill="url(#loopFill)"
            stroke="#0d9488"
            strokeWidth="6"
          />

          {/* Current direction arrows on front & back of loop */}
          {ccw ? (
            <>
              {/* Front bottom: moving right */}
              <polygon
                points={`${cx - 22},${cy + ry - 11} ${cx - 4},${cy + ry} ${cx - 22},${
                  cy + ry + 10
                }`}
                fill="#14b8a6"
              />
              {/* Back top: moving left */}
              <polygon
                points={`${cx + 26},${cy - ry - 10} ${cx + 8},${cy - ry} ${cx + 26},${
                  cy - ry + 11
                }`}
                fill="#0f766e"
              />
            </>
          ) : (
            <>
              {/* Front bottom: moving left */}
              <polygon
                points={`${cx + 22},${cy + ry - 11} ${cx + 4},${cy + ry} ${cx + 22},${
                  cy + ry + 10
                }`}
                fill="#14b8a6"
              />
              {/* Back top: moving right */}
              <polygon
                points={`${cx - 26},${cy - ry - 10} ${cx - 8},${cy - ry} ${cx - 26},${
                  cy - ry + 11
                }`}
                fill="#0f766e"
              />
            </>
          )}

          {/* Magnetic moment vector μ = ISn */}
          <circle cx={cx} cy={cy} r="5" fill="#e06c3b" />
          <line
            x1={cx}
            y1={cy}
            x2={cx}
            y2={tipY}
            stroke="#e06c3b"
            strokeWidth="4.5"
            strokeLinecap="round"
          />
          {ccw ? (
            <polygon
              points={`${cx},${tipY - 12} ${cx - 10},${tipY + 7} ${cx + 10},${
                tipY + 7
              }`}
              fill="#e06c3b"
            />
          ) : (
            <polygon
              points={`${cx},${tipY + 12} ${cx - 10},${tipY - 7} ${cx + 10},${
                tipY - 7
              }`}
              fill="#e06c3b"
            />
          )}

          {/* Crisp labels matching ChatGPT visual explanation aesthetic */}
          <text
            x={cx + 18}
            y={ccw ? Math.max(46, tipY + 10) : Math.min(285, tipY + 4)}
            fill="#e06c3b"
            fontSize="21"
            fontWeight="600"
            fontFamily="Inter, sans-serif"
          >
            μ = ISn
          </text>

          <text
            x={cx + 46}
            y={cy + 8}
            fill="#f4f4f5"
            fontSize="20"
            fontWeight="500"
            fontFamily="Inter, sans-serif"
          >
            S
          </text>

          <text
            x={cx - 82}
            y={cy + ry + 34}
            fill="#14b8a6"
            fontSize="18"
            fontWeight="500"
            fontFamily="Inter, PingFang SC, sans-serif"
          >
            电流 I ({ccw ? '逆时针俯视' : '顺时针俯视'})
          </text>
        </svg>

        {/* Bottom inline parameter readout pill */}
        <div className="px-3.5 py-2.5 border-t border-white/[0.07] bg-white/[0.02] flex flex-wrap items-center justify-between gap-2.5 text-xs text-zinc-400">
          <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 font-mono-num">
            <span className="whitespace-nowrap">I = {currentI.toFixed(1)} A</span>
            <span className="whitespace-nowrap">S = {areaS.toFixed(2)} m²</span>
            <span className="text-[#e06c3b] font-medium whitespace-nowrap">
              |μ| = {muMag} A·m² ({ccw ? '+z' : '-z'})
            </span>
          </div>
          <button
            type="button"
            onClick={() => setCcw((v) => !v)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-white/[0.07] hover:bg-white/[0.12] text-zinc-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ArrowLeftRight className="w-3.5 h-3.5" />
            反转电流方向
          </button>
        </div>
      </div>

      {/* Sliders row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 px-1 pt-0.5 text-xs text-[var(--text-secondary)]">
        <label className="flex items-center gap-3">
          <span className="shrink-0 w-16 text-[var(--text-muted)]">电流强度 I</span>
          <input
            type="range"
            min={0.6}
            max={2.4}
            step={0.1}
            value={currentI}
            onChange={(e) => setCurrentI(parseFloat(e.target.value))}
            className="w-full accent-teal-500 cursor-pointer"
          />
        </label>
        <label className="flex items-center gap-3">
          <span className="shrink-0 w-16 text-[var(--text-muted)]">回路面积 S</span>
          <input
            type="range"
            min={0.75}
            max={1.65}
            step={0.05}
            value={areaS}
            onChange={(e) => setAreaS(parseFloat(e.target.value))}
            className="w-full accent-teal-500 cursor-pointer"
          />
        </label>
      </div>
    </div>
  );
}

function TorqueDipoleInteractive() {
  const [thetaDeg, setThetaDeg] = useState(55);
  const rad = (thetaDeg * Math.PI) / 180;
  const torqueNorm = Math.sin(rad);
  const energyNorm = -Math.cos(rad);

  const cx = 175;
  const cy = 128;
  const muLen = 76;
  const mx = cx + muLen * Math.cos(rad - Math.PI / 2 + Math.PI / 2); // B points right (+x)
  const my = cy - muLen * Math.sin(rad);
  const muTipX = cx + muLen * Math.cos(rad);
  const muTipY = cy - muLen * Math.sin(rad);

  // Coil bar perpendicular to μ
  const coilHalf = 46;
  const c1x = cx - coilHalf * Math.sin(rad);
  const c1y = cy - coilHalf * Math.cos(rad);
  const c2x = cx + coilHalf * Math.sin(rad);
  const c2y = cy + coilHalf * Math.cos(rad);

  return (
    <div className="space-y-3">
      <div className="rounded-xl bg-[#0b0b0c] border border-white/[0.08] overflow-hidden select-none">
        <svg viewBox="0 0 520 255" className="w-full h-auto block">
          {/* Uniform B field lines horizontal */}
          {[52, 90, 128, 166, 204].map((y, idx) => (
            <g key={idx} opacity="0.32">
              <line
                x1="28"
                y1={y}
                x2="315"
                y2={y}
                stroke="#60a5fa"
                strokeWidth="1.4"
                strokeDasharray="5 5"
              />
              <polygon points={`318,${y} 309,${y - 4} 309,${y + 4}`} fill="#60a5fa" />
            </g>
          ))}
          <text x="285" y="42" fill="#60a5fa" fontSize="14" fontWeight="600">
            外磁场 B
          </text>

          {/* Tilted coil cross-section */}
          <line
            x1={c1x}
            y1={c1y}
            x2={c2x}
            y2={c2y}
            stroke="#14b8a6"
            strokeWidth="5"
            strokeLinecap="round"
          />
          <circle cx={c1x} cy={c1y} r="5.5" fill="#14b8a6" />
          <circle cx={c2x} cy={c2y} r="5.5" fill="#0f766e" />

          {/* Magnetic moment vector μ */}
          <line
            x1={cx}
            y1={cy}
            x2={muTipX}
            y2={muTipY}
            stroke="#e06c3b"
            strokeWidth="4"
            strokeLinecap="round"
          />
          <circle cx={muTipX} cy={muTipY} r="4.5" fill="#e06c3b" />
          <text
            x={muTipX + 8}
            y={muTipY - 4}
            fill="#e06c3b"
            fontSize="15"
            fontWeight="600"
          >
            μ (θ={thetaDeg}°)
          </text>

          {/* Right side: Potential energy curve U(θ) = -μB cosθ */}
          <line x1="355" y1="128" x2="495" y2="128" stroke="#3f3f46" strokeWidth="1.2" />
          <line x1="355" y1="45" x2="355" y2="210" stroke="#3f3f46" strokeWidth="1.2" />
          <path
            d={Array.from({ length: 37 }, (_, i) => {
              const deg = i * 5;
              const x = 355 + (deg / 180) * 135;
              const y = 128 + Math.cos((deg * Math.PI) / 180) * 64;
              return `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
            }).join(' ')}
            fill="none"
            stroke="#a78bfa"
            strokeWidth="2.2"
          />
          <circle
            cx={355 + (thetaDeg / 180) * 135}
            cy={128 + Math.cos(rad) * 64}
            r="5.5"
            fill="#e06c3b"
          />
          <text x="362" y="38" fill="#a1a1aa" fontSize="12">
            势能 U(θ) = -μB cosθ
          </text>
          <text x="355" y="226" fill="#71717a" fontSize="11">
            0° (稳定)
          </text>
          <text x="452" y="226" fill="#71717a" fontSize="11">
            180° (失稳)
          </text>
          {/* Silence unused mx/my warning */}
          <circle cx={mx} cy={my} r="0" opacity="0" />
        </svg>

        <div className="px-4 py-2 border-t border-white/[0.07] bg-white/[0.02] flex flex-wrap items-center justify-between gap-3 text-xs text-zinc-400 font-mono-num">
          <span>夹角 θ = {thetaDeg}°</span>
          <span>恢复力矩 |τ|/μB = {torqueNorm.toFixed(2)}</span>
          <span className="text-violet-300">磁势能 U/μB = {energyNorm.toFixed(2)}</span>
        </div>
      </div>

      <label className="flex items-center gap-3 px-1 text-xs text-[var(--text-secondary)]">
        <span className="shrink-0 text-[var(--text-muted)]">调节夹角 θ</span>
        <input
          type="range"
          min={0}
          max={180}
          step={1}
          value={thetaDeg}
          onChange={(e) => setThetaDeg(parseInt(e.target.value, 10))}
          className="w-full accent-teal-500 cursor-pointer"
        />
        <button
          type="button"
          onClick={() => setThetaDeg(0)}
          className="shrink-0 px-2 py-0.5 rounded bg-[var(--bg-hover)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
          title="回到稳定平衡态"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>
      </label>
    </div>
  );
}

function EigenTransformInteractive() {
  const [angleDeg, setAngleDeg] = useState(0);
  const k = 0.85; // Shear matrix [1, k; 0, 1]
  const rad = (angleDeg * Math.PI) / 180;
  const vx = Math.cos(rad);
  const vy = Math.sin(rad);
  const avx = vx + k * vy;
  const avy = vy;

  // Cross product |v x Av| measures non-collinearity
  const cross = Math.abs(vx * avy - vy * avx);
  const isEigen = cross < 0.06;

  const cx = 260;
  const cy = 128;
  const scale = 68;

  return (
    <div className="space-y-3">
      <div className="rounded-xl bg-[#0b0b0c] border border-white/[0.08] overflow-hidden select-none">
        <svg viewBox="0 0 520 250" className="w-full h-auto block">
          <line x1="60" y1={cy} x2="460" y2={cy} stroke="#27272a" strokeWidth="1.5" />
          <line x1={cx} y1="20" x2={cx} y2="235" stroke="#27272a" strokeWidth="1.5" />
          <circle
            cx={cx}
            cy={cy}
            r={scale}
            fill="none"
            stroke="#3f3f46"
            strokeDasharray="4 4"
          />

          {/* Eigenspace axis highlight y = 0 */}
          <line
            x1="80"
            y1={cy}
            x2="440"
            y2={cy}
            stroke={isEigen ? '#14b8a6' : '#14b8a6'}
            strokeOpacity={isEigen ? 0.65 : 0.18}
            strokeWidth={isEigen ? 3 : 1.5}
          />

          {/* Input vector v */}
          <line
            x1={cx}
            y1={cy}
            x2={cx + vx * scale}
            y2={cy - vy * scale}
            stroke="#94a3b8"
            strokeWidth="3"
            strokeLinecap="round"
          />
          <circle cx={cx + vx * scale} cy={cy - vy * scale} r="4" fill="#94a3b8" />

          {/* Transformed vector Av */}
          <line
            x1={cx}
            y1={cy}
            x2={cx + avx * scale}
            y2={cy - avy * scale}
            stroke={isEigen ? '#14b8a6' : '#e06c3b'}
            strokeWidth="3.5"
            strokeLinecap="round"
          />
          <circle
            cx={cx + avx * scale}
            cy={cy - avy * scale}
            r="4.5"
            fill={isEigen ? '#14b8a6' : '#e06c3b'}
          />

          <text x="35" y="34" fill="#a1a1aa" fontSize="13" fontFamily="JetBrains Mono, monospace">
            A = [1, 0.85; 0, 1]
          </text>
        </svg>

        <div className="px-4 py-2 border-t border-white/[0.07] bg-white/[0.02] flex items-center justify-between text-xs font-mono-num">
          <span className="text-zinc-400">方向角 φ = {angleDeg}°</span>
          <span className={isEigen ? 'text-teal-400 font-medium' : 'text-zinc-400'}>
            {isEigen ? '命中特征方向 (Av = 1·v 共线)' : `偏离原方向 |v × Av| = ${cross.toFixed(2)}`}
          </span>
        </div>
      </div>

      <label className="flex items-center gap-3 px-1 text-xs text-[var(--text-secondary)]">
        <span className="shrink-0 text-[var(--text-muted)]">旋转向量 v</span>
        <input
          type="range"
          min={0}
          max={360}
          step={2}
          value={angleDeg}
          onChange={(e) => setAngleDeg(parseInt(e.target.value, 10))}
          className="w-full accent-teal-500 cursor-pointer"
        />
      </label>
    </div>
  );
}

export function CapturedSandboxWidget({htmlSource}:{htmlSource:string}) {
  const frame = React.useRef<HTMLIFrameElement>(null);
  const [height,setHeight] = useState(300);
  React.useEffect(()=>{
    function resize(event:MessageEvent) {
      if (event.source!==frame.current?.contentWindow || event.data?.type!=='CHATBASE_WIDGET_HEIGHT') return;
      if (Number.isFinite(event.data.height)) setHeight(Math.max(80,Math.min(1600,event.data.height)));
    }
    window.addEventListener('message',resize);
    return ()=>window.removeEventListener('message',resize);
  },[]);
  const wrappedHtml = `<!doctype html><meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; base-uri 'none'; form-action 'none'">
    <style>body{margin:0}svg{max-width:100%}</style>
    <script>addEventListener('DOMContentLoaded',()=>new ResizeObserver(()=>{
      parent.postMessage({type:'CHATBASE_WIDGET_HEIGHT',height:document.body.scrollHeight},'*')
    }).observe(document.body))</script>` + htmlSource;
  return <iframe ref={frame} title="交互示意图" sandbox="allow-scripts" referrerPolicy="no-referrer"
    className="w-full border-0" height={height} srcDoc={wrappedHtml}/>;
}

export function VisualWidgetCard({
  widget,
  isPinned = false,
  onTogglePin,
  compact = false,
}: {
  widget: VisualWidgetData;
  isPinned?: boolean;
  onTogglePin?: () => void;
  compact?: boolean;
}) {
  return (
    <div className="my-4 rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-panel)] p-4 shadow-sm">
      <div className="flex items-center justify-between gap-3 mb-3">
        <div>
          <div className="text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
            {widget.sourceLabel}
          </div>
          <h4 className="text-[15px] font-semibold text-[var(--text-primary)] mt-0.5">
            {widget.heading}
          </h4>
        </div>

        {onTogglePin && (
          <button
            type="button"
            onClick={onTogglePin}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
              isPinned
                ? 'bg-teal-500/15 text-teal-400 border-teal-500/30'
                : 'bg-[var(--bg-hover)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:text-[var(--text-primary)]'
            }`}
            title={isPinned ? '取消侧栏钉选' : '钉选至右侧伴读，边看图边往下读推导'}
          >
            {isPinned ? (
              <>
                <PinOff className="w-3.5 h-3.5" />
                已钉选
              </>
            ) : (
              <>
                <Pin className="w-3.5 h-3.5" />
                {compact ? '钉选' : '钉选至侧栏'}
              </>
            )}
          </button>
        )}
      </div>

      {widget.kind && <CapturedSandboxWidget htmlSource={widget.source} />}
      {widget.type === 'magnetic-moment-loop' && <MagneticMomentInteractive />}
      {widget.type === 'torque-dipole-field' && <TorqueDipoleInteractive />}
      {widget.type === 'eigen-transform-2d' && <EigenTransformInteractive />}

      <p className="mt-3 text-xs leading-relaxed text-[var(--text-muted)]">
        {widget.caption}
      </p>
    </div>
  );
}
