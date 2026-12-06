import { EventEmitter } from "node:events";

export type UnaEventKind = "live" | "home" | "all";

const emitter = new EventEmitter();
emitter.setMaxListeners(200);

export function emitUnaEvent(kind: UnaEventKind = "all"): void {
  emitter.emit("change", kind);
}

export function onUnaEvent(listener: (kind: UnaEventKind) => void): () => void {
  emitter.on("change", listener);
  return () => {
    emitter.off("change", listener);
  };
}
