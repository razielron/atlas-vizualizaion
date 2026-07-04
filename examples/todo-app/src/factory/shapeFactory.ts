export interface Shape {
  area(): number;
}

export class Circle implements Shape {
  constructor(private r: number) {}
  area(): number {
    return Math.PI * this.r ** 2;
  }
}

export class Square implements Shape {
  constructor(private s: number) {}
  area(): number {
    return this.s ** 2;
  }
}

export class Triangle implements Shape {
  constructor(
    private b: number,
    private h: number,
  ) {}
  area(): number {
    return (this.b * this.h) / 2;
  }
}

export function createShape(kind: string, ...args: number[]): Shape {
  switch (kind) {
    case "circle":
      return new Circle(args[0]);
    case "square":
      return new Square(args[0]);
    case "triangle":
      return new Triangle(args[0], args[1]);
    default:
      throw new Error(`unknown shape: ${kind}`);
  }
}
