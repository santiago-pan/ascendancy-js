import { sound } from "../../audio/sound";
import { updateSettings, useSettings } from "../../game/settings";
import { EMPIRE_PALETTES, hex } from "../../render/palette";
import { Modal } from "../Modal";

/** Sound, motion, colours and the tutorial; kept in the browser. */
export function SettingsDialog({ onClose }: { onClose(): void }) {
  const s = useSettings();
  return (
    <Modal title="Settings" onClose={onClose} className="settings">
      <section>
        <h4>Sound</h4>
        <label className="field">
          Volume
          <input
            type="range"
            min={0}
            max={100}
            value={Math.round(s.volume * 100)}
            onChange={(e) => updateSettings({ volume: Number(e.target.value) / 100 })}
            onPointerUp={() => sound.play("select")}
            aria-valuetext={`${Math.round(s.volume * 100)}%`}
          />
          <span className="muted small">{Math.round(s.volume * 100)}%</span>
        </label>
        <label className="toggle">
          <input type="checkbox" checked={s.music} onChange={(e) => updateSettings({ music: e.target.checked })} />
          Music
        </label>
        <label className="toggle">
          <input type="checkbox" checked={s.sfx} onChange={(e) => updateSettings({ sfx: e.target.checked })} />
          Sound effects
        </label>
      </section>

      <section>
        <h4>Display</h4>
        <label className="field">
          Motion
          <select value={s.motion} onChange={(e) => updateSettings({ motion: e.target.value as typeof s.motion })}>
            <option value="auto">Follow the system setting</option>
            <option value="full">Full</option>
            <option value="reduced">Reduced: no drifting, spinning or pulsing</option>
          </select>
        </label>
        <label className="field">
          Empire colours
          <select value={s.palette} onChange={(e) => updateSettings({ palette: e.target.value as typeof s.palette })}>
            <option value="standard">Standard</option>
            <option value="colorblind">Colour-blind safe</option>
          </select>
        </label>
        <div className="palette-preview" aria-hidden="true">
          {EMPIRE_PALETTES[s.palette].map((c) => (
            <span key={c} className="swatch" style={{ background: hex(c) }} />
          ))}
        </div>
      </section>

      <section>
        <h4>Tutorial</h4>
        <label className="toggle">
          <input type="checkbox" checked={s.tutorial} onChange={(e) => updateSettings({ tutorial: e.target.checked })} />
          Show tips
        </label>
        <button
          onClick={() => updateSettings({ tutorial: true, tutorialSeen: [] })}
          disabled={s.tutorial && s.tutorialSeen.length === 0}
        >
          Start the tips again
        </button>
      </section>

      <div className="modal-actions">
        <button className="primary" onClick={onClose}>
          Done
        </button>
      </div>
    </Modal>
  );
}
