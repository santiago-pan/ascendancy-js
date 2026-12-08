import { useEffect } from "react";
import { getSettings, updateSettings, useSettings } from "../game/settings";
import { COACH_STEPS, type CoachContext, currentStep, finishedSteps } from "../game/tutorial";

/** The tutorial: one tip at a time, moving on as the player does what it suggests. */
export function Coach({ context }: { context: CoachContext }) {
  const settings = useSettings();
  const seen = settings.tutorialSeen;

  // Remember steps the player has already done, so they don't come back later.
  useEffect(() => {
    if (!settings.tutorial) return;
    const done = finishedSteps(context, seen);
    if (done.length > 0) updateSettings({ tutorialSeen: [...getSettings().tutorialSeen, ...done] });
  }, [context, seen, settings.tutorial]);

  if (!settings.tutorial) return null;
  const step = currentStep(context, seen);
  if (!step) return null;
  const index = COACH_STEPS.indexOf(step);
  const markSeen = () => updateSettings({ tutorialSeen: [...seen, step.id] });

  return (
    <aside className="coach panel" role="status" aria-live="polite" aria-label="Tutorial">
      <div className="coach-head">
        <span className="coach-count muted tiny">
          Tip {index + 1} of {COACH_STEPS.length}
        </span>
        <strong>{step.title}</strong>
      </div>
      <p className="small">{step.text}</p>
      <div className="coach-actions">
        <button className="link" onClick={() => updateSettings({ tutorial: false })}>
          Turn off tips
        </button>
        <button className={step.done ? "" : "primary"} onClick={markSeen}>
          {step.done ? "Skip" : "Next"}
        </button>
      </div>
    </aside>
  );
}
