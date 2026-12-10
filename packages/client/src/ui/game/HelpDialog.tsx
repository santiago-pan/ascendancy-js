import { Modal } from "../Modal";

const KEYS: [string, string][] = [
  ["R", "Research"],
  ["D", "Ship designer"],
  ["E", "Diplomacy"],
  ["Shift+Enter", "End the cycle"],
  ["Ctrl+Z", "Undo your last order this cycle"],
  ["Enter", "Enter the selected star system"],
  ["Esc", "Close, go back or deselect"],
  ["?", "This list"],
  ["Tab", "Move between buttons and fields"],
  ["`", "Cheat console, for testing (type help)"],
];

const MOUSE: [string, string][] = [
  ["Drag", "Turn the view"],
  ["Right-drag", "Pan"],
  ["Scroll", "Zoom"],
  ["Click a star", "Select it, or plot a course for the selected fleet"],
  ["Double-click a star", "Enter the system"],
  ["Double-click a planet", "Open its surface: manage your colony, or look over anyone else's world"],
];

/** Keyboard and mouse controls. */
export function HelpDialog({ onClose }: { onClose(): void }) {
  return (
    <Modal title="Controls" onClose={onClose} className="help">
      <div className="help-grid">
        <section>
          <h4>Keys</h4>
          <dl>
            {KEYS.map(([k, v]) => (
              <div key={k}>
                <dt>
                  <kbd>{k}</kbd>
                </dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        </section>
        <section>
          <h4>Mouse</h4>
          <dl>
            {MOUSE.map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        </section>
      </div>
      <p className="muted small">Orders take effect when you end the cycle. Undo takes back the last one given this cycle. A cycle is one turn: fleets fly, colonies build, labs research and battles are fought.</p>
    </Modal>
  );
}
