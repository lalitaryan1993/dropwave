// The "Game capture" sheet of the phone screen window: picture, quality, sound, OBS / streaming,
// recording and the webcam overlay. Only shows settings; mirror.jsx does the work.
import { X, ScanLine, Crop, Circle, Square, Camera, History, Webcam, Loader2, Maximize, MonitorPlay, Gauge, Volume2, VolumeX, FolderOpen, Keyboard } from 'lucide-react';
import '../electron/capture-core.js';

const C = window.DWCapture;

function Section({ icon: Icon, title, children, right }) {
  return (
    <section className="border-t border-white/[0.07] px-4 py-3.5 first:border-t-0">
      <div className="mb-2.5 flex items-center gap-2">
        <Icon className="h-3.5 w-3.5 text-white/45" />
        <h3 className="flex-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-white/50">{title}</h3>
        {right}
      </div>
      <div className="space-y-2.5">{children}</div>
    </section>
  );
}

export function Seg({ value, options, onChange, small }) {
  return (
    <div className="flex rounded-[10px] bg-white/[0.06] p-[3px]">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button key={String(o.value)} disabled={o.disabled} title={o.title || (o.disabled ? 'This phone can’t do this' : '')} onClick={() => onChange(o.value)}
            className={`flex-1 rounded-[7px] ${small ? 'h-7 text-[11.5px]' : 'h-8 text-[12.5px]'} font-semibold transition disabled:opacity-30 ${on ? 'bg-white text-black shadow-sm' : 'text-white/75 hover:bg-white/[0.07] hover:text-white'}`}>
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export function Toggle({ on, onChange, label, note, disabled, busy }) {
  return (
    <button onClick={() => !disabled && onChange(!on)} disabled={disabled} className="flex w-full items-center gap-3 rounded-lg py-0.5 text-left disabled:opacity-40">
      <span className="min-w-0 flex-1">
        <span className="block text-[13px] text-white/90">{label}</span>
        {note && <span className="mt-0.5 block text-[11.5px] leading-snug text-white/45">{note}</span>}
      </span>
      {busy ? <Loader2 className="h-4 w-4 animate-spin text-white/60" /> : (
        <span className={`relative h-[22px] w-[38px] shrink-0 rounded-full transition ${on ? 'bg-[#3ddc97]' : 'bg-white/15'}`}>
          <span className={`absolute top-[3px] h-4 w-4 rounded-full bg-white shadow transition-all ${on ? 'left-[19px]' : 'left-[3px]'}`} />
        </span>
      )}
    </button>
  );
}

function Slider({ label, value, min, max, step, onChange, fmt }) {
  return (
    <label className="flex items-center gap-3 text-[12px] text-white/70">
      <span className="w-14 shrink-0">{label}</span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="dw-range min-w-0 flex-1" />
      <span className="w-11 shrink-0 text-right tabular text-white/55">{fmt ? fmt(value) : value}</span>
    </label>
  );
}

const pct = (v) => `${Math.round(v * 100)}%`;
const mbps = (bps) => `${(bps / 1e6).toFixed(bps < 1e7 ? 1 : 0)} Mbps`;

export function CapturePanel(p) {
  const { pic, setPic, q, setQ, info, vol, setVol, muted, setMuted, hasSound, cap, setCapMode, capMode, onTop, setOnTop, hud, setHud, vcam, toggleVcam, rec, recTime, toggleRec, replaySecs, setReplaySecs, saveReplay, replayHeld, shot, pip, setPip, cams, winSize, name, detectBars, onClose, lastFile, phoneSize } = p;
  const fpsList = C.fpsChoices(info?.maxFps);
  const est = phoneSize ? C.streamSize(phoneSize.nativeW || phoneSize.w, phoneSize.nativeH || phoneSize.h, q.res) : null;
  const crop = pic.crop || { l: 0, t: 0, r: 0, b: 0 };
  const setCrop = (k, v) => setPic({ ...pic, autoCrop: false, crop: { ...crop, [k]: v } });
  const cropped = crop.l || crop.r || crop.t || crop.b || (pic.zoom || 1) > 1;

  return (
    <aside className="no-drag absolute bottom-0 right-0 top-0 z-30 flex w-[320px] max-w-full flex-col border-l border-white/[0.08] bg-[#0b0d14]/[0.97] text-white shadow-[-24px_0_48px_rgba(0,0,0,0.45)] backdrop-blur-xl" onKeyDown={(e) => e.stopPropagation()}>
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-white/[0.07] pl-4 pr-2">
        <MonitorPlay className="h-4 w-4 text-[#3ddc97]" />
        <div className="min-w-0 flex-1">
          <div className="font-display text-[14px] font-semibold leading-tight">Game capture</div>
          <div className="truncate text-[11px] text-white/45">Like a capture card, over your Wi-Fi</div>
        </div>
        <button title="Close (Ctrl+G)" onClick={onClose} className="grid h-8 w-8 place-items-center rounded-lg text-white/60 hover:bg-white/10 hover:text-white"><X className="h-4 w-4" /></button>
      </div>
      <div className="dw-scroll min-h-0 flex-1 overflow-y-auto pb-6">
        <Section icon={Maximize} title="Picture">
          <Seg value={pic.fit} onChange={(fit) => setPic({ ...pic, fit })} options={[
            { value: 'fit', label: 'Fit', title: 'The whole picture, bars where the shapes differ' },
            { value: 'fill', label: 'Fill', title: 'No bars: the edges that don’t fit are cut' },
            { value: 'stretch', label: 'Stretch', title: 'No bars: the picture is stretched to the window' },
          ]} />
          <Toggle on={!!pic.autoCrop} onChange={(v) => setPic({ ...pic, autoCrop: v })} label="Remove black bars" note="Finds the game’s bars and the notch strip, and cuts them" />
          <div className="rounded-xl bg-white/[0.035] p-3">
            <div className="mb-2 flex items-center gap-2 text-[12px] font-semibold text-white/75">
              <Crop className="h-3.5 w-3.5" /> <span className="flex-1">Crop and zoom</span>
              <button onClick={detectBars} className="rounded-md px-2 py-0.5 text-[11.5px] text-[#3ddc97] hover:bg-white/10">Detect</button>
              {cropped && <button onClick={() => setPic({ ...pic, autoCrop: false, crop: { l: 0, t: 0, r: 0, b: 0 }, zoom: 1 })} className="rounded-md px-2 py-0.5 text-[11.5px] text-white/60 hover:bg-white/10">Reset</button>}
            </div>
            <div className="space-y-1.5">
              <Slider label="Left" value={crop.l} min={0} max={0.45} step={0.005} onChange={(v) => setCrop('l', v)} fmt={pct} />
              <Slider label="Right" value={crop.r} min={0} max={0.45} step={0.005} onChange={(v) => setCrop('r', v)} fmt={pct} />
              <Slider label="Top" value={crop.t} min={0} max={0.45} step={0.005} onChange={(v) => setCrop('t', v)} fmt={pct} />
              <Slider label="Bottom" value={crop.b} min={0} max={0.45} step={0.005} onChange={(v) => setCrop('b', v)} fmt={pct} />
              <Slider label="Zoom" value={pic.zoom || 1} min={1} max={3} step={0.05} onChange={(v) => setPic({ ...pic, zoom: v })} fmt={(v) => `${v.toFixed(2)}×`} />
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="w-14 shrink-0 text-[12px] text-white/70">Turn</span>
            <div className="flex-1"><Seg small value={pic.rot} onChange={(rot) => setPic({ ...pic, rot })} options={[0, 90, 180, 270].map((r) => ({ value: r, label: `${r}°` }))} /></div>
          </div>
          <Toggle on={!!pic.lock} onChange={(v) => setPic({ ...pic, lock: v })} label="Lock to landscape" note="A tall screen (menus, the home screen) turns sideways, so the window keeps its shape" />
          <div className="flex items-center gap-2">
            <span className="w-14 shrink-0 text-[12px] text-white/70">Scaling</span>
            <div className="flex-1"><Seg small value={pic.scale || 'smooth'} onChange={(scale) => setPic({ ...pic, scale })} options={[
              { value: 'smooth', label: 'Smooth', title: 'Soft and clean at any size' },
              { value: 'sharp', label: 'Sharp', title: 'Hard pixel edges' },
              { value: 'integer', label: 'Pixel', title: 'Whole-number steps (2×, 3×…) with hard edges' },
            ]} /></div>
          </div>
        </Section>

        <Section icon={Gauge} title="Quality" right={info ? <span className="text-[11px] tabular text-white/40">{info.w}×{info.h}</span> : null}>
          <div className="flex items-center gap-2">
            <span className="w-14 shrink-0 text-[12px] text-white/70">Size</span>
            <div className="flex-1"><Seg small value={q.res} onChange={(res) => setQ({ ...q, res })} options={C.RESOLUTIONS.map((r) => ({ value: r.id, label: r.label }))} /></div>
          </div>
          <div className="flex items-center gap-2">
            <span className="w-14 shrink-0 text-[12px] text-white/70">FPS</span>
            <div className="flex-1"><Seg small value={q.fps} onChange={(fps) => setQ({ ...q, fps })} options={C.FPS.map((f) => ({ value: f, label: String(f), disabled: !fpsList.includes(f) }))} /></div>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {C.QUALITY.map((x) => {
              const on = q.quality === x.id;
              const b = est ? C.bitrate(est.w, est.h, q.fps, x.id) : null;
              return (
                <button key={x.id} onClick={() => setQ({ ...q, quality: x.id })} title={x.note}
                  className={`rounded-xl border px-2 py-2 text-left transition ${on ? 'border-[#3ddc97]/70 bg-[#3ddc97]/10' : 'border-white/[0.08] bg-white/[0.03] hover:bg-white/[0.07]'}`}>
                  <div className={`text-[12.5px] font-semibold ${on ? 'text-[#3ddc97]' : 'text-white/90'}`}>{x.label}</div>
                  <div className="mt-0.5 text-[10.5px] tabular text-white/45">{b ? mbps(b) : x.id === 'smooth' ? 'Less data' : x.id === 'sharp' ? 'More detail' : 'Default'}</div>
                </button>
              );
            })}
          </div>
          <Toggle on={!!q.game} onChange={(game) => setQ({ ...q, game })} label="Game mode" note="Lowest delay: a key frame every second, smaller sound buffer, late frames skipped" />
          {info === false && <div className="rounded-lg bg-[#f5a524]/10 px-3 py-2 text-[11.5px] leading-snug text-[#f5c46a]">Update DropWave on the phone to change size, FPS and quality. These settings are kept for then.</div>}
        </Section>

        <Section icon={hasSound && !muted ? Volume2 : VolumeX} title="Game sound">
          <div className="flex items-center gap-2">
            <button title={muted ? 'Unmute (Ctrl+M)' : 'Mute (Ctrl+M)'} onClick={() => setMuted(!muted)} className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${muted ? 'bg-[#e5484d]/20 text-[#ff8a8d]' : 'bg-white/[0.06] text-white/80 hover:bg-white/10'}`}>
              {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
            </button>
            <input type="range" min={0} max={1.5} step={0.01} value={vol} onChange={(e) => { setVol(Number(e.target.value)); if (muted) setMuted(false); }} className="dw-range min-w-0 flex-1" />
            <span className="w-10 text-right text-[12px] tabular text-white/55">{pct(vol)}</span>
          </div>
          {!hasSound && <div className="text-[11.5px] leading-snug text-white/45">No sound yet. On the phone, allow DropWave the microphone: Android counts game sound capture as recording. Some games keep their sound private.</div>}
        </Section>

        <Section icon={MonitorPlay} title="Streaming and OBS">
          <Toggle on={capMode} onChange={setCapMode} label="Capture mode" note="Just the picture: the bars and buttons hide until you move the mouse (Ctrl+H)" />
          <Toggle on={vcam.on} busy={vcam.busy} disabled={vcam.status === 'unsupported' || vcam.status === 'missing'} onChange={toggleVcam}
            label="DropWave Camera" note={vcam.status === 'unsupported' ? 'Needs Windows 11' : vcam.status === 'missing' ? 'This build has no camera driver' : 'The picture as a webcam: pick “DropWave Camera” in OBS, Discord, Meet or Zoom'} />
          <Toggle on={onTop} onChange={setOnTop} label="Keep on top" />
          <Toggle on={hud} onChange={setHud} label="Show stats on the picture" note="FPS, delay and bitrate in a corner" />
          <div>
            <div className="mb-1.5 text-[12px] text-white/70">Window size, for an exact capture</div>
            <div className="grid grid-cols-3 gap-1.5">
              {[[1280, 720, '1280×720'], [1920, 1080, '1920×1080'], [0, 0, 'Full screen']].map(([w, h, l]) => (
                <button key={l} onClick={() => winSize(w, h)} className="h-8 rounded-lg bg-white/[0.06] text-[11.5px] font-semibold tabular text-white/80 hover:bg-white/[0.11]">{l}</button>
              ))}
            </div>
          </div>
          <div className="rounded-lg bg-white/[0.035] px-3 py-2 text-[11.5px] leading-snug text-white/55">
            In OBS: <b className="font-semibold text-white/80">Sources › + › Window Capture</b>, window “{name} · DropWave”, capture method <b className="font-semibold text-white/80">Windows 10 (1903 and up)</b>. Turn on Capture mode first.
          </div>
        </Section>

        <Section icon={Circle} title="Record" right={rec ? <span className="flex items-center gap-1.5 text-[11.5px] font-semibold tabular text-[#ff6b6f]"><span className="h-2 w-2 animate-pulse rounded-full bg-[#ff4d52]" />{recTime}</span> : null}>
          <div className="grid grid-cols-2 gap-1.5">
            <button onClick={toggleRec} className={`flex h-10 items-center justify-center gap-2 rounded-xl text-[13px] font-semibold transition ${rec ? 'bg-white text-black' : 'bg-[#e5484d] text-white hover:bg-[#f05055]'}`}>
              {rec ? <><Square className="h-3.5 w-3.5 fill-current" /> Stop</> : <><Circle className="h-3.5 w-3.5 fill-current" /> Record</>}
            </button>
            <button onClick={shot} className="flex h-10 items-center justify-center gap-2 rounded-xl bg-white/[0.07] text-[13px] font-semibold text-white/90 hover:bg-white/[0.12]"><Camera className="h-4 w-4" /> Screenshot</button>
          </div>
          <div className="text-[11.5px] leading-snug text-white/45">MP4 at the stream’s own quality, with the game sound. Saved in DropWave’s folder › Phone › Captures.</div>
          <div className="flex items-center gap-2 pt-1">
            <History className="h-3.5 w-3.5 shrink-0 text-white/50" />
            <span className="flex-1 text-[12.5px] text-white/85">Replay buffer</span>
            <span className="text-[11px] tabular text-white/40">{replaySecs ? `${Math.round(replayHeld)} s held` : ''}</span>
          </div>
          <Seg small value={replaySecs} onChange={setReplaySecs} options={[{ value: 0, label: 'Off' }, { value: 15, label: '15 s' }, { value: 30, label: '30 s' }, { value: 60, label: '1 min' }, { value: 120, label: '2 min' }]} />
          <button onClick={saveReplay} disabled={!replaySecs} className="flex h-9 w-full items-center justify-center gap-2 rounded-xl bg-white/[0.07] text-[12.5px] font-semibold text-white/90 hover:bg-white/[0.12] disabled:opacity-35">
            <History className="h-4 w-4" /> Save the last {replaySecs ? (replaySecs >= 60 ? `${replaySecs / 60} min` : `${replaySecs} s`) : '30 s'}
          </button>
          {lastFile && <button onClick={() => p.showFile(lastFile)} className="flex w-full items-center gap-2 truncate text-left text-[11.5px] text-[#3ddc97] hover:underline"><FolderOpen className="h-3.5 w-3.5 shrink-0" /><span className="truncate">{lastFile.split(/[\\/]/).pop()}</span></button>}
          <div className="rounded-lg bg-white/[0.035] px-3 py-2 text-[11.5px] leading-relaxed text-white/55">
            <div className="mb-1 flex items-center gap-1.5 font-semibold text-white/70"><Keyboard className="h-3.5 w-3.5" /> Keys, even while you play</div>
            <div className="grid grid-cols-[auto_1fr] gap-x-3 tabular">
              <kbd>Ctrl+Alt+R</kbd><span>Record / stop</span>
              <kbd>Ctrl+Alt+B</kbd><span>Save replay</span>
              <kbd>Ctrl+Alt+S</kbd><span>Screenshot</span>
            </div>
            <div className="mt-1 text-white/40">In Capture mode. In this window: Ctrl+R, Ctrl+B, Ctrl+S, F11.</div>
          </div>
        </Section>

        <Section icon={Webcam} title="Webcam overlay">
          <Toggle on={!!pip.on} onChange={(on) => setPip({ ...pip, on })} label="Picture in picture" note="Your face over the game, from a PC camera. In recordings it isn’t added; on the DropWave Camera it is." disabled={!cams.length} />
          {!cams.length && <div className="text-[11.5px] text-white/45">No camera found on this PC.</div>}
          {pip.on && (
            <>
              <select value={pip.device || ''} onChange={(e) => setPip({ ...pip, device: e.target.value })} className="h-8 w-full rounded-lg border border-white/10 bg-[#151822] px-2 text-[12.5px] text-white/90 outline-none">
                {cams.map((c) => <option key={c.deviceId} value={c.deviceId}>{c.label || 'Camera'}</option>)}
              </select>
              <div className="flex items-center gap-2">
                <span className="w-14 shrink-0 text-[12px] text-white/70">Corner</span>
                <div className="flex-1"><Seg small value={pip.corner || 'br'} onChange={(corner) => setPip({ ...pip, corner })} options={[{ value: 'tl', label: '↖' }, { value: 'tr', label: '↗' }, { value: 'bl', label: '↙' }, { value: 'br', label: '↘' }]} /></div>
              </div>
              <Slider label="Size" value={pip.size || 0.24} min={0.12} max={0.45} step={0.01} onChange={(size) => setPip({ ...pip, size })} fmt={pct} />
            </>
          )}
        </Section>
        <div className="flex items-center gap-2 px-4 pt-1 text-[11px] text-white/35"><ScanLine className="h-3 w-3" /> {capMode ? 'Capture mode is on' : 'Tip: Ctrl+G opens and closes this panel'}</div>
      </div>
    </aside>
  );
}
