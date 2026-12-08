import { type EmpireId, type GameState, findEmpire } from "./state";

/**
 * Everything a player or the AI can do is a Command. Both go through the same
 * validation and are applied during turn resolution; nothing else mutates state.
 *
 * Commands are plain data so they can be recorded in a replay log.
 * Add new commands to the union and to `validateCommand` / `applyCommand`;
 * the `never` checks make the compiler flag any case that's missing.
 */
export type Command = RenameEmpire | Resign;

export interface RenameEmpire {
  type: "RenameEmpire";
  name: string;
}

export interface Resign {
  type: "Resign";
}

/** One empire's orders for one turn. */
export interface CommandBatch {
  empireId: EmpireId;
  commands: Command[];
}

export type ValidationResult = { ok: true } | { ok: false; reason: string };

const MAX_NAME_LENGTH = 40;

export function validateCommand(state: GameState, empireId: EmpireId, command: Command): ValidationResult {
  const empire = findEmpire(state, empireId);
  if (!empire) return { ok: false, reason: `unknown empire "${empireId}"` };
  if (empire.eliminated) return { ok: false, reason: `empire "${empireId}" is eliminated` };

  switch (command.type) {
    case "RenameEmpire": {
      const name = command.name.trim();
      if (name.length === 0) return { ok: false, reason: "name must not be empty" };
      if (name.length > MAX_NAME_LENGTH) return { ok: false, reason: `name longer than ${MAX_NAME_LENGTH} characters` };
      return { ok: true };
    }
    case "Resign":
      return { ok: true };
    default:
      return assertNever(command);
  }
}

/** Applies an already-validated command to a draft state (mutates it). */
export function applyCommand(draft: GameState, empireId: EmpireId, command: Command): void {
  const empire = findEmpire(draft, empireId);
  if (!empire) throw new Error(`applyCommand: unknown empire "${empireId}"`);

  switch (command.type) {
    case "RenameEmpire":
      empire.name = command.name.trim();
      return;
    case "Resign":
      empire.eliminated = true;
      return;
    default:
      assertNever(command);
  }
}

function assertNever(x: never): never {
  throw new Error(`Unhandled command: ${JSON.stringify(x)}`);
}
