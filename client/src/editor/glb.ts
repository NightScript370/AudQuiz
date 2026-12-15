import { useEffect, useState } from "react";

export interface ModelAnimation {
  name: string;
  seconds: number;
}

/** Reads the animations' names and lengths from a .glb file (its JSON part comes first), without loading the 3D library. */
export function readAnimations(file: ArrayBuffer): ModelAnimation[] {
  const view = new DataView(file);
  if (view.getUint32(0, true) !== 0x46546c67) throw new Error("Not a .glb file");
  const json = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 20, view.getUint32(12, true))));
  const out: ModelAnimation[] = (json.animations ?? []).map((a: any, i: number) => ({
    name: a.name || `animation_${i}`, // the name the 3D library gives it
    seconds: Math.max(0, ...(a.samplers ?? []).map((s: any) => json.accessors?.[s.input]?.max?.[0] ?? 0)),
  }));
  return out.filter((a, i) => out.findIndex((b) => b.name === a.name) === i);
}

/** A model's animations; null while loading or without a model, "broken" for a file that can't be read. */
export function useModelAnimations(url: string | null | undefined): ModelAnimation[] | "broken" | null {
  const [got, setGot] = useState<{ url: string; list: ModelAnimation[] | "broken" } | null>(null);
  useEffect(() => {
    if (!url) return;
    let live = true;
    fetch(url)
      .then((r) => r.arrayBuffer())
      .then(readAnimations)
      .catch(() => "broken" as const)
      .then((list) => live && setGot({ url, list }));
    return () => {
      live = false;
    };
  }, [url]);
  return url && got?.url === url ? got.list : null;
}
