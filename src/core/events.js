/** Tiny event bus. Systems publish facts; UI, audio, mission and recorder subscribe. */
export class Bus {
  constructor() { this.map = new Map(); }
  on(type, fn) { (this.map.get(type) ?? this.map.set(type, []).get(type)).push(fn); return this; }
  emit(type, data = {}) {
    for (const fn of this.map.get(type) ?? []) fn(data);
    for (const fn of this.map.get('*') ?? []) fn(data, type);
  }
}
