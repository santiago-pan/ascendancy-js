import type { PlanetKind } from "@game/sim";
import { useEffect, useRef } from "react";
import { type Framing, TitleScene } from "../../render/TitleScene";

interface Props {
  world: PlanetKind;
  seed: number;
  framing: Framing;
}

/** The living backdrop of the title and new-game screens. */
export function Backdrop({ world, seed, framing }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const scene = useRef<TitleScene | null>(null);

  useEffect(() => {
    const s = new TitleScene(box.current!, world, seed, framing);
    scene.current = s;
    return () => {
      s.dispose();
      scene.current = null;
    };
    // Built once; changes below are pushed into it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => scene.current?.setWorld(world, seed), [world, seed]);
  useEffect(() => scene.current?.setFraming(framing), [framing]);

  return <div className="backdrop" ref={box} aria-hidden="true" />;
}
