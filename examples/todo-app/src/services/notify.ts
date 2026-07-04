import { EventEmitter } from "events";

export const bus = new EventEmitter();

export function notifyCreated(text: string): void {
  bus.emit("todo:created", text);
}

export function onCreated(handler: (text: string) => void): void {
  bus.on("todo:created", handler);
}
